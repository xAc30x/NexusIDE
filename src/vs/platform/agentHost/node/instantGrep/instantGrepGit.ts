/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { dirname, isAbsolute, join, resolve } from '../../../../base/common/path.js';

const DRIFT_COMMITS = 50;
const DRIFT_PATHS = 200;
const GIT_TIMEOUT_MS = 60_000;

/**
 * The environment every Instant Grep git call runs with. Optional locks are off so a background `git diff` never holds
 * `index.lock` while the agent runs git itself, and prompts are off so a call never waits for input.
 */
const GIT_ENV: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };

/**
 * Configuration every call passes. A background search does not start the repository's file system monitor hook. Git's
 * repository ownership check (`safe.directory`) stays in force.
 */
const GIT_CONFIG = ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false'];

/** Runs git in `cwd` and resolves with its standard output. Rejects when git fails or exits non-zero. */
export function runGit(cwd: string, args: readonly string[], maxBuffer = 64 * 1024 * 1024): Promise<Buffer> {
	return new Promise((resolvePromise, reject) => {
		cp.execFile('git', [...GIT_CONFIG, ...args], { cwd, env: GIT_ENV, encoding: 'buffer', maxBuffer, timeout: GIT_TIMEOUT_MS }, (error, stdout) => {
			if (error) {
				reject(error);
			} else {
				resolvePromise(stdout);
			}
		});
	});
}

/** Spawns git for a streaming command such as `cat-file --batch`. */
export function spawnGit(cwd: string, args: readonly string[]): cp.ChildProcessWithoutNullStreams {
	return cp.spawn('git', [...GIT_CONFIG, ...args], { cwd, env: GIT_ENV });
}

async function gitText(cwd: string, args: readonly string[]): Promise<string> {
	return (await runGit(cwd, args)).toString('utf8').trim();
}

function splitNul(buffer: Buffer): string[] {
	return buffer.toString('utf8').split('\0').filter(part => part.length > 0);
}

/** The top level of the checkout that holds `start`, a file or a folder, or `undefined` outside git. */
export async function findGitRoot(start: string): Promise<string | undefined> {
	let dir = resolve(start);
	for (; ;) {
		try {
			const stat = await fs.stat(dir);
			if (!stat.isDirectory()) {
				dir = dirname(dir);
			}
			break;
		} catch {
			const parent = dirname(dir);
			if (parent === dir) {
				return undefined;
			}
			dir = parent;
		}
	}
	try {
		const top = await gitText(dir, ['rev-parse', '--show-toplevel']);
		return top ? resolve(top) : undefined;
	} catch {
		return undefined;
	}
}

export async function gitHead(repo: string): Promise<string | undefined> {
	try {
		const sha = (await gitText(repo, ['rev-parse', 'HEAD'])).toLowerCase();
		return /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
	} catch {
		return undefined;
	}
}

/** `git rev-parse --git-common-dir`, resolved against the checkout. Linked worktrees share it. */
export async function gitCommonDir(repo: string): Promise<string> {
	const out = await gitText(repo, ['rev-parse', '--git-common-dir']);
	return isAbsolute(out) ? out : resolve(repo, out);
}

/** The folder that holds one index directory per indexed commit. */
export async function cacheDirectory(repo: string): Promise<string> {
	return join(await gitCommonDir(repo), 'nexus', 'crepe');
}

export interface ITreeBlob {
	readonly oid: string;
	readonly size: number;
	readonly path: string;
}

/** The regular files of a commit with their object ids and sizes. Symbolic links and submodules are left out. */
export async function listCommitBlobs(repo: string, sha: string): Promise<ITreeBlob[]> {
	const blobs: ITreeBlob[] = [];
	for (const entry of splitNul(await runGit(repo, ['ls-tree', '-r', '-z', '-l', '--full-tree', sha], 512 * 1024 * 1024))) {
		// <mode> SP <type> SP <oid> SP+ <size> TAB <path>
		const tab = entry.indexOf('\t');
		const match = /^(?<mode>\d+) (?<type>\w+) (?<oid>[0-9a-f]+) +(?<size>\d+|-)$/.exec(entry.slice(0, tab));
		const path = entry.slice(tab + 1);
		if (tab === -1 || !match?.groups || match.groups.type !== 'blob' || match.groups.mode === '120000' || path.includes('\n')) {
			continue;
		}
		blobs.push({ oid: match.groups.oid, size: Number(match.groups.size), path });
	}
	return blobs;
}

