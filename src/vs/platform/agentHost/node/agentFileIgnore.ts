/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from '../../../base/common/path.js';
import { InstantGrepIgnore, readRootIgnoreTexts } from './instantGrep/instantGrepIgnore.js';
import { relativeTo } from './instantGrep/instantGrepScope.js';

/**
 * Cursor parity: agent file tools (Read/Write/Edit and Copilot view/edit)
 * must not touch paths excluded by the workspace `.cursorignore` /
 * `.nexusignore`. Terminal and MCP tools stay unrestricted — same limit
 * Cursor documents.
 *
 * Only those two root ignore files apply here. The codebase-index default
 * ignore list (lock files, media, etc.) is for search quality, not agent
 * tool denial.
 */

/** Denial message shown when a file tool targets an ignored path. */
export const AGENT_FILE_IGNORE_DENY_MESSAGE = 'Path is blocked by .cursorignore or .nexusignore';

/**
 * Relative path under `workingDirectory` for ignore matching, or `undefined`
 * when `filePath` is outside that folder (Cursor ignore files do not apply).
 * Sync so callers can skip an `await` before parking on permission prompts.
 */
export function agentFileIgnoreRelativePath(workingDirectory: string, filePath: string): string | undefined {
	const absolute = isAbsolute(filePath) ? filePath : resolve(workingDirectory, filePath);
	const relative = relativeTo(workingDirectory, absolute);
	if (!relative || relative === '.' || relative.startsWith('../') || relative === '..') {
		return undefined;
	}
	return relative;
}

/**
 * Whether `filePath` (absolute or cwd-relative) is excluded by the workspace
 * root `.cursorignore` / `.nexusignore`. Paths outside `workingDirectory`
 * are not governed by this workspace's ignore files.
 */
export async function isAgentFileToolPathIgnored(workingDirectory: string, filePath: string): Promise<boolean> {
	const relative = agentFileIgnoreRelativePath(workingDirectory, filePath);
	if (relative === undefined) {
		return false;
	}
	const ignore = InstantGrepIgnore.fromTexts(await readRootIgnoreTexts(workingDirectory));
	// Match as a file and as a directory so `secrets/` blocks `LS secrets`.
	return ignore.ignores(relative) || ignore.ignores(relative, true);
}

/** Sync helper for unit tests: match a `/`-separated path against ignore-file texts. */
export function isIgnoredByAgentIgnoreTexts(relativePath: string, ignoreTexts: readonly string[], isDir = false): boolean {
	return InstantGrepIgnore.fromTexts(ignoreTexts).ignores(relativePath, isDir);
}
