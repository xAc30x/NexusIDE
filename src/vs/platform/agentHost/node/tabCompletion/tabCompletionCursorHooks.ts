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

type CursorTabHookName = 'beforeTabFileRead' | 'afterTabFileEdit';

/** A collected Tab hook command and the Cursor working directory it runs from. */
export interface ICursorTabHookCommand {
	readonly command: string;
	readonly cwd?: string;
}

type CursorTabHookCommandInput = string | ICursorTabHookCommand;

/**
 * Cursor Tab hooks from project `.cursor`/`.nexuside` hooks.json plus
 * `~/.cursor/hooks.json`. Kept out of Copilot SessionHooks — Tab is an IDE
 * path, not an agent turn.
 *
 * @see https://cursor.com/docs/hooks
 */
export async function collectCursorTabHookCommands(
	hookName: CursorTabHookName,
	workspaceFolder: string | readonly string[] | undefined,
	userHome: string = homedir(),
): Promise<readonly ICursorTabHookCommand[]> {
	const userHooksFile = join(userHome, '.cursor', 'hooks.json');
	const files: { readonly path: string; readonly cwd?: string }[] = [];
	const workspaceFolders = (Array.isArray(workspaceFolder) ? workspaceFolder : workspaceFolder ? [workspaceFolder] : [])
		.map(folder => folder.trim())
		.filter(Boolean);
	for (const folder of workspaceFolders) {
		files.push({ path: join(folder, '.cursor', 'hooks.json'), cwd: folder });
		files.push({ path: join(folder, '.nexuside', 'hooks.json'), cwd: folder });
	}
	files.push({ path: userHooksFile, cwd: join(userHome, '.cursor') });

	const commands: ICursorTabHookCommand[] = [];
	const seen = new Set<string>();
	for (const file of files) {
		if (seen.has(file.path)) {
			continue;
		}
		seen.add(file.path);
		commands.push(...await readHookCommands(file.path, hookName, file.cwd));
	}
	return commands;
}

/** @deprecated Prefer {@link collectCursorTabHookCommands}. */
export async function collectBeforeTabFileReadCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorTabHookCommand[]> {
	return collectCursorTabHookCommands('beforeTabFileRead', workspaceFolder, userHome);
}

export async function collectAfterTabFileEditCommands(workspaceFolder: string | readonly string[] | undefined, userHome: string = homedir()): Promise<readonly ICursorTabHookCommand[]> {
	return collectCursorTabHookCommands('afterTabFileEdit', workspaceFolder, userHome);
}

async function readHookCommands(filePath: string, hookName: CursorTabHookName, cwd?: string): Promise<readonly ICursorTabHookCommand[]> {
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
	const entries = (hooks as Record<string, unknown>)[hookName];
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: ICursorTabHookCommand[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			continue;
		}
		const command = (entry as { command?: unknown }).command;
		if (typeof command === 'string' && command.trim() && tabHookMatcherMatches((entry as { matcher?: unknown }).matcher, hookName)) {
			commands.push(cwd ? { command, cwd } : { command });
		}
	}
	return commands;
}

/** Cursor Tab matcher values: `TabRead` for beforeTabFileRead, `TabWrite` for afterTabFileEdit. */
function tabHookMatcherMatches(matcher: unknown, hookName: CursorTabHookName): boolean {
	if (typeof matcher !== 'string' || !matcher.trim() || matcher.trim() === '*') {
		return true;
	}
	const candidate = hookName === 'beforeTabFileRead' ? 'TabRead' : 'TabWrite';
	try {
		return new RegExp(matcher).test(candidate);
	} catch {
		// Invalid matcher regex fails open, matching SessionHooks.
		return true;
	}
}

export interface IBeforeTabFileReadInput {
	readonly file_path: string;
	readonly content: string;
}

/** Cursor common stdin fields available to Tab hooks outside an agent session. */
export interface ICursorTabHookCommonInput {
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	/** True when the Agent Host client connection is a remote workspace. */
	readonly code_remote?: boolean;
}

/** Remote Agent Host client connections that mean the workspace is remote. */
export function isCursorTabRemoteConnectionKind(kind: string | undefined): boolean {
	return kind === 'ssh' || kind === 'wsl' || kind === 'dev_container' || kind === 'remote_extension_host' || kind === 'dev_tunnel';
}

export interface IAfterTabFileEditInput {
	readonly file_path: string;
	readonly edits: readonly {
		readonly old_string: string;
		readonly new_string: string;
		readonly range: {
			readonly start_line_number: number;
			readonly start_column: number;
			readonly end_line_number: number;
			readonly end_column: number;
		};
		readonly old_line: string;
		readonly new_line: string;
	}[];
}

/**
 * Runs Cursor beforeTabFileRead commands. Crash, timeout, and other non-zero
 * exits fail open. Exit code 2, invalid JSON, and an invalid permission value
 * deny the Tab read.
 */
