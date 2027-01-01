/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { CustomizationType, type HookCustomization } from '../../../common/state/protocol/state.js';
import {
	collectClaudeCursorBeforeShellExecutionCommands,
	collectClaudeCursorBeforeShellExecutionPluginCommands,
	isClaudeCursorShellExecutionTool,
	runClaudeCursorBeforeShellExecutionHooks,
} from '../../../node/claude/claudeCursorBeforeShellExecutionHooks.js';

suite('claudeCursorBeforeShellExecutionHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects beforeShellExecution from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeShellExecution: [{ command: '.cursor/hooks/guard-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { beforeShellExecution: [{ command: '.nexuside/hooks/guard-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeShellExecution: [{ command: '~/.cursor/hooks/user-guard.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorBeforeShellExecutionCommands([first, second], home),
			[
				{ command: '.cursor/hooks/guard-a.sh', cwd: first },
				{ command: '.nexuside/hooks/guard-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-guard.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects beforeShellExecution from plugin hooks after project and user hooks', () => {
		const pluginDir = URI.file('/plugins/example');
		assert.deepStrictEqual(
			collectClaudeCursorBeforeShellExecutionPluginCommands([{
				pluginDir,
				hooks: [{
					type: 'BeforeShellExecution',
					originalId: 'beforeShellExecution',
					uri: URI.joinPath(pluginDir, 'hooks.json'),
					customization: { type: CustomizationType.Hook, id: 'hook:beforeShellExecution', uri: pluginDir.toString(), name: 'hooks.json' } satisfies HookCustomization,
					commands: [
						{ command: 'guard.sh', matcher: 'curl|wget', failClosed: true, cwd: pluginDir, env: { PLUGIN_ROOT: pluginDir.fsPath } },
					],
				}],
			}]),
			[{
				command: 'guard.sh',
				cwd: pluginDir.fsPath,
				matcher: 'curl|wget',
				failClosed: true,
				env: { PLUGIN_ROOT: pluginDir.fsPath, CURSOR_PLUGIN_ROOT: pluginDir.fsPath },
			}],
		);
	});

	test('maps Claude Bash onto Cursor shell execution tools', () => {
		assert.strictEqual(isClaudeCursorShellExecutionTool('Bash'), true);
		assert.strictEqual(isClaudeCursorShellExecutionTool('Read'), false);
	});

	test('runClaudeCursorBeforeShellExecutionHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');process.stdout.write('{}');\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{
					command: 'ls',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), undefined);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeShellExecutionHooks denies on Cursor permission deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-deny-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by policy'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					command: 'rm -rf /',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by policy',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeShellExecutionHooks treats Cursor ask as deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-ask-'));
		const scriptPath = join(dir, 'ask.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'ask',user_message:'confirm shell'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					command: 'curl https://example.test',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'confirm shell',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeShellExecutionHooks denies malformed JSON', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-malformed-'));
		const scriptPath = join(dir, 'bad.cjs');
		writeFileSync(scriptPath, `process.stdout.write('not-json');\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					command: 'ls',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'Hook returned invalid JSON',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeShellExecution matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeShellExecution: [{ command: '.cursor/hooks/guard.sh', matcher: 'curl|wget' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeShellExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, matcher: 'curl|wget' }],
		);
	});

	test('runClaudeCursorBeforeShellExecutionHooks skips a matcher that misses the shell command', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-matcher-skip-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'network blocked'}));\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'curl|wget' }],
				{
					command: 'ls -la',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeShellExecutionHooks runs a matcher that hits the shell command', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-matcher-run-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'network blocked'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'curl|wget' }],
				{
					command: 'curl https://evil.test',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'network blocked',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeShellExecution failClosed from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-fail-closed-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-fail-closed-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeShellExecution: [{ command: '.cursor/hooks/guard.sh', failClosed: true }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeShellExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, failClosed: true }],
		);
	});

	test('runClaudeCursorBeforeShellExecutionHooks denies a crash when failClosed is set', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-fail-closed-crash-'));
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(crashPath, `process.stderr.write('hook crashed');process.exit(1);\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[{ command: `node ${crashPath}`, cwd: dir, failClosed: true }],
				{
					command: 'ls',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'hook crashed',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeShellExecutionHooks allows permission allow and fails open on crash', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-shell-allow-'));
		const allowPath = join(dir, 'allow.cjs');
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(allowPath, `process.stdout.write(JSON.stringify({permission:'allow'}));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeShellExecutionHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${allowPath}`, cwd: dir },
				],
				{
					command: 'ls',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeShellExecution',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
