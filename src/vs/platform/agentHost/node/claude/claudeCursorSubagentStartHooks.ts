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
 * Cursor `subagentStart` commands for the Claude host. Project
 * `.cursor`/`.nexuside` hooks.json plus `~/.cursor/hooks.json`.
 *
 * @see https://cursor.com/docs/hooks
 */
export interface IClaudeCursorSubagentStartInput {
	readonly subagent_id: string;
	readonly subagent_type: string;
	readonly task: string;
	readonly parent_conversation_id: string;
	readonly tool_call_id: string;
	readonly subagent_model: string;
	readonly is_parallel_worker: boolean;
	readonly git_branch?: string;
	readonly session_id: string;
	readonly conversation_id: string;
	readonly hook_event_name: 'subagentStart';
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: readonly { readonly id: string; readonly value: string }[];
	readonly transcript_path?: string;
	readonly generation_id?: string;
}

export interface IClaudeCursorSubagentStartResult {
	readonly permissionDecision: 'deny';
	readonly permissionDecisionReason?: string;
}

interface IHookCommandResult {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
}

export function isClaudeCursorSubagentStartTool(toolName: string): boolean {
	return toolName === 'Task';
}

export function claudeCursorSubagentStartFieldsFromToolInput(input: unknown, fallbackModel: string, toolCallId?: string): {
	readonly subagent_id: string;
	readonly subagent_type: string;
	readonly task: string;
	readonly tool_call_id: string;
	readonly subagent_model: string;
	readonly is_parallel_worker: boolean;
} {
	const record = (input && typeof input === 'object' && !Array.isArray(input))
		? input as Record<string, unknown>
		: {};
	const toolCall = typeof toolCallId === 'string' ? toolCallId : '';
	const subagentType = typeof record.subagent_type === 'string' ? record.subagent_type
		: typeof record.agent_type === 'string' ? record.agent_type
			: typeof record.agent === 'string' ? record.agent
				: 'Task';
	const task = typeof record.description === 'string' ? record.description
		: typeof record.prompt === 'string' ? record.prompt
			: typeof record.task === 'string' ? record.task
				: '';
	const subagentModel = typeof record.model === 'string' && record.model.trim() ? record.model : fallbackModel;
	return {
		subagent_id: toolCall,
		subagent_type: subagentType,
		task,
		tool_call_id: toolCall,
		subagent_model: subagentModel,
		is_parallel_worker: record.is_parallel_worker === true,
	};
}

export function claudeCursorSubagentStartDeny(reason?: string): {
	readonly continue: false;
	readonly stopReason?: string;
	readonly hookSpecificOutput: {
		readonly hookEventName: 'PreToolUse';
		readonly permissionDecision: 'deny';
		readonly permissionDecisionReason?: string;
	};
} {
	return {
		continue: false,
		...(reason ? { stopReason: reason } : {}),
		hookSpecificOutput: {
			hookEventName: 'PreToolUse',
			permissionDecision: 'deny',
			...(reason ? { permissionDecisionReason: reason } : {}),
		},
	};
}

export async function collectClaudeCursorSubagentStartCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
		for (const entry of await readSubagentStartCommands(file.path)) {
			commands.push({
				command: entry.command,
				cwd: file.cwd,
				...(entry.matcher ? { matcher: entry.matcher } : {}),
				...(entry.failClosed ? { failClosed: true } : {}),
			});
		}
	}
	return commands;
}

async function readSubagentStartCommands(filePath: string): Promise<readonly { readonly command: string; readonly matcher?: string; readonly failClosed?: boolean }[]> {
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
	const entries = (hooks as { subagentStart?: unknown }).subagentStart;
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: { command: string; matcher?: string; failClosed?: boolean }[] = [];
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
				...((entry as { failClosed?: unknown }).failClosed === true ? { failClosed: true } : {}),
			});
		}
	}
	return commands;
}

