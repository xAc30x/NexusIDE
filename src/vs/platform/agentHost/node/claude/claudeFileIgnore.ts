/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SyncHookJSONOutput } from '@anthropic-ai/claude-agent-sdk';
import { AGENT_FILE_IGNORE_DENY_MESSAGE, agentFileIgnoreRelativePath, isAgentFileToolPathIgnoredInAnyRoot } from '../agentFileIgnore.js';
import { CLAUDE_INSTANT_GREP_MCP_SERVER_NAME } from './claudeInstantGrepMcp.js';
import { getClaudeToolPath } from './claudeToolDisplay.js';

/**
 * Claude tools that take a filesystem path Cursor would block via
 * `.cursorignore` (content + search/list). Bash and other MCP stay unrestricted.
 * Instant Grep replaces the SDK Grep/Glob builtins, so those MCP names are
 * checked too when the call names a path.
 */
const CLAUDE_FILE_PATH_TOOLS = new Set([
	'Read',
	'Write',
	'Edit',
	'MultiEdit',
	'NotebookRead',
	'NotebookEdit',
	'Glob',
	'Grep',
	'LS',
]);

const INSTANT_GREP_MCP_PREFIX = `mcp__${CLAUDE_INSTANT_GREP_MCP_SERVER_NAME}__`;

/** Bare Claude tool name, including Instant Grep MCP replacements for Grep/Glob. */
export function claudeFileIgnoreToolName(toolName: string): string {
	return toolName.startsWith(INSTANT_GREP_MCP_PREFIX) ? toolName.slice(INSTANT_GREP_MCP_PREFIX.length) : toolName;
}

/**
 * Path a Claude file tool is about to touch, or `undefined` when the tool is
 * not ignore-checked or the call names no path (workspace-wide Grep/Glob).
 */
export function getClaudeFileIgnorePath(toolName: string, input: unknown, blockedPath?: string): string | undefined {
	const bare = claudeFileIgnoreToolName(toolName);
	if (!CLAUDE_FILE_PATH_TOOLS.has(bare)) {
		return undefined;
	}
	if (blockedPath) {
		return blockedPath;
	}
	return getClaudeToolPath(bare, input);
}

/**
 * Whether any workspace folder that contains the tool path ignores it.
 * Calls with no path are not denied here: Instant Grep applies ignore rules
 * to the files it returns.
 */
export async function isClaudeToolCallDeniedByFileIgnore(
	workingDirectories: readonly string[],
	toolName: string,
	input: unknown,
	blockedPath?: string,
): Promise<boolean> {
	const filePath = getClaudeFileIgnorePath(toolName, input, blockedPath);
	if (!filePath || workingDirectories.length === 0) {
		return false;
	}
	return isAgentFileToolPathIgnoredInAnyRoot(workingDirectories, filePath);
}

/** True when `filePath` sits inside at least one of `workingDirectories`. */
export function isClaudeFileIgnorePathInWorkspace(workingDirectories: readonly string[], filePath: string): boolean {
	return workingDirectories.some(directory => agentFileIgnoreRelativePath(directory, filePath) !== undefined);
}

/**
 * SDK PreToolUse deny for an ignored path. PreToolUse runs for every tool
 * call, including tools the SDK auto-approves without invoking `canUseTool`.
 */
export function claudeFileIgnorePreToolUseDeny(): SyncHookJSONOutput {
	return {
		continue: false,
		stopReason: AGENT_FILE_IGNORE_DENY_MESSAGE,
		hookSpecificOutput: {
			hookEventName: 'PreToolUse',
			permissionDecision: 'deny',
			permissionDecisionReason: AGENT_FILE_IGNORE_DENY_MESSAGE,
		},
	};
}

/** PreToolUse result that denies the call when ignore rules block its path. */
export async function claudeFileIgnorePreToolUse(
	workingDirectories: readonly string[],
	toolName: string,
	input: unknown,
): Promise<SyncHookJSONOutput | undefined> {
	if (await isClaudeToolCallDeniedByFileIgnore(workingDirectories, toolName, input)) {
		return claudeFileIgnorePreToolUseDeny();
	}
	return undefined;
}
