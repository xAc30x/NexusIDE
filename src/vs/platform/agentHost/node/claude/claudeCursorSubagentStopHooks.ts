/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import product from '../../../product/common/product.js';
import { type ICursorCompatHookCommand } from './claudeCursorSessionStartHooks.js';

/**
 * Cursor `subagentStop` commands for the Claude host. Project
 * `.cursor`/`.nexuside` hooks.json plus `~/.cursor/hooks.json`.
 *
 * @see https://cursor.com/docs/hooks
 */
export interface IClaudeCursorSubagentStopInput {
	readonly subagent_type: string;
	readonly status: 'completed' | 'error' | 'aborted';
	readonly task: string;
	readonly description: string;
	readonly summary: string;
	readonly duration_ms: number;
	readonly message_count: number;
	readonly tool_call_count: number;
	readonly loop_count: number;
	readonly modified_files: readonly string[];
	readonly agent_transcript_path: string | null;
	readonly session_id: string;
	readonly conversation_id: string;
	readonly hook_event_name: 'subagentStop';
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: readonly { readonly id: string; readonly value: string }[];
	readonly transcript_path?: string;
	readonly generation_id?: string;
}

export function isClaudeCursorSubagentStopTool(toolName: string): boolean {
	return toolName === 'Task';
}

export function claudeCursorSubagentStopFieldsFromTool(input: unknown, response: unknown, durationMs?: number): {
	readonly subagent_type: string;
	readonly status: 'completed';
	readonly task: string;
	readonly description: string;
	readonly summary: string;
	readonly duration_ms: number;
	readonly message_count: number;
	readonly tool_call_count: number;
	readonly loop_count: number;
	readonly modified_files: readonly string[];
	readonly agent_transcript_path: null;
} {
	const record = (input && typeof input === 'object' && !Array.isArray(input))
		? input as Record<string, unknown>
		: {};
	const subagentType = typeof record.subagent_type === 'string' ? record.subagent_type
		: typeof record.agent_type === 'string' ? record.agent_type
			: typeof record.agent === 'string' ? record.agent
				: 'Task';
	const description = typeof record.description === 'string' ? record.description : '';
	const task = typeof record.prompt === 'string' ? record.prompt
		: typeof record.task === 'string' ? record.task
			: description;
	let summary = '';
	if (typeof response === 'string') {
		summary = response;
	} else {
		try {
			summary = JSON.stringify(response ?? '');
		} catch {
			summary = '';
		}
	}
	return {
		subagent_type: subagentType,
		status: 'completed',
		task,
		description,
		summary,
		duration_ms: typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : 0,
		message_count: 0,
		tool_call_count: 0,
		loop_count: 0,
		modified_files: [],
		agent_transcript_path: null,
	};
}

export async function collectClaudeCursorSubagentStopCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
	const files: { readonly path: string; readonly cwd: string }[] = [];
	const workspaceFolders = (Array.isArray(workspaceFolder) ? workspaceFolder : workspaceFolder ? [workspaceFolder] : [])
		.map(folder => folder.trim())
		.filter(Boolean);
	for (const folder of workspaceFolders) {
		files.push({ path: join(folder, '.cursor', 'hooks.json'), cwd: folder });
		files.push({ path: join(folder, '.nexuside', 'hooks.json'), cwd: folder });
	}
	files.push({ path: join(userHome, '.cursor', 'hooks.json'), cwd: join(userHome, '.cursor') });

	const commands: ICursorCompatHookCommand[] = [];
	const seen = new Set<string>();
	for (const file of files) {
		if (seen.has(file.path)) {
			continue;
		}
		seen.add(file.path);
		for (const entry of await readSubagentStopCommands(file.path)) {
			commands.push({ command: entry.command, cwd: file.cwd, ...(entry.matcher ? { matcher: entry.matcher } : {}) });
		}
	}
	return commands;
}

async function readSubagentStopCommands(filePath: string): Promise<readonly { readonly command: string; readonly matcher?: string }[]> {
	let raw: unknown;
	try {
		raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
	} catch {
		return [];
	}
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return [];
	}
	const hooks = (raw as { hooks?: unknown }).hooks;
	if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) {
		return [];
	}
	const entries = (hooks as { subagentStop?: unknown }).subagentStop;
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: { command: string; matcher?: string }[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			continue;
		}
		const command = (entry as { command?: unknown }).command;
		if (typeof command === 'string' && command.trim()) {
			const matcher = (entry as { matcher?: unknown }).matcher;
			commands.push({
				command,
				...(typeof matcher === 'string' && matcher.trim() ? { matcher } : {}),
			});
		}
	}
	return commands;
}

