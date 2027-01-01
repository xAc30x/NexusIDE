/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceSet } from '../../../../../../base/common/map.js';
import { isEqual } from '../../../../../../base/common/resources.js';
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
 * project `.cursor/hooks.json` / `.nexuside/hooks.json` when {@link workingDirectory}
 * is set, plus `~/.cursor/hooks.json`.
 */
function cursorCompatHookFiles(workingDirectory: URI | undefined, userHome: URI): URI[] {
	const files: URI[] = [];
	if (workingDirectory) {
		for (const segments of CURSOR_COMPAT_PROJECT_HOOK_FILES) {
			files.push(URI.joinPath(workingDirectory, ...segments));
		}
	}
	files.push(URI.joinPath(userHome, ...CURSOR_COMPAT_USER_HOOK_FILE));
	return files;
}

/**
 * Loads Cursor/NexusIDE `hooks.json` files and parses Copilot-executable hooks
 * into {@link IParsedHookGroup}s for Copilot SDK {@code SessionHooks} handlers
 * (lifecycle aliases; shell/file before/after; before/after MCP; afterAgentResponse;
 * workspaceOpen is discovered here and executed on the IDE workspace-open host path).
 *
 * Tab events remain ignored by {@link parseHooksJson} here (Tab host path).
 * afterAgentThought fires on the reasoning-finish host path. Does not dump
 * `.cursor/` as a Copilot {@code hookDirectories} root.
 */
export async function scanCursorCompatHooks(
	workingDirectory: URI | undefined,
	userHome: URI,
	fileService: IFileService,
): Promise<readonly IParsedHookGroup[]> {
	const result: IParsedHookGroup[] = [];
	const seen = new ResourceSet();
	for (const uri of cursorCompatHookFiles(workingDirectory, userHome)) {
		if (seen.has(uri)) {
			continue;
		}
		seen.add(uri);
		const raw = await readJsonFile(uri, fileService);
		if (raw === undefined) {
			continue;
		}
		// Cursor runs user hooks from ~/.cursor/ and project hooks from the workspace root.
		const cwdRoot = isEqual(uri, URI.joinPath(userHome, ...CURSOR_COMPAT_USER_HOOK_FILE))
			? URI.joinPath(userHome, '.cursor')
			: workingDirectory;
		result.push(...parseHooksJson(uri, raw, cwdRoot, userHome));
	}
	return result;
}
