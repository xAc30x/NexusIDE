/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import { URI } from '../../../../base/common/uri.js';
import product from '../../../product/common/product.js';
import type { IParsedHookGroup } from '../../../agentPlugins/common/pluginParsers.js';
import { type ICursorCompatHookCommand } from './claudeCursorSessionStartHooks.js';

/**
 * Cursor `preCompact` commands for the Claude host. Project `.cursor`/`.nexuside`
 * hooks.json plus `~/.cursor/hooks.json`.
 *
 * @see https://cursor.com/docs/hooks
 */
export interface IClaudeCursorPreCompactInput {
	readonly trigger: 'auto' | 'manual';
	readonly context_usage_percent: number;
	readonly context_tokens: number;
	readonly context_window_size: number;
	readonly message_count: number;
	readonly messages_to_compact: number;
	readonly is_first_compaction: boolean;
	readonly session_id: string;
	readonly conversation_id: string;
	readonly hook_event_name: 'preCompact';
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: readonly { readonly id: string; readonly value: string }[];
	readonly transcript_path?: string;
	readonly generation_id?: string;
}

export function claudeCursorPreCompactTrigger(trigger: unknown): 'auto' | 'manual' {
	return trigger === 'manual' ? 'manual' : 'auto';
}

export async function collectClaudeCursorPreCompactCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
		for (const command of await readPreCompactCommands(file.path)) {
			commands.push({ command, cwd: file.cwd });
		}
	}
	return commands;
}

/** Plugin preCompact hooks run after project and user hooks. */
export function collectClaudeCursorPreCompactPluginCommands(plugins: readonly { readonly hooks: readonly IParsedHookGroup[]; readonly pluginDir?: URI }[]): readonly ICursorCompatHookCommand[] {
	const commands: ICursorCompatHookCommand[] = [];
	for (const plugin of plugins) {
		const pluginDir = plugin.pluginDir;
		if (!pluginDir || pluginDir.scheme !== 'file') {
			continue;
		}
		for (const group of plugin.hooks) {
			if (group.originalId !== 'preCompact' && group.type !== 'PreCompact') {
				continue;
			}
			for (const entry of group.commands) {
				const command = entry.command?.trim();
				if (!command) {
					continue;
				}
				commands.push({
					command,
					cwd: entry.cwd?.fsPath ?? pluginDir.fsPath,
					env: {
						...(entry.env ?? {}),
						CURSOR_PLUGIN_ROOT: pluginDir.fsPath,
					},
				});
			}
		}
	}
	return commands;
}

async function readPreCompactCommands(filePath: string): Promise<readonly string[]> {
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
	const entries = (hooks as { preCompact?: unknown }).preCompact;
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: string[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			continue;
		}
		const command = (entry as { command?: unknown }).command;
		if (typeof command === 'string' && command.trim()) {
			commands.push(command);
		}
	}
	return commands;
}

/**
 * Runs Cursor preCompact commands. Observational: crash/timeout/non-zero
 * exits fail open and never modify compaction.
 */
export async function runClaudeCursorPreCompactHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IClaudeCursorPreCompactInput,
	runCommand?: (command: string, stdin: string, cwd?: string, env?: Readonly<Record<string, string>>) => Promise<void>,
	codeRemote?: boolean,
	sessionEnv?: Readonly<Record<string, string>>,
): Promise<void> {
	if (!commands.length) {
		return;
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd, env) => runShellCommand(command, hookStdin, cwd, codeRemote, { ...sessionEnv, ...env }));
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		const env = typeof entry === 'string' ? undefined : entry.env;
		try {
			await runner(command, stdin, cwd, env);
		} catch {
			// Fail-open: preCompact never blocks compaction.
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
