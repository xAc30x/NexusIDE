/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { isEqual, isEqualOrParent } from '../../../../base/common/extpath.js';
import { parse } from '../../../../base/common/glob.js';
import { dirname, isAbsolute, join, normalize, relative, sep } from '../../../../base/common/path.js';
import { isLinux } from '../../../../base/common/platform.js';
import { InstantGrepIgnore, negatedPaths, readIgnoreTexts, readRootIgnoreTexts } from './instantGrepIgnore.js';

/** Whether a `/`-separated path relative to the working directory is kept by a glob. */
export type GlobMatcher = (path: string) => boolean;

/**
 * One working directory's view of a search: paths relative to it, one set of glob rules, and the ignore files of both
 * its checkout root and itself. The index and the Direct scan both answer through it, so they give the same answer
 * (`docs/adr/0002-search-scope.md`).
 *
 * The top level is the checkout root, or the working directory outside a checkout: the default and global patterns and
 * that folder's `.cursorignore` and `.nexusignore`. The inner level is the working directory's own files when it is not
 * the checkout root. A path is left out when either level excludes it; a `!` rule re-includes only within its level.
 * The ignore files of a submodule or nested checkout below the working directory do not count.
 */
export class SearchScope {

	/** Builds the scope of `workingDirectory`, a real path, reading only the file system, so Restricted Mode can use it. */
	static async create(workingDirectory: string, globalIgnore: readonly string[]): Promise<SearchScope> {
		const top = await findCheckoutRoot(workingDirectory) ?? workingDirectory;
		const topTexts = await readIgnoreTexts(top, globalIgnore);
		const topOwnTexts = topTexts.slice(1);
		const innerTexts = top === workingDirectory ? [] : await readRootIgnoreTexts(workingDirectory);
		return new SearchScope(
			workingDirectory,
			top,
			InstantGrepIgnore.fromTexts(topTexts),
			hasRules(topOwnTexts) ? InstantGrepIgnore.fromTexts(topOwnTexts) : undefined,
			hasRules(innerTexts) ? InstantGrepIgnore.fromTexts(innerTexts) : undefined,
		);
	}

	private readonly _topPrefix: string;

	private constructor(
		readonly workingDirectory: string,
		/** The checkout root, or the working directory outside a checkout. */
		readonly top: string,
		private readonly _topIgnore: InstantGrepIgnore,
		/** The top level's own ignore files without the default and global patterns. */
		private readonly _topOwnIgnore: InstantGrepIgnore | undefined,
		private readonly _innerIgnore: InstantGrepIgnore | undefined,
	) {
		const fromTop = relativeTo(top, workingDirectory);
		this._topPrefix = fromTop ? `${fromTop}/` : '';
	}

	/** Whether neither level leaves out `path`, relative to the working directory. */
	keeps(path: string, isDir = false): boolean {
		return !this._topIgnore.ignores(this._topPrefix + path, isDir) && !this._innerIgnore?.ignores(path, isDir);
	}

	/**
	 * The rules still to apply to files listed at `base`, a checkout root, whose listing already applied the default and
	 * global patterns and `base`'s own ignore files: ripgrep run there, or the index of that checkout. `undefined` when
	 * nothing is left. Paths are relative to the working directory.
	 */
	rulesLeftAfter(base: string): ((path: string) => boolean) | undefined {
		const inner = this._innerIgnore;
		const topOwn = isEqual(base, this.top, !isLinux) ? undefined : this._topOwnIgnore;
		if (!inner && !topOwn) {
			return undefined;
		}
		return path => !topOwn?.ignores(this._topPrefix + path) && !inner?.ignores(path);
	}

	/**
	 * The files a literal `!` rule of either level brings back, relative to the working directory: inside `scopeRel`, and
	 * kept by both levels. Git and ripgrep do not list a gitignored file, so both ways of answering add these.
	 */
	async extras(scopeRel: string): Promise<string[]> {
		const found = new Set<string>();
		for (const path of await negatedPaths(this.top, this._topIgnore)) {
			if (path.startsWith(this._topPrefix)) {
				found.add(path.slice(this._topPrefix.length));
			}
		}
		if (this._innerIgnore) {
			for (const path of await negatedPaths(this.workingDirectory, this._innerIgnore)) {
				found.add(path);
			}
		}
		return [...found].filter(path => inScope(path, scopeRel) && this.keeps(path));
	}

