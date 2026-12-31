/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HOOKS_BY_TARGET, HookType } from './hookTypes.js';
import { Target } from './promptTypes.js';

const COPILOT_CLI_HOOK_TYPE_MAP: Record<string, HookType> = HOOKS_BY_TARGET[Target.GitHubCopilot];

/**
 * Cached inverse mapping from HookType to Copilot CLI hook type name.
 * Lazily computed on first access.
 */
let _hookTypeToCopilotCliName: Map<HookType, string> | undefined;

function getHookTypeToCopilotCliNameMap(): Map<HookType, string> {
	if (!_hookTypeToCopilotCliName) {
		_hookTypeToCopilotCliName = new Map();
		for (const [copilotCliName, hookType] of Object.entries(COPILOT_CLI_HOOK_TYPE_MAP)) {
			_hookTypeToCopilotCliName.set(hookType, copilotCliName);
		}
	}
	return _hookTypeToCopilotCliName;
}

/**
 * Resolves a Copilot CLI hook type name to our abstract HookType.
 */
export function resolveCopilotCliHookType(name: string): HookType | undefined {
	return (COPILOT_CLI_HOOK_TYPE_MAP as Record<string, HookType>)[name];
}

/**
 * Cursor `.cursor/hooks.json` event names. Lifecycle aliases that overlap Copilot CLI
 * stay out of {@link HOOKS_BY_TARGET} so reverse lookup still exports Copilot CLI names
 * (`agentStop`, `userPromptSubmitted`). Overlapping aliases, shell, file, before/after MCP,
 * afterAgentResponse, and workspaceOpen also live in Agent Host `HOOK_TYPE_MAP` so Copilot
 * SessionHooks can execute them. preCompact fires on Copilot `session.compaction_start`
 * (dedicated host path). afterAgentThought fires when a reasoning block finishes
 * (dedicated host path). Tab remains discovery-only until dedicated runtime firing.
 *
 * @see https://cursor.com/docs/hooks
 */
export function resolveCursorHookType(name: string): HookType | undefined {
	switch (name) {
		case 'stop':
			return HookType.Stop;
		case 'beforeSubmitPrompt':
			return HookType.UserPromptSubmit;
		case 'postToolUseFailure':
			// Cursor names tool failures separately; Copilot CLI uses errorOccurred.
			return HookType.ErrorOccurred;
		case 'beforeShellExecution':
			return HookType.BeforeShellExecution;
		case 'afterShellExecution':
			return HookType.AfterShellExecution;
		case 'beforeMCPExecution':
			return HookType.BeforeMCPExecution;
		case 'afterMCPExecution':
			return HookType.AfterMCPExecution;
		case 'beforeReadFile':
			return HookType.BeforeReadFile;
		case 'afterFileEdit':
			return HookType.AfterFileEdit;
		case 'afterAgentResponse':
			return HookType.AfterAgentResponse;
		case 'afterAgentThought':
			return HookType.AfterAgentThought;
		case 'beforeTabFileRead':
			return HookType.BeforeTabFileRead;
		case 'afterTabFileEdit':
			return HookType.AfterTabFileEdit;
		case 'workspaceOpen':
			return HookType.WorkspaceOpen;
		default:
			return undefined;
	}
}

/**
 * Gets the Copilot CLI hook type name for a given abstract HookType.
 * Returns undefined if the hook type is not supported in Copilot CLI.
 */
export function getCopilotCliHookTypeName(hookType: HookType): string | undefined {
	return getHookTypeToCopilotCliNameMap().get(hookType);
}
