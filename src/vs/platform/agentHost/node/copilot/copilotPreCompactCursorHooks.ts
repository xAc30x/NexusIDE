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
import type { IParsedHookGroup } from '../../../agentPlugins/common/pluginParsers.js';
import { URI } from '../../../../base/common/uri.js';

/**
 * Cursor `preCompact` commands. Project `.cursor`/`.nexuside` hooks.json plus
 * `~/.cursor/hooks.json`. Kept out of Copilot SessionHooks — the SDK has no
 * compact handler; we fire on `session.compaction_start`.
 *
 * @see https://cursor.com/docs/hooks
 */
/** A Cursor hook command and the working directory Cursor runs it from. */
export interface ICursorCompatHookCommand {
	readonly command: string;
	readonly cwd: string;
	readonly env?: Readonly<Record<string, string>>;
}

export async function collectPreCompactCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
export function collectPreCompactPluginCommands(plugins: readonly { readonly hooks: readonly IParsedHookGroup[]; readonly pluginDir?: URI }[]): readonly ICursorCompatHookCommand[] {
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

/** Cursor preCompact stdin — observational; cannot block compaction. */
export interface IPreCompactHookInput {
	readonly trigger: 'auto' | 'manual';
	readonly context_usage_percent?: number;
	readonly context_tokens?: number;
	readonly context_window_size?: number;
	readonly message_count?: number;
	readonly messages_to_compact?: number;
	readonly is_first_compaction?: boolean;
	readonly conversation_id?: string;
	readonly hook_event_name?: string;
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: ReadonlyArray<{ readonly id: string; readonly value: string }>;
	readonly generation_id?: string;
	readonly transcript_path?: string;
	readonly user_email?: string | null;
}

export interface IPreCompactHookResult {
	/** Concatenated Cursor `user_message` fields from hook stdout. */
	readonly userMessage?: string;
}

/**
 * Runs Cursor preCompact commands. Fail-open on crash/timeout/non-schema
 * output (Cursor default). Compaction is never blocked.
 */
export async function runPreCompactHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IPreCompactHookInput,
	runCommand?: (command: string, stdin: string, cwd?: string, env?: Readonly<Record<string, string>>) => Promise<string>,
	codeRemote?: boolean,
): Promise<IPreCompactHookResult> {
	if (!commands.length) {
		return {};
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd, env) => runShellCommand(command, hookStdin, codeRemote, cwd, env));
	const userMessages: string[] = [];
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		const env = typeof entry === 'string' ? undefined : entry.env;
		try {
			const output = await runner(command, stdin, cwd, env);
			if (!output.trim()) {
				continue;
			}
			const parsed = JSON.parse(output) as { user_message?: unknown };
			if (parsed && typeof parsed === 'object' && typeof parsed.user_message === 'string' && parsed.user_message.trim()) {
				userMessages.push(parsed.user_message.trim());
			}
		} catch {
			// Fail-open: hook failures do not block or modify compaction.
		}
	}
	return userMessages.length ? { userMessage: userMessages.join('\n') } : {};
}

/** Maps Copilot compaction trigger onto Cursor's auto/manual values. */
export function toCursorPreCompactTrigger(trigger: string | undefined): 'auto' | 'manual' {
	return trigger === 'manual' ? 'manual' : 'auto';
}

export function contextUsagePercent(currentTokens: number | undefined, tokenLimit: number | undefined): number | undefined {
	if (currentTokens === undefined || tokenLimit === undefined || tokenLimit <= 0) {
		return undefined;
	}
	return Math.max(0, Math.min(100, Math.round((currentTokens / tokenLimit) * 100)));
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

function cursorVersionEnv(): Record<string, string> | undefined {
	if (typeof product.version === 'string' && product.version.trim()) {
		return { CURSOR_VERSION: product.version };
	}
	return undefined;
}

function cursorCodeRemoteEnv(codeRemote?: boolean): Record<string, string> | undefined {
	return codeRemote ? { CURSOR_CODE_REMOTE: 'true' } : undefined;
}

function runShellCommand(command: string, stdin: string, codeRemote?: boolean, cwd?: string, hookEnv?: Readonly<Record<string, string>>): Promise<string> {
	return new Promise((resolve, reject) => {
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];
		const child = spawn(shell, shellArgs, {
			...(cwd ? { cwd } : {}),
			env: { ...process.env, ...cursorProjectDirEnvFromStdin(stdin), ...cursorTranscriptPathEnvFromStdin(stdin), ...cursorUserEmailEnvFromStdin(stdin), ...cursorCodeRemoteEnv(codeRemote), ...cursorVersionEnv(), ...hookEnv },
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
			if (code === 0) {
				resolve(stdout);
			} else {
				reject(new Error(stderr || stdout || `exit ${code}`));
			}
		});
	});
}