/**
 * Cursor {@code matcher}: empty/undefined/{@code *} matches everything; otherwise
 * treat as a RegExp against {@code subagent_type}. Invalid patterns fail open.
 */
function subagentStartMatcherMatches(matcher: string | undefined, subagentType: string): boolean {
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
 * Runs Cursor subagentStart commands. `{ permission: "deny"|"ask" }`,
 * exit code 2, or malformed JSON deny the Task call. `ask` is treated as deny.
 * Crash/timeout/non-zero exits fail open unless `failClosed` is set.
 */
export async function runClaudeCursorSubagentStartHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IClaudeCursorSubagentStartInput,
	runCommand?: (command: string, stdin: string, cwd?: string) => Promise<IHookCommandResult>,
	codeRemote?: boolean,
	sessionEnv?: Readonly<Record<string, string>>,
): Promise<IClaudeCursorSubagentStartResult | undefined> {
	if (!commands.length) {
		return undefined;
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd) => runShellCommand(command, hookStdin, cwd, codeRemote, sessionEnv));
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		const matcher = typeof entry === 'string' ? undefined : entry.matcher;
		const failClosed = typeof entry === 'string' ? false : entry.failClosed === true;
		if (!subagentStartMatcherMatches(matcher, input.subagent_type)) {
			continue;
		}
		try {
			const result = await runner(command, stdin, cwd);
			if (result.code === 2) {
				const reason = result.stdout.trim() || result.stderr.trim();
				return { permissionDecision: 'deny', ...(reason ? { permissionDecisionReason: reason } : {}) };
			}
			if (result.code !== 0) {
				if (failClosed) {
					const reason = result.stderr.trim() || result.stdout.trim() || `Hook command exited with code ${result.code}`;
					return { permissionDecision: 'deny', permissionDecisionReason: reason };
				}
				continue;
			}
			if (!result.stdout.trim()) {
				if (failClosed) {
					return { permissionDecision: 'deny', permissionDecisionReason: 'Hook returned no output' };
				}
				continue;
			}
			try {
				const parsed = JSON.parse(result.stdout) as {
					permission?: unknown;
					permissionDecision?: unknown;
					user_message?: unknown;
					agent_message?: unknown;
					permissionDecisionReason?: unknown;
				};
				if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
					return { permissionDecision: 'deny', permissionDecisionReason: 'Hook returned a non-object JSON response' };
				}
				if (parsed.permissionDecision === 'deny' || parsed.permissionDecision === 'ask') {
					return {
						permissionDecision: 'deny',
						...(typeof parsed.permissionDecisionReason === 'string' ? { permissionDecisionReason: parsed.permissionDecisionReason } : {}),
					};
				}
				if (parsed.permission === 'deny' || parsed.permission === 'ask') {
					const reason = typeof parsed.user_message === 'string' ? parsed.user_message
						: typeof parsed.agent_message === 'string' ? parsed.agent_message
							: undefined;
					return { permissionDecision: 'deny', ...(reason ? { permissionDecisionReason: reason } : {}) };
				}
			} catch {
				return { permissionDecision: 'deny', permissionDecisionReason: 'Hook returned invalid JSON' };
			}
		} catch (error) {
			if (failClosed) {
				const reason = error instanceof Error && error.message.trim()
					? error.message.trim()
					: 'Hook failed (failClosed)';
				return { permissionDecision: 'deny', permissionDecisionReason: reason };
			}
			// Spawn failures fail open.
		}
	}
	return undefined;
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

function runShellCommand(command: string, stdin: string, cwd?: string, codeRemote?: boolean, sessionEnv?: Readonly<Record<string, string>>): Promise<IHookCommandResult> {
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
		let stdout = '';
		let stderr = '';
		child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
		child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
		child.stdin.on('error', () => { /* hooks may exit without reading stdin */ });
		child.stdin.write(stdin);
		child.stdin.end();
		child.on('error', reject);
		child.on('close', code => {
			resolve({ code: code ?? 1, stdout, stderr });
		});
	});
}