	/**
	 * Turns a `/`-separated path relative to `base` into one relative to the working directory, or `undefined` when it
	 * lies outside the working directory. The relation between the two folders is worked out once, so filtering every
	 * path of an index stays cheap.
	 */
	fromBase(base: string): (path: string) => string | undefined {
		if (isEqual(base, this.workingDirectory, !isLinux)) {
			return path => path;
		}
		if (isEqualOrParent(base, this.workingDirectory, !isLinux)) {
			// A checkout below the working directory, such as a submodule.
			const prefix = relativeTo(this.workingDirectory, base);
			return path => path ? `${prefix}/${path}` : prefix;
		}
		if (isEqualOrParent(this.workingDirectory, base, !isLinux)) {
			// The working directory is a folder inside the checkout.
			const prefix = `${relativeTo(base, this.workingDirectory)}/`;
			return path => path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
		}
		return () => undefined;
	}

	/**
	 * The matcher for Grep's `glob` and the Glob tool's pattern. The pattern is relative to the working directory, a
	 * pattern without `/` also matches the file name at any depth, and a leading `!` excludes what the rest matches.
	 */
	globMatcher(pattern: string): GlobMatcher {
		const negated = pattern.startsWith('!');
		const body = negated ? pattern.slice(1) : pattern;
		const matcher = parse(body);
		const anyDepth = !body.includes('/');
		return path => {
			const matched = matcher(path) || (anyDepth && matcher(basename(path)));
			return negated ? !matched : matched;
		};
	}
}

/**
 * The nearest folder at or above `start` that holds a `.git` folder or file, found from the file system alone. A `.git`
 * file marks a linked worktree or a submodule, where git also starts the checkout.
 */
export async function findCheckoutRoot(start: string): Promise<string | undefined> {
	for (let dir = start; ; dir = dirname(dir)) {
		if (await fs.lstat(join(dir, '.git')).then(() => true, () => false)) {
			return dir;
		}
		if (dirname(dir) === dir) {
			return undefined;
		}
	}
}

/** Whether `folder` has a `.cursorignore` or `.nexusignore` with any content. */
export async function hasOwnIgnoreFiles(folder: string): Promise<boolean> {
	return hasRules(await readRootIgnoreTexts(folder));
}

/**
 * The regular files among the absolute `paths`, built from real paths, that no symbolic link leads to. Ripgrep skips
 * symbolic links while it walks a folder but follows one it is given by name, which could read outside the working
 * directory. A link to a folder anywhere on the path does that too, so the real path must be the path itself.
 */
export async function regularFiles(paths: readonly string[]): Promise<string[]> {
	const kept = await Promise.all(paths.map(async path => {
		try {
			return (await fs.lstat(path)).isFile() && isEqual(await fs.realpath(path), path, !isLinux);
		} catch {
			return false;
		}
	}));
	return paths.filter((_, index) => kept[index]);
}

/**
 * How a result path is written: relative to the main working directory when the file is under it, otherwise absolute,
 * so every path a tool returns can be passed back as `path` and reaches the same file. An absolute path uses the
 * platform's separators, as the Direct scan writes it; ripgrep's output for the index's candidates uses `/`.
 */
export function reportPath(mainDirectory: string, path: string): string {
	const relativePath = relativeTo(mainDirectory, path);
	if (!relativePath || relativePath === '..' || relativePath.startsWith('../') || isAbsolute(relativePath)) {
		return normalize(path);
	}
	return relativePath;
}

/** `target` relative to `root` with `/` separators; empty when they are equal. */
export function relativeTo(root: string, target: string): string {
	return relative(root, target).split(sep).join('/');
}

/** The last segment of a `/`-separated path. */
function basename(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

/** Whether the `/`-separated `path` is `scopeRel` or lies under it; an empty scope holds everything. */
export function inScope(path: string, scopeRel: string): boolean {
	if (!scopeRel || scopeRel === '.') {
		return true;
	}
	const prefix = scopeRel.replace(/\/$/, '');
	return path === prefix || path.startsWith(`${prefix}/`);
}

function hasRules(texts: readonly string[]): boolean {
	return texts.some(text => text.split('\n').some(line => line.trim() && !line.trim().startsWith('#')));
}