/** Paths of the submodules recorded in a commit. */
export async function listSubmodules(repo: string, sha: string): Promise<string[]> {
	const paths: string[] = [];
	try {
		for (const entry of splitNul(await runGit(repo, ['ls-tree', '-r', '-z', '--full-tree', sha], 512 * 1024 * 1024))) {
			if (entry.startsWith('160000 ')) {
				const tab = entry.indexOf('\t');
				if (tab !== -1) {
					paths.push(entry.slice(tab + 1));
				}
			}
		}
	} catch {
		// A commit that cannot be listed has no submodules to search.
	}
	return paths;
}

export interface INameStatus {
	readonly status: string;
	readonly path: string;
	readonly oldPath?: string;
}

/** Tracked paths whose working-tree content differs from `sha`, staged or not. */
export async function diffNameStatus(repo: string, sha: string): Promise<INameStatus[]> {
	const parts = splitNul(await runGit(repo, ['diff', '--name-status', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', sha, '--']));
	const changes: INameStatus[] = [];
	for (let i = 0; i < parts.length;) {
		const status = parts[i++];
		if (status.startsWith('R') || status.startsWith('C')) {
			const oldPath = parts[i++];
			const path = parts[i++];
			if (oldPath && path) {
				changes.push({ status: status[0], path, oldPath });
			}
		} else {
			const path = parts[i++];
			if (path) {
				changes.push({ status: status[0], path });
			}
		}
	}
	return changes;
}

export interface IUntracked {
	readonly files: string[];
	/** Nested checkouts that are not submodules. Git lists each as one folder, ending in `/`, and none of its files. */
	readonly checkouts: string[];
}

/** Untracked files and nested checkouts that `.gitignore` does not exclude. */
export async function listUntracked(repo: string): Promise<IUntracked> {
	const entries = splitNul(await runGit(repo, ['ls-files', '--others', '--exclude-standard', '-z', '--full-name', ':/']));
	return {
		files: entries.filter(path => !path.endsWith('/')),
		checkouts: entries.filter(path => path.endsWith('/')).map(path => path.slice(0, -1)),
	};
}

/** Tracked files that `.gitignore`, `info/exclude` or the global excludes file list. Ripgrep skips them. */
export async function listTrackedIgnored(repo: string): Promise<string[]> {
	return splitNul(await runGit(repo, ['ls-files', '--cached', '--ignored', '--exclude-standard', '-z', '--full-name', ':/']));
}

/**
 * The files whose change can change {@link listTrackedIgnored} while no `.gitignore` in the worktree changes: the
 * repository's `info/exclude`, git's index, where `git add -f` records a file, and the global excludes file.
 */
export async function trackedIgnoreSources(repo: string): Promise<string[]> {
	const [commonDir, index, configured] = await Promise.all([
		gitCommonDir(repo),
		gitText(repo, ['rev-parse', '--git-path', 'index']),
		// Exits with 1 when the setting is not there.
		gitText(repo, ['config', '--path', '--get', 'core.excludesFile']).catch(() => ''),
	]);
	const globalExcludes = configured || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'git', 'ignore');
	return [join(commonDir, 'info', 'exclude'), isAbsolute(index) ? index : resolve(repo, index), globalExcludes];
}

/**
 * Whether the working state moved too far from the indexed commit for its worktree layer to stay small: `head` is not
 * a descendant of `indexed`, or is many commits or paths ahead of it. Examples are a big pull and a branch switch.
 */
export async function driftedFrom(repo: string, indexed: string, head: string): Promise<boolean> {
	if (indexed === head) {
		return false;
	}
	try {
		const base = (await gitText(repo, ['merge-base', indexed, head])).toLowerCase();
		if (base !== indexed) {
			return true;
		}
		const [commits, names] = await Promise.all([
			gitText(repo, ['rev-list', '--count', `${indexed}..${head}`]),
			runGit(repo, ['diff', '--name-only', '-z', indexed, head]),
		]);
		return Number(commits) >= DRIFT_COMMITS || splitNul(names).length >= DRIFT_PATHS;
	} catch {
		return true;
	}
}

/** Of the indexed commits in `names`, the nearest ancestor of `head`, or `head` itself. */
export async function chooseCachedSha(names: readonly string[], repo: string, head: string): Promise<string | undefined> {
	if (names.includes(head)) {
		return head;
	}
	let best: string | undefined;
	let bestCount = Number.POSITIVE_INFINITY;
	for (const sha of names) {
		try {
			if ((await gitText(repo, ['merge-base', sha, head])).toLowerCase() !== sha) {
				continue;
			}
			const count = Number(await gitText(repo, ['rev-list', '--count', `${sha}..${head}`]));
			if (count < bestCount) {
				best = sha;
				bestCount = count;
			}
		} catch {
			// Not an ancestor of head.
		}
	}
	return best;
}
