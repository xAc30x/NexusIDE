/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';
import { CODEBASE_INDEX_ROOT_IGNORE_FILES, getCodebaseIndexRipgrepArgs } from '../codebaseIndex/codebaseIndexIgnore.js';

/** Lines of ripgrep output read before a search stops and reports truncated results. */
export const MAX_COLLECTED_LINES = 2_000;
const RIPGREP_TIMEOUT_MS = 30_000;
/** Characters of file paths passed to one ripgrep run, below the Windows command-line limit. */
const MAX_PATH_ARGUMENT_CHARS = 16_000;
/** Ripgrep runs over candidate files at once. */
const PARALLEL_RUNS = 4;

export interface IGrepMatch {
	readonly path: string;
	readonly line: number;
	readonly text: string;
}

export interface IGrepRun {
	readonly matches: IGrepMatch[];
	readonly truncated: boolean;
	/** Set when ripgrep rejected the pattern. */
	readonly invalidPattern?: string;
}

export interface IRipgrepContext {
	readonly rgPath: string;
	/** A file holding the default ignore list and the global ignore patterns. */
	readonly baseIgnoreFile: string;
}

/** What ripgrep matches. A glob is not part of it: Instant Grep applies globs itself, by the Search scope's rules. */
export interface IGrepQuery {
	readonly pattern: string;
	readonly caseInsensitive?: boolean;
}

/**
 * The matching flags. `--engine auto` uses ripgrep's linear-time engine and falls back to PCRE2, whose match limits
 * end a runaway pattern with an error, only for lookaround and backreferences.
 */
function matchArgs(query: IGrepQuery): string[] {
	return [
		'--no-config', '--line-number', '--no-heading', '--with-filename', '--null', '--color', 'never',
		'--max-columns', '2000', '--max-columns-preview', '--engine', 'auto',
		...(query.caseInsensitive ? ['--ignore-case'] : ['--case-sensitive']),
		'-e', query.pattern,
	];
}

/** The ignore flags for a search rooted at `root`, shared with the codebase index's file listing. */
async function ignoreArgs(context: IRipgrepContext, root: string): Promise<string[]> {
	const rootIgnoreFiles: string[] = [];
	for (const name of CODEBASE_INDEX_ROOT_IGNORE_FILES) {
		const path = join(root, name);
		if (await fs.stat(path).then(stat => stat.isFile(), () => false)) {
			rootIgnoreFiles.push(path);
		}
	}
	// The listing arguments without `--files`, so the same rules select the files a search reads. Ripgrep's own `.ignore`
	// and `.rgignore` files are not read: the index never reads them (ADR-0002).
	return [...getCodebaseIndexRipgrepArgs({ baseIgnoreFile: context.baseIgnoreFile, rootIgnoreFiles }).filter(arg => arg !== '--files'), '--no-ignore-dot'];
}

/** Searches the files under `scope` (relative to `root`, or `.`) that the ignore rules keep. Paths are relative to `root`. */
export async function scanGrep(context: IRipgrepContext, root: string, scope: string, query: IGrepQuery): Promise<IGrepRun> {
	const args = [...await ignoreArgs(context, root), ...matchArgs(query), '--', scope];
	return parseGrep(await runRipgrep(context.rgPath, args, root, MAX_COLLECTED_LINES));
}

/** Lists the files under `scope` (relative to `root`, or `.`) that the ignore rules keep, relative to `root`. */
export async function scanFiles(context: IRipgrepContext, root: string, scope: string): Promise<{ paths: string[]; truncated: boolean }> {
	const args = [...await ignoreArgs(context, root), '--files', '--', scope];
	const run = await runRipgrep(context.rgPath, args, root, Number.MAX_SAFE_INTEGER);
	return { paths: run.lines.map(normalizeOutputPath), truncated: run.truncated };
}

