/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { isAbsolute, join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import product from '../../../product/common/product.js';

/** A collected workspaceOpen hook command and the Cursor working directory it runs from. */
export interface ICursorWorkspaceOpenHookCommand {
	readonly command: string;
	readonly cwd?: string;
}

/** Cursor common stdin fields available to workspaceOpen outside an agent session. */
export interface ICursorWorkspaceOpenHookCommonInput {
	readonly workspace_roots?: readonly string[];
	readonly user_email?: string | null;
	/** True when the Agent Host client connection is a remote workspace. */
	readonly code_remote?: boolean;
}

/** Remote Agent Host client connections that mean the workspace is remote. */
export function isCursorWorkspaceOpenRemoteConnectionKind(kind: string | undefined): boolean {
	return kind === 'ssh' || kind === 'wsl' || kind === 'dev_container' || kind === 'remote_extension_host' || kind === 'dev_tunnel';
}

/**
 * Cursor workspaceOpen hooks from every workspace root's `.cursor`/`.nexuside`
 * hooks.json plus `~/.cursor/hooks.json`. Kept out of Copilot SessionHooks —
 * workspaceOpen is an IDE lifecycle path, not an agent turn.
 *
 * @see https://cursor.com/docs/hooks
 */
export async function collectCursorWorkspaceOpenHookCommands(
	workspaceFolder: string | readonly string[] | undefined,
	userHome: string = homedir(),
): Promise<readonly ICursorWorkspaceOpenHookCommand[]> {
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

	const commands: ICursorWorkspaceOpenHookCommand[] = [];
	const seen = new Set<string>();
	for (const file of files) {
		if (seen.has(file.path)) {
			continue;
		}
		seen.add(file.path);
		commands.push(...await readHookCommands(file.path, file.cwd));
	}
	return commands;
}

async function readHookCommands(filePath: string, cwd?: string): Promise<readonly ICursorWorkspaceOpenHookCommand[]> {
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
	const entries = (hooks as Record<string, unknown>).workspaceOpen;
	if (!Array.isArray(entries)) {
		return [];
	}
	const commands: ICursorWorkspaceOpenHookCommand[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			continue;
		}
		const command = (entry as { command?: unknown }).command;
		if (typeof command === 'string' && command.trim()) {
			commands.push(cwd ? { command, cwd } : { command });
		}
	}
	return commands;
}

/**
 * Absolute plugin directories returned by workspaceOpen stdout.
 * Relative paths and non-string entries are ignored.
 */
export function cursorWorkspaceOpenPluginPaths(stdout: string): readonly string[] {
	if (!stdout.trim()) {
		return [];
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return [];
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		return [];
	}
	const pluginPaths = (parsed as { pluginPaths?: unknown }).pluginPaths;
	if (!Array.isArray(pluginPaths)) {
		return [];
	}
	const paths: string[] = [];
	const seen = new Set<string>();
	for (const entry of pluginPaths) {
		if (typeof entry !== 'string') {
			continue;
		}
		const path = entry.trim();
		if (!path || !isAbsolute(path) || seen.has(path)) {
			continue;
		}
		seen.add(path);
		paths.push(path);
	}
	return paths;
}

/**
 * Runs Cursor workspaceOpen commands. Fail-open. Returns the union of absolute
 * {@code pluginPaths} from successful hook stdout.
 */
export async function runCursorWorkspaceOpenHooks(
	commands: readonly ICursorWorkspaceOpenHookCommand[],
	common: ICursorWorkspaceOpenHookCommonInput,
	runCommand: (command: string, stdin: string, cwd?: string) => Promise<string> = runShellCommand,
): Promise<readonly string[]> {
	if (!commands.length) {
		return [];
	}
	const stdin = cursorWorkspaceOpenHookStdin(common);
	const run = runCommand === runShellCommand
		? (command: string, stdinValue: string, cwd?: string) => runShellCommand(command, stdinValue, cwd, common.code_remote)
		: runCommand;
	const pluginPaths: string[] = [];
	const seen = new Set<string>();
	for (const entry of commands) {
		try {
			for (const path of cursorWorkspaceOpenPluginPaths(await run(entry.command, stdin, entry.cwd))) {
				if (!seen.has(path)) {
					seen.add(path);
					pluginPaths.push(path);
				}
			}
		} catch {
			// Fail-open: a crashed workspaceOpen hook does not block later hooks.
		}
	}
	return pluginPaths;
}

/**
 * workspaceOpen runs outside an agent session, so stdin omits conversation,
 * generation, model, and transcript fields.
 */
function cursorWorkspaceOpenHookStdin(common: ICursorWorkspaceOpenHookCommonInput): string {
	const workspaceRoots = (common.workspace_roots ?? []).map(root => root.trim()).filter(Boolean);
	return JSON.stringify({
		hook_event_name: 'workspaceOpen',
		...(typeof product.version === 'string' && product.version.trim() ? { cursor_version: product.version } : {}),
		workspace_roots: workspaceRoots,
		user_email: typeof common.user_email === 'string' && common.user_email.trim() ? common.user_email : null,
	});
}

function cursorWorkspaceOpenHookEnv(stdin: string, codeRemote?: boolean): NodeJS.ProcessEnv {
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

function runShellCommand(command: string, stdin: string, cwd?: string, codeRemote?: boolean): Promise<string> {
	return new Promise((resolve, reject) => {
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];
		const child = spawn(shell, shellArgs, {
			cwd,
			env: cursorWorkspaceOpenHookEnv(stdin, codeRemote),
			stdio: ['pipe', 'pipe', 'pipe'],
			timeout: 30_000,
		});
		let stdout = '';
		child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
		child.stdin.on('error', () => { /* hooks may exit without reading stdin */ });
		child.stdin.write(stdin);
		child.stdin.end();
		child.on('error', reject);
		child.on('close', code => {
			if (code === 0) {
				resolve(stdout);
				return;
			}
			reject(new Error(stdout || `exit ${code}`));
		});
	});
}
