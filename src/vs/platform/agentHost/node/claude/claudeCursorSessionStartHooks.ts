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

/**
 * Cursor `sessionStart` commands for the Claude host. Project
 * `.cursor`/`.nexuside` hooks.json plus `~/.cursor/hooks.json`.
 *
 * @see https://cursor.com/docs/hooks
 */
export interface ICursorCompatHookCommand {
	readonly command: string;
	readonly cwd: string;
	readonly matcher?: string;
	readonly failClosed?: boolean;
	readonly env?: Readonly<Record<string, string>>;
}

export interface IClaudeCursorSessionStartInput {
	readonly session_id: string;
	readonly is_background_agent: boolean;
	readonly composer_mode: 'ask' | 'plan' | 'agent';
	readonly conversation_id: string;
	readonly hook_event_name: 'sessionStart';
	readonly cursor_version?: string;
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	readonly model?: string;
	readonly model_id?: string;
	readonly model_params?: readonly { readonly id: string; readonly value: string }[];
	readonly transcript_path?: string;
}

const CLAUDE_PROJECT_DIR_NAME_LIMIT = 200;

function claudeProjectDirHash(path: string): string {
	let hash = 0;
	for (let index = 0; index < path.length; index++) {
		hash = (hash << 5) - hash + path.charCodeAt(index) | 0;
	}
	return Math.abs(hash).toString(36);
}

/** Claude Code project directory name for a working directory path. */
export function claudeTranscriptProjectDirName(workingDirectory: string): string {
	const sanitized = workingDirectory.replace(/[^a-zA-Z0-9]/g, '-');
	if (sanitized.length <= CLAUDE_PROJECT_DIR_NAME_LIMIT) {
		return sanitized;
	}
	return `${sanitized.slice(0, CLAUDE_PROJECT_DIR_NAME_LIMIT)}-${claudeProjectDirHash(workingDirectory)}`;
}

/**
 * Claude Code transcript path for a session.
 * Proxy launches do not receive `CLAUDE_CONFIG_DIR`, so they use `<home>/.claude`.
 */
export function claudeSessionTranscriptPath(input: {
	readonly sessionId: string;
	readonly workingDirectory: string;
	readonly home: string;
	readonly configDir?: string;
	readonly projectDirName?: string;
}): string {
	const configRoot = input.configDir?.trim() || join(input.home, '.claude');
	const projectDir = input.configDir?.trim() && input.projectDirName?.trim()
		? input.projectDirName.trim()
		: claudeTranscriptProjectDirName(input.workingDirectory);
	return join(configRoot, 'projects', projectDir, `${input.sessionId}.jsonl`);
}

function cursorModelParamValue(value: unknown): string | undefined {
	if (typeof value === 'string' && value.trim()) {
		return value;
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		return String(value);
	}
	if (typeof value === 'boolean') {
		return value ? 'true' : 'false';
	}
	return undefined;
}

/**
 * Maps the Claude model picker config onto Cursor {@code model_params}.
 * Thinking/effort come from {@code thinkingLevel} or {@code reasoningEffort};
 * context comes from {@code contextSize} or {@code contextTier}.
 */
export function toClaudeCursorModelParams(model?: { readonly config?: Record<string, unknown> }): readonly { readonly id: string; readonly value: string }[] | undefined {
	const config = model?.config;
	if (!config) {
		return undefined;
	}
	const params: { id: string; value: string }[] = [];
	const effort = cursorModelParamValue(config.thinkingLevel) ?? cursorModelParamValue(config.reasoningEffort);
	if (effort) {
		params.push({ id: 'thinking', value: effort === 'none' || effort === 'off' ? 'false' : 'true' });
		params.push({ id: 'effort', value: effort });
	}
	const context = cursorModelParamValue(config.contextSize) ?? cursorModelParamValue(config.contextTier);
	if (context) {
		params.push({ id: 'context', value: context });
	}
	return params.length ? params : undefined;
}

export interface IClaudeCursorSessionStartResult {
	readonly additionalContext?: string;
	readonly env?: Readonly<Record<string, string>>;
}

export async function collectClaudeCursorSessionStartCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorCompatHookCommand[]> {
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
		for (const command of await readSessionStartCommands(file.path)) {
			commands.push({ command, cwd: file.cwd });
		}
	}
	return commands;
}

async function readSessionStartCommands(filePath: string): Promise<readonly string[]> {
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
	const entries = (hooks as { sessionStart?: unknown }).sessionStart;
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
 * Runs Cursor sessionStart commands. Fail-open on crash/timeout/non-schema
 * output. `additional_context` and string `env` are kept for the session.
 */
export function isClaudeCursorRemoteConnectionKind(kind: string | undefined): boolean {
	return kind === 'ssh' || kind === 'wsl' || kind === 'dev_container' || kind === 'remote_extension_host' || kind === 'dev_tunnel';
}

export async function runClaudeCursorSessionStartHooks(
	commands: readonly (string | ICursorCompatHookCommand)[],
	input: IClaudeCursorSessionStartInput,
	runCommand?: (command: string, stdin: string, cwd?: string) => Promise<string>,
	codeRemote?: boolean,
): Promise<IClaudeCursorSessionStartResult> {
	if (!commands.length) {
		return {};
	}
	const stdin = JSON.stringify(input);
	const runner = runCommand ?? ((command, hookStdin, cwd) => runShellCommand(command, hookStdin, cwd, codeRemote));
	const contexts: string[] = [];
	const env: Record<string, string> = {};
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		try {
			const output = await runner(command, stdin, cwd);
			if (!output.trim()) {
				continue;
			}
			const parsed = JSON.parse(output) as { additional_context?: unknown; additionalContext?: unknown; env?: unknown };
			const context = typeof parsed.additional_context === 'string' ? parsed.additional_context : typeof parsed.additionalContext === 'string' ? parsed.additionalContext : undefined;
			if (context?.trim()) {
				contexts.push(context.trim());
			}
			if (parsed.env && typeof parsed.env === 'object' && !Array.isArray(parsed.env)) {
				for (const [key, value] of Object.entries(parsed.env as Record<string, unknown>)) {
					if (typeof value === 'string') {
						env[key] = value;
					}
				}
			}
		} catch {
			// Fail-open: sessionStart never blocks session creation.
		}
	}
	return {
		...(contexts.length ? { additionalContext: contexts.join('\n\n') } : {}),
		...(Object.keys(env).length ? { env } : {}),
	};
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

function runShellCommand(command: string, stdin: string, cwd?: string, codeRemote?: boolean): Promise<string> {
	return new Promise((resolve, reject) => {
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];
		const userEmailEnv = cursorUserEmailEnvFromStdin(stdin);
		const transcriptEnv = cursorTranscriptPathEnvFromStdin(stdin);
		const env: NodeJS.ProcessEnv = { ...process.env, ...cursorProjectDirEnvFromStdin(stdin), ...cursorVersionEnv(), ...userEmailEnv, ...transcriptEnv };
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
			if (code === 0) {
				resolve(stdout);
			} else {
				reject(new Error(stderr || stdout || `exit ${code}`));
			}
		});
	});
}
