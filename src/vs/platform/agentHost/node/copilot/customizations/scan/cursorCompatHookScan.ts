/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceSet } from '../../../../../../base/common/map.js';
import { URI } from '../../../../../../base/common/uri.js';
import { IFileService } from '../../../../../files/common/files.js';
import { parseHooksJson, readJsonFile, type IParsedHookGroup } from '../../../../../agentPlugins/common/pluginParsers.js';

/**
 * Project/user single-file hooks that mirror Cursor's `.cursor/hooks.json` layout.
 * Only these files are read — never the whole `.cursor/` tree (non-hook JSON lives there).
 */
const CURSOR_COMPAT_PROJECT_HOOK_FILES: readonly (readonly string[])[] = [
	['.cursor', 'hooks.json'],
	['.nexuside', 'hooks.json'],
];

const CURSOR_COMPAT_USER_HOOK_FILE: readonly string[] = ['.cursor', 'hooks.json'];

/**
 * Hook files a Copilot session should execute for Cursor/NexusIDE compat:
 * project `.cursor/hooks.json` / `.nexuside/hooks.json` for every workspace
 * root, plus `~/.cursor/hooks.json`.
 */
function cursorCompatHookFiles(workingDirectory: URI | readonly URI[] | undefined, userHome: URI): { readonly uri: URI; readonly cwd: URI | undefined }[] {
	const files: { readonly uri: URI; readonly cwd: URI | undefined }[] = [];
	const roots = workingDirectory === undefined ? [] : Array.isArray(workingDirectory) ? workingDirectory : [workingDirectory];
	for (const root of roots) {
		for (const segments of CURSOR_COMPAT_PROJECT_HOOK_FILES) {
			files.push({ uri: URI.joinPath(root, ...segments), cwd: root });
		}
	}
	files.push({ uri: URI.joinPath(userHome, ...CURSOR_COMPAT_USER_HOOK_FILE), cwd: URI.joinPath(userHome, '.cursor') });
	return files;
}

/**
 * Loads Cursor/NexusIDE `hooks.json` files and parses Copilot-executable hooks
 * into {@link IParsedHookGroup}s for Copilot SDK {@code SessionHooks} handlers
 * (lifecycle aliases; shell/file before/after; before/after MCP; afterAgentResponse;
 * workspaceOpen is discovered here and executed on the IDE workspace-open host path;
 * afterAgentThought is discovered here and executed on the reasoning-finish host path).
 *
 * Tab events remain ignored by {@link parseHooksJson} here (Tab host path).
 * Does not dump
 * `.cursor/` as a Copilot {@code hookDirectories} root.
 */
export async function scanCursorCompatHooks(
	workingDirectory: URI | readonly URI[] | undefined,
	userHome: URI,
	fileService: IFileService,
): Promise<readonly IParsedHookGroup[]> {
	const result: IParsedHookGroup[] = [];
	const seen = new ResourceSet();
	for (const file of cursorCompatHookFiles(workingDirectory, userHome)) {
		if (seen.has(file.uri)) {
			continue;
		}
		seen.add(file.uri);
		const raw = await readJsonFile(file.uri, fileService);
		if (raw === undefined) {
			continue;
		}
		// Cursor runs user hooks from ~/.cursor/ and project hooks from that root.
		result.push(...parseHooksJson(file.uri, raw, file.cwd, userHome));
	}
	return result;
}