/** Searches exactly `files`, absolute paths, whatever the ignore rules say. Paths in the result are as given. */
export async function grepFiles(context: IRipgrepContext, files: readonly string[], query: IGrepQuery): Promise<IGrepRun> {
	if (files.length === 0) {
		// Nothing to read, but a bad pattern is still reported.
		const run = await runRipgrep(context.rgPath, [...matchArgs(query), '-'], undefined, 1, '');
		return parseGrep(run);
	}
	// Chunks run a few at a time; their results are collected in chunk order.
	const chunks = chunkPaths(files);
	const runs: IGrepRun[] = [];
	for (let start = 0; start < chunks.length; start += PARALLEL_RUNS) {
		const batch = await Promise.all(chunks.slice(start, start + PARALLEL_RUNS).map(chunk => runRipgrep(context.rgPath, [...matchArgs(query), '--', ...chunk], undefined, MAX_COLLECTED_LINES).then(parseGrep)));
		runs.push(...batch);
		const invalid = batch.find(run => run.invalidPattern);
		if (invalid) {
			return invalid;
		}
		if (runs.some(run => run.truncated) || runs.reduce((total, run) => total + run.matches.length, 0) >= MAX_COLLECTED_LINES) {
			return { matches: runs.flatMap(run => run.matches).slice(0, MAX_COLLECTED_LINES), truncated: true };
		}
	}
	return { matches: runs.flatMap(run => run.matches), truncated: false };
}

function chunkPaths(files: readonly string[]): string[][] {
	const chunks: string[][] = [];
	let current: string[] = [];
	let length = 0;
	for (const file of files) {
		if (current.length > 0 && length + file.length + 1 > MAX_PATH_ARGUMENT_CHARS) {
			chunks.push(current);
			current = [];
			length = 0;
		}
		current.push(file);
		length += file.length + 1;
	}
	if (current.length > 0) {
		chunks.push(current);
	}
	return chunks;
}

interface IRipgrepRun {
	readonly lines: string[];
	readonly truncated: boolean;
	readonly code: number | null;
	readonly stderr: string;
}

function parseGrep(run: IRipgrepRun): IGrepRun {
	if (run.code === 2 && /regex parse error|error parsing regex|PCRE2/i.test(run.stderr)) {
		return { matches: [], truncated: false, invalidPattern: run.stderr.trim() };
	}
	const matches: IGrepMatch[] = [];
	for (const line of run.lines) {
		const nul = line.indexOf('\0');
		const colon = nul === -1 ? -1 : line.indexOf(':', nul + 1);
		if (colon === -1) {
			// A note such as "binary file matches" carries no line.
			continue;
		}
		const lineNumber = Number(line.slice(nul + 1, colon));
		if (Number.isInteger(lineNumber)) {
			matches.push({ path: normalizeOutputPath(line.slice(0, nul)), line: lineNumber, text: line.slice(colon + 1) });
		}
	}
	return { matches, truncated: run.truncated };
}

function normalizeOutputPath(path: string): string {
	return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Runs ripgrep, collecting at most `maxLines` output lines. Ripgrep is killed past the limit or after a timeout. */
function runRipgrep(rgPath: string, args: readonly string[], cwd: string | undefined, maxLines: number, stdin?: string): Promise<IRipgrepRun> {
	return new Promise(resolve => {
		const child = cp.spawn(rgPath, args, { cwd });
		const lines: string[] = [];
		let buffer = '';
		let stderr = '';
		let truncated = false;
		const timer = setTimeout(() => {
			truncated = true;
			child.kill();
		}, RIPGREP_TIMEOUT_MS);
		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (chunk: string) => {
			if (truncated) {
				return;
			}
			buffer += chunk;
			let newline: number;
			while ((newline = buffer.indexOf('\n')) >= 0) {
				const line = buffer.slice(0, newline).replace(/\r$/, '');
				buffer = buffer.slice(newline + 1);
				if (!line) {
					continue;
				}
				if (lines.length >= maxLines) {
					truncated = true;
					child.kill();
					return;
				}
				lines.push(line);
			}
		});
		child.stderr.setEncoding('utf8');
		child.stderr.on('data', (chunk: string) => {
			if (stderr.length < 4096) {
				stderr += chunk;
			}
		});
		child.stdin.on('error', () => { /* ripgrep exited before reading its input */ });
		child.stdin.end(stdin);
		child.on('error', error => {
			clearTimeout(timer);
			resolve({ lines, truncated, code: 2, stderr: String(error) });
		});
		// Ripgrep exits with 1 when nothing matched and 2 when some paths could not be read; both keep what was found.
		child.on('close', code => {
			clearTimeout(timer);
			if (!truncated && buffer) {
				lines.push(buffer.replace(/\r$/, ''));
			}
			resolve({ lines, truncated, code, stderr });
		});
	});
}