/**
 * Cursor {@code matcher}: empty/undefined/{@code *} matches everything; otherwise
 * treat as a RegExp against {@code subagent_type}. Invalid patterns fail open.
 */
function subagentStopMatcherMatches(matcher: string | undefined, subagentType: string): boolean {
	if (!matcher || matcher === '*') {
		return true;
	}
	try {
		return new RegExp(matcher).test(subagentType);
	} catch {
		return true;
	}
}

/**
 * Runs Cursor subagentStop commands. Observational: crash/timeout/non-zero
 * exits fail open. `followup_message` is ignored in this slice.
 */
export async function runClaudeCursorSubagentStopHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IClaudeCursorSubagentStopInput,
	runCommand?: (command: string, stdin: string, cwd?: string) => Promise<void>,
	codeRemote?: boolean,
	sessionEnv?: Readonly<Record<string, string>>,
): Promise<void> {
	if (!commands.length) {
		return;
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd) => runShellCommand(command, hookStdin, cwd, codeRemote, sessionEnv));
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		const matcher = typeof entry === 'string' ? undefined : entry.matcher;
		if (!subagentStopMatcherMatches(matcher, input.subagent_type)) {
			continue;
		}
		try {
			await runner(command, stdin, cwd);
		} catch {
			// Fail-open: subagentStop fire never blocks the Task result.
		}
	}
}

function cursorProjectDirEnvFromStdin(stdin: string): Record<string, string> | undefined {
	try {
		const parsed = JSON.parse(stdin) as { workspace_roots?: unknown };
		if (Array.isArray(parsed.workspace_roots) && typeof parsed.workspace_roots[0] === 'string' && parsed.workspace_roots[0].trim()) {
			const dir = parsed.workspace_roots[0];
			return {
				CURSOR_PROJECT_DIR: dir,
				CLAUDE_PROJECT_DIR: dir,
			};
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

function cursorVersionEnv(): Record<string, string> | undefined {
	if (typeof product.version === 'string' && product.version.trim()) {
		return { CURSOR_VERSION: product.version };
	}
	return undefined;
}

function cursorTranscriptPathEnvFromStdin(stdin: string): Record<string, string> | undefined {
	try {
		const parsed = JSON.parse(stdin) as { transcript_path?: unknown };
		if (typeof parsed.transcript_path === 'string' && parsed.transcript_path.trim()) {
			return { CURSOR_TRANSCRIPT_PATH: parsed.transcript_path };
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

function cursorUserEmailEnvFromStdin(stdin: string): Record<string, string> | undefined {
	try {
		const parsed = JSON.parse(stdin) as { user_email?: unknown };
		if (typeof parsed.user_email === 'string' && parsed.user_email.trim()) {
			return { CURSOR_USER_EMAIL: parsed.user_email };
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

function runShellCommand(command: string, stdin: string, cwd?: string, codeRemote?: boolean, sessionEnv?: Readonly<Record<string, string>>): Promise<void> {
	return new Promise((resolve, reject) => {
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];
		const userEmailEnv = cursorUserEmailEnvFromStdin(stdin);
		const transcriptEnv = cursorTranscriptPathEnvFromStdin(stdin);
		const env: NodeJS.ProcessEnv = { ...process.env, ...cursorProjectDirEnvFromStdin(stdin), ...cursorVersionEnv(), ...userEmailEnv, ...transcriptEnv, ...sessionEnv };
		if (!userEmailEnv) {
			delete env.CURSOR_USER_EMAIL;
		}
		if (!transcriptEnv) {
			delete env.CURSOR_TRANSCRIPT_PATH;
		}
		if (codeRemote) {
			env.CURSOR_CODE_REMOTE = 'true';
		} else {
			delete env.CURSOR_CODE_REMOTE;
		}
		const child = spawn(shell, shellArgs, {
			...(cwd ? { cwd } : {}),
			env,
			stdio: ['pipe', 'pipe', 'pipe'],
			timeout: 30_000,
		});
		child.stdin.on('error', () => { /* hooks may exit without reading stdin */ });
		child.stdin.write(stdin);
		child.stdin.end();
		child.on('error', reject);
		child.on('close', () => resolve());
	});
}