export async function allowBeforeTabFileRead(
	commands: readonly CursorTabHookCommandInput[],
	input: IBeforeTabFileReadInput,
	runCommand: (command: string, stdin: string, cwd?: string) => Promise<string | { readonly code: number; readonly stdout: string }> = runShellCommandResult,
	common?: ICursorTabHookCommonInput,
): Promise<boolean> {
	if (!commands.length) {
		return true;
	}
	const stdin = cursorTabHookStdin('beforeTabFileRead', input, common);
	const run = runCommand === runShellCommandResult
		? (command: string, stdinValue: string, cwd?: string) => runShellCommandResult(command, stdinValue, cwd, common?.code_remote)
		: runCommand;
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		let result: string | { readonly code: number; readonly stdout: string };
		try {
			result = await run(command, stdin, cwd);
		} catch {
			// Fail-open: hook crashes do not block Tab.
			continue;
		}
		const code = typeof result === 'string' ? 0 : result.code;
		const output = typeof result === 'string' ? result : result.stdout;
		// Cursor exit code 2 is equivalent to permission deny.
		if (code === 2) {
			return false;
		}
		if (code !== 0) {
			continue;
		}
		if (!output.trim()) {
			continue;
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(output);
		} catch {
			return false;
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return false;
		}
		const permission = (parsed as { permission?: unknown }).permission;
		if (permission === undefined) {
			continue;
		}
		if (permission !== 'allow' && permission !== 'deny') {
			return false;
		}
		if (permission === 'deny') {
			return false;
		}
	}
	return true;
}

/**
 * Runs Cursor afterTabFileEdit commands (audit/format). Fail-open; no output schema.
 */
export async function runAfterTabFileEdit(
	commands: readonly CursorTabHookCommandInput[],
	input: IAfterTabFileEditInput,
	runCommand: (command: string, stdin: string, cwd?: string) => Promise<string> = runShellCommand,
	common?: ICursorTabHookCommonInput,
): Promise<void> {
	if (!commands.length) {
		return;
	}
	const stdin = cursorTabHookStdin('afterTabFileEdit', input, common);
	const run = runCommand === runShellCommand
		? (command: string, stdinValue: string, cwd?: string) => runShellCommand(command, stdinValue, cwd, common?.code_remote)
		: runCommand;
	for (const entry of commands) {
		const command = typeof entry === 'string' ? entry : entry.command;
		const cwd = typeof entry === 'string' ? undefined : entry.cwd;
		try {
			await run(command, stdin, cwd);
		} catch {
			// Fail-open: after hooks are non-blocking.
		}
	}
}

/**
 * Tab runs outside an agent session, so stdin omits conversation, generation,
 * model, and transcript fields. It still carries Cursor common fields that do
 * not depend on a session.
 */
function cursorTabHookStdin(hookEventName: CursorTabHookName, input: object, common?: ICursorTabHookCommonInput): string {
	const workspaceRoots = (common?.workspace_roots ?? []).map(root => root.trim()).filter(Boolean);
	return JSON.stringify({
		...input,
		hook_event_name: hookEventName,
		...(typeof product.version === 'string' && product.version.trim() ? { cursor_version: product.version } : {}),
		...(workspaceRoots.length ? { workspace_roots: workspaceRoots } : {}),
		user_email: typeof common?.user_email === 'string' && common.user_email.trim() ? common.user_email : null,
	});
}

/**
 * Cursor injects {@code CURSOR_PROJECT_DIR} and {@code CLAUDE_PROJECT_DIR}
 * from the first workspace root on Tab hook stdin, always injects
 * {@code CURSOR_VERSION} from the product version, and injects
 * {@code CURSOR_USER_EMAIL} when stdin {@code user_email} is available, and
 * {@code CURSOR_CODE_REMOTE} as {@code "true"} in a remote workspace.
 */
function cursorTabHookEnv(stdin: string, codeRemote?: boolean): NodeJS.ProcessEnv {
	const env = { ...process.env };
	if (typeof product.version === 'string' && product.version.trim()) {
		env.CURSOR_VERSION = product.version;
	}
	if (codeRemote) {
		env.CURSOR_CODE_REMOTE = 'true';
	} else {
		delete env.CURSOR_CODE_REMOTE;
	}
	try {
		const parsed = JSON.parse(stdin) as { workspace_roots?: unknown; user_email?: unknown };
		const root = Array.isArray(parsed.workspace_roots) && typeof parsed.workspace_roots[0] === 'string'
			? parsed.workspace_roots[0].trim()
			: '';
		if (root) {
			env.CURSOR_PROJECT_DIR = root;
			env.CLAUDE_PROJECT_DIR = root;
		}
		if (typeof parsed.user_email === 'string' && parsed.user_email.trim()) {
			env.CURSOR_USER_EMAIL = parsed.user_email;
		} else {
			delete env.CURSOR_USER_EMAIL;
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return env;
}

function runShellCommandResult(command: string, stdin: string, cwd?: string, codeRemote?: boolean): Promise<{ readonly code: number; readonly stdout: string }> {
	return new Promise((resolve, reject) => {
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];
		const child = spawn(shell, shellArgs, {
			cwd,
			env: cursorTabHookEnv(stdin, codeRemote),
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
			resolve({ code: code ?? 1, stdout });
		});
	});
}

function runShellCommand(command: string, stdin: string, cwd?: string, codeRemote?: boolean): Promise<string> {
	return runShellCommandResult(command, stdin, cwd, codeRemote).then(result => {
		if (result.code === 0) {
			return result.stdout;
		}
		throw new Error(result.stdout || `exit ${result.code}`);
	});
}
