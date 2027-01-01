/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import { StopWatch } from '../../../../base/common/stopwatch.js';
import { URI } from '../../../../base/common/uri.js';
import product from '../../../product/common/product.js';
import type { IParsedHookGroup } from '../../../agentPlugins/common/pluginParsers.js';
import { type ICursorCompatHookCommand } from './claudeCursorSessionStartHooks.js';

/**
 * Cursor `afterAgentThought` commands for the Claude host. Project
 * `.cursor`/`.nexuside` hooks.json plus `~/.cursor/hooks.json`.
 *
 * @see https://cursor.com/docs/hooks
 */
export interface IClaudeCursorAfterAgentThoughtInput {
	readonly text: string;
	readonly duration_ms: number;
	readonly session_id: string;
	readonly conversation_id: string;
	readonly hook_event_name: 'afterAgentThought';
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: readonly { readonly id: string; readonly value: string }[];
	readonly transcript_path?: string;
	readonly generation_id?: string;
}

export interface IClaudeCursorThoughtComplete {
	readonly text: string;
	readonly duration_ms: number;
}

interface IActiveThought {
	text: string;
	readonly clock: StopWatch;
}

/**
 * Aggregates Claude thinking blocks so Cursor `afterAgentThought` can fire
 * when a block finishes.
 */
export class ClaudeCursorThoughtTracker {
	private readonly _active = new Map<string, IActiveThought>();

	observe(message: SDKMessage): IClaudeCursorThoughtComplete | undefined {
		if (message.type !== 'stream_event' || !message.event || typeof message.event !== 'object') {
			return undefined;
		}
		const parent = message.parent_tool_use_id ?? '';
		const event = message.event;
		if (event.type === 'message_start') {
			for (const key of [...this._active.keys()]) {
				if (key.startsWith(`${parent}#`)) {
					this._active.delete(key);
				}
			}
			return undefined;
		}
		if (event.type === 'content_block_start' && event.content_block.type === 'thinking') {
			this._active.set(this._key(parent, event.index), { text: event.content_block.thinking ?? '', clock: StopWatch.create() });
			return undefined;
		}
		if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta') {
			const active = this._active.get(this._key(parent, event.index));
			if (active) {
				active.text += event.delta.thinking;
			}
			return undefined;
		}
		if (event.type === 'content_block_stop') {
			return this._finish(parent, event.index);
		}
		if (event.type === 'message_stop') {
			return this._finishAll(parent);
		}
		return undefined;
	}

	private _key(parent: string, index: number): string {
		return `${parent}#${index}`;
	}

	private _finish(parent: string, index: number): IClaudeCursorThoughtComplete | undefined {
		const key = this._key(parent, index);
		const active = this._active.get(key);
		if (!active) {
			return undefined;
		}
		this._active.delete(key);
		return {
			text: active.text,
			duration_ms: Math.max(0, Math.round(active.clock.elapsed())),
		};
	}

	private _finishAll(parent: string): IClaudeCursorThoughtComplete | undefined {
		let last: IClaudeCursorThoughtComplete | undefined;
		for (const key of [...this._active.keys()]) {
			if (!key.startsWith(`${parent}#`)) {
				continue;
			}
			const index = Number(key.slice(parent.length + 1));
			last = this._finish(parent, index) ?? last;
		}
		return last;
	}
}

export async function collectClaudeCursorAfterAgentThoughtCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
		for (const entry of await readAfterAgentThoughtCommands(file.path)) {
			commands.push({ command: entry.command, cwd: file.cwd, ...(entry.matcher ? { matcher: entry.matcher } : {}) });
		}
	}
	return commands;
}

/** Plugin afterAgentThought hooks run after project and user hooks. */
export function collectClaudeCursorAfterAgentThoughtPluginCommands(plugins: readonly { readonly hooks: readonly IParsedHookGroup[]; readonly pluginDir?: URI }[]): readonly ICursorCompatHookCommand[] {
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

async function readAfterAgentThoughtCommands(filePath: string): Promise<readonly { readonly command: string; readonly matcher?: string }[]> {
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
 * treat as a RegExp against {@code AgentThought}. Invalid patterns fail open.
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

/**
 * Runs Cursor afterAgentThought commands. Observational: crash/timeout/non-zero
 * exits fail open and never rewrite thinking text.
 */
export async function runClaudeCursorAfterAgentThoughtHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IClaudeCursorAfterAgentThoughtInput,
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
		const matcher = typeof entry === 'string' ? undefined : entry.matcher;
		const env = typeof entry === 'string' ? undefined : entry.env;
		if (!afterAgentThoughtMatcherMatches(matcher)) {
			continue;
		}
		try {
			await runner(command, stdin, cwd, env);
		} catch {
			// Fail-open: afterAgentThought never rewrites thinking.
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
