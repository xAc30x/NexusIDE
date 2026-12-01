/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';
import { CODEBASE_INDEX_ROOT_IGNORE_FILES, DEFAULT_CODEBASE_INDEX_IGNORE } from '../codebaseIndex/codebaseIndexIgnore.js';

interface IRule {
	readonly regex: RegExp;
	readonly negation: boolean;
	readonly dirOnly: boolean;
}

/**
 * The paths Instant Grep and `@` mentions leave out, in `.gitignore` syntax and precedence: the codebase index's
 * default list, the global ignore patterns, then the root `.cursorignore` and `.nexusignore` of the folder, so a later
 * `!` rule re-includes what an earlier one excludes. `.gitignore` itself is applied by git and ripgrep.
 */
export class InstantGrepIgnore {

	private constructor(private readonly _rules: readonly IRule[], readonly key: string) { }

	/** Builds the rules from ignore-file texts in precedence order. */
	static fromTexts(texts: readonly string[]): InstantGrepIgnore {
		return new InstantGrepIgnore(texts.flatMap(parseText), texts.join('\0'));
	}

	/** Reads the root ignore files of `root`. A file that cannot be read contributes nothing. */
	static async load(root: string, globalIgnore: readonly string[] = []): Promise<InstantGrepIgnore> {
		return InstantGrepIgnore.fromTexts(await readIgnoreTexts(root, globalIgnore));
	}

	/** Whether the `/`-separated `path` is left out. Every segment but the last is a folder unless `isDir` says the last is too. */
	ignores(path: string, isDir = false): boolean {
		const segments = path.split('/').filter(segment => segment.length > 0 && segment !== '.');
		let walking = '';
		for (let i = 0; i < segments.length; i++) {
			walking = i === 0 ? segments[0] : `${walking}/${segments[i]}`;
			const asDir = i < segments.length - 1 || isDir;
			let ignored = false;
			for (const rule of this._rules) {
				if ((!rule.dirOnly || asDir) && rule.regex.test(walking)) {
					ignored = !rule.negation;
				}
			}
			if (ignored) {
				return true;
			}
		}
		return false;
	}
}

/** The ignore-file texts of `root` in precedence order, for {@link InstantGrepIgnore.fromTexts}. */
export async function readIgnoreTexts(root: string, globalIgnore: readonly string[] = []): Promise<string[]> {
	return [[...DEFAULT_CODEBASE_INDEX_IGNORE, ...globalIgnore].join('\n'), ...await readRootIgnoreTexts(root)];
}

/** The texts of the root `.cursorignore` and `.nexusignore` of `root` alone; a missing file reads as empty. */
export function readRootIgnoreTexts(root: string): Promise<string[]> {
	return Promise.all(CODEBASE_INDEX_ROOT_IGNORE_FILES.map(name => fs.readFile(join(root, name), 'utf8').catch(() => '')));
}

/**
 * Files named by a literal `!` rule in the root `.nexusignore` and not left out by the rules. Git and ripgrep do not
 * list a gitignored file, so searches and `@` mentions add these back. Patterns with wildcards are not expanded.
 */
export async function negatedPaths(root: string, ignore: InstantGrepIgnore): Promise<string[]> {
	let text: string;
	try {
		text = await fs.readFile(join(root, '.nexusignore'), 'utf8');
	} catch {
		return [];
	}
	const candidates: string[] = [];
	for (const line of text.split('\n')) {
		const trimmed = line.replace(/\r$/, '').trim();
		if (!trimmed.startsWith('!') || /[*?[\\]/.test(trimmed) || trimmed.endsWith('/')) {
			continue;
		}
		const path = trimmed.slice(1).replace(/^\//, '');
		if (path && !path.split('/').includes('..') && !ignore.ignores(path)) {
			candidates.push(path);
		}
	}
	const found = await Promise.all(candidates.map(async path => {
		try {
			return (await fs.stat(join(root, path))).isFile() ? path : undefined;
		} catch {
			return undefined;
		}
	}));
	return found.filter((path): path is string => path !== undefined);
}

function parseText(text: string): IRule[] {
	const rules: IRule[] = [];
	for (const line of text.split('\n')) {
		const rule = parseLine(line);
		if (rule) {
			rules.push(rule);
		}
	}
	return rules;
}

function parseLine(line: string): IRule | undefined {
	let text = line.replace(/\r$/, '').replace(/(?<!\\)[ \t]+$/, '');
	if (!text || text.startsWith('#')) {
		return undefined;
	}
	let negation = false;
	if (text.startsWith('!')) {
		negation = true;
		text = text.slice(1);
	} else if (text.startsWith('\\!') || text.startsWith('\\#')) {
		text = text.slice(1);
	}
	const dirOnly = text.endsWith('/');
	if (dirOnly) {
		text = text.slice(0, -1);
	}
	if (!text) {
		return undefined;
	}
	// A slash at the start or in the middle anchors the pattern to the root; otherwise it matches at any depth.
	const anchored = text.includes('/');
	if (text.startsWith('/')) {
		text = text.slice(1);
	}
	const body = compileBody(text);
	return { regex: new RegExp(anchored ? `^${body}$` : `(?:^|/)${body}$`), negation, dirOnly };
}

function compileBody(pattern: string): string {
	let out = '';
	for (let i = 0; i < pattern.length; i++) {
		const char = pattern[i];
		if (char === '*' && pattern[i + 1] === '*') {
			if (pattern[i + 2] === '/') {
				out += '(?:.*/)?';
				i += 2;
			} else {
				out += '.*';
				i++;
			}
		} else if (char === '*') {
			out += '[^/]*';
		} else if (char === '?') {
			out += '[^/]';
		} else if (char === '\\' && i + 1 < pattern.length) {
			out += escapeRegex(pattern[++i]);
		} else {
			out += escapeRegex(char);
		}
	}
	return out;
}

function escapeRegex(char: string): string {
	return /[.+^${}()|[\]\\*?]/.test(char) ? `\\${char}` : char;
}
