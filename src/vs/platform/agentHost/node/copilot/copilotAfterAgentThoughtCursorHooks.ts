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
 * Cursor `afterAgentThought` commands. Project `.cursor`/`.nexuside` hooks.json
 * plus `~/.cursor/hooks.json`. Kept out of Copilot SessionHooks — the SDK has no
 * thought handler; we fire when a reasoning block finishes.
 *
 * @see https://cursor.com/docs/hooks
 */
/** A Cursor hook command and the working directory Cursor runs it from. */
export interface ICursorCompatHookCommand {
	readonly command: string;
	readonly cwd: string;
	readonly env?: Readonly<Record<string, string>>;
}

export async function collectAfterAgentThoughtCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
		for (const command of await readAfterAgentThoughtCommands(file.path)) {
			commands.push({ command, cwd: file.cwd });
		}
	}
	return commands;
}

/** Plugin afterAgentThought hooks run after project and user hooks. */
export function collectAfterAgentThoughtPluginCommands(plugins: readonly { readonly hooks: readonly IParsedHookGroup[]; readonly pluginDir?: URI }[]): readonly ICursorCompatHookCommand[] {
	const commands: ICursorCompatHookCommand[] = [];
	for (const plugin of plugins) {
		const pluginDir = plugin.pluginDir;
		if (!pluginDir || pluginDir.scheme !== 'file') {
			continue;
		}
		for (const group of plugin.hooks) {
			if (group.originalId !== 'afterAgentThought' && group.type !== 'AfterAgentThought') {
				continue;
			}
			for (const entry of group.commands) {
				const command = entry.command?.trim();
				if (!command || !afterAgentThoughtMatcherMatches(entry.matcher)) {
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

async function readAfterAgentThoughtCommands(filePath: string): Promise<readonly string[]> {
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
	const entries = (hooks as { afterAgentThought?: unknown }).afterAgentThought;
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: string[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			continue;
		}
		const command = (entry as { command?: unknown }).command;
		const matcher = (entry as { matcher?: unknown }).matcher;
		if (typeof command === 'string' && command.trim() && afterAgentThoughtMatcherMatches(typeof matcher === 'string' ? matcher : undefined)) {
			commands.push(command);
		}
	}
	return commands;
}

/**
 * Cursor afterAgentThought matcher is compared against the value `AgentThought`.
 * Empty matcher matches everything; invalid regex fail-opens (run the hook).
 */
function afterAgentThoughtMatcherMatches(matcher: string | undefined): boolean {
	if (!matcher || matcher === '*') {
		return true;
	}
	try {
		return new RegExp(matcher).test('AgentThought');
	} catch {
		return true;
	}
}

/** Cursor afterAgentThought stdin — observational; no output fields. */
export interface IAfterAgentThoughtHookInput {
	readonly text: string;
	readonly duration_ms?: number;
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

/**
 * Runs Cursor afterAgentThought commands. Fail-open on crash/timeout/non-schema
 * output (Cursor default). No supported output fields.
 */
export async function runAfterAgentThoughtHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IAfterAgentThoughtHookInput,
	runCommand?: (command: string, stdin: string, cwd?: string, env?: Readonly<Record<string, string>>) => Promise<string>,
	codeRemote?: boolean,
): Promise<void> {
	if (!commands.length) {
		return;
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd, env) => runShellCommand(command, hookStdin, codeRemote, cwd, env));
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		const env = typeof entry === 'string' ? undefined : entry.env;
		try {
			await runner(command, stdin, cwd, env);
		} catch {
			// Fail-open: hook failures do not affect the agent turn.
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
