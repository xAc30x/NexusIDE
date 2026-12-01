/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isEqualOrParent } from '../../../../base/common/extpath.js';
import { parse } from '../../../../base/common/glob.js';
import { isAbsolute, relative, sep } from '../../../../base/common/path.js';
import { isLinux } from '../../../../base/common/platform.js';

/** Whether a `/`-separated path relative to the working directory is kept by a glob. */
export type GlobMatcher = (path: string) => boolean;

/**
 * One working directory's view of a search: paths relative to it and one set of glob rules. The index and the Direct
 * scan both answer through it, so they give the same answer (`docs/adr/0002-search-scope.md`).
 */
export class SearchScope {

	constructor(readonly workingDirectory: string) { }

	/**
	 * Turns a `/`-separated path relative to `base` into one relative to the working directory, or `undefined` when it
	 * lies outside the working directory. The relation between the two folders is worked out once, so filtering every
	 * path of an index stays cheap.
	 */
	fromBase(base: string): (path: string) => string | undefined {
		if (base === this.workingDirectory) {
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
 * How a result path is written: relative to the main working directory when the file is under it, otherwise absolute,
 * so every path a tool returns can be passed back as `path` and reaches the same file.
 */
export function reportPath(mainDirectory: string, path: string): string {
	const relativePath = relativeTo(mainDirectory, path);
	if (!relativePath || relativePath === '..' || relativePath.startsWith('../') || isAbsolute(relativePath)) {
		return path;
	}
	return relativePath;
}

/** `target` relative to `root` with `/` separators; empty when they are equal. */
export function relativeTo(root: string, target: string): string {
	return relative(root, target).split(sep).join('/');
}

/** The last segment of a `/`-separated path. */
export function basename(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}
