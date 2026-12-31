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
	claudeCursorReadFileContent,
	collectClaudeCursorBeforeReadFileCommands,
	collectClaudeCursorBeforeReadFilePluginCommands,
	isClaudeCursorReadFileTool,
	runClaudeCursorBeforeReadFileHooks,
} from '../../../node/claude/claudeCursorBeforeReadFileHooks.js';

suite('claudeCursorBeforeReadFileHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects beforeReadFile from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeReadFile: [{ command: '.cursor/hooks/guard-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { beforeReadFile: [{ command: '.nexuside/hooks/guard-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeReadFile: [{ command: '~/.cursor/hooks/user-guard.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorBeforeReadFileCommands([first, second], home),
			[
				{ command: '.cursor/hooks/guard-a.sh', cwd: first },
				{ command: '.nexuside/hooks/guard-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-guard.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects beforeReadFile from plugin hooks after project and user hooks', () => {
		const pluginDir = URI.file('/plugins/example');
		assert.deepStrictEqual(
			collectClaudeCursorBeforeReadFilePluginCommands([{
				pluginDir,
				hooks: [{
					type: 'BeforeReadFile',
					originalId: 'beforeReadFile',
					uri: URI.joinPath(pluginDir, 'hooks.json'),
					customization: { type: CustomizationType.Hook, id: 'hook:beforeReadFile', uri: pluginDir.toString(), name: 'hooks.json' } satisfies HookCustomization,
					commands: [
						{ command: 'guard.sh', matcher: 'Read', failClosed: true, cwd: pluginDir, env: { PLUGIN_ROOT: pluginDir.fsPath } },
					],
				}],
			}]),
			[{
				command: 'guard.sh',
				cwd: pluginDir.fsPath,
				matcher: 'Read',
				failClosed: true,
				env: { PLUGIN_ROOT: pluginDir.fsPath, CURSOR_PLUGIN_ROOT: pluginDir.fsPath },
			}],
		);
	});

	test('maps Claude Read onto Cursor beforeReadFile tools', () => {
		assert.strictEqual(isClaudeCursorReadFileTool('Read'), true);
		assert.strictEqual(isClaudeCursorReadFileTool('Bash'), false);
	});

	test('runClaudeCursorBeforeReadFileHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');process.stdout.write('{}');\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{
					file_path: '/tmp/secret.env',
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), undefined);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeReadFileHooks denies on Cursor permission deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-deny-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by policy'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					file_path: join(dir, 'secret.env'),
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by policy',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeReadFileHooks preserves Cursor ask', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-ask-'));
		const scriptPath = join(dir, 'ask.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'ask',user_message:'confirm read'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					file_path: join(dir, 'secret.env'),
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), {
				permissionDecision: 'ask',
				permissionDecisionReason: 'confirm read',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeReadFileHooks denies malformed JSON', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-bad-'));
		const scriptPath = join(dir, 'bad.cjs');
		writeFileSync(scriptPath, `process.stdout.write('not-json');\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					file_path: join(dir, 'secret.env'),
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'Hook returned invalid JSON',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeReadFile matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeReadFile: [{ command: '.cursor/hooks/guard.sh', matcher: 'Read' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeReadFileCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, matcher: 'Read' }],
		);
	});

	test('runClaudeCursorBeforeReadFileHooks skips a matcher that is not Read', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-matcher-skip-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Write' }],
				{
					file_path: join(dir, 'secret.env'),
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeReadFileHooks runs a Read matcher', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-matcher-run-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Read' }],
				{
					file_path: join(dir, 'secret.env'),
					content: 'TOKEN=1',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by matcher',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeReadFile failClosed from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-fail-closed-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-fail-closed-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeReadFile: [{ command: '.cursor/hooks/guard.sh', failClosed: true }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeReadFileCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, failClosed: true }],
		);
	});

	test('runClaudeCursorBeforeReadFileHooks denies a crash when failClosed is set', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-fail-closed-crash-'));
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(crashPath, `process.stderr.write('hook crashed');process.exit(1);\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeReadFileHooks(
				[{ command: `node ${crashPath}`, cwd: dir, failClosed: true }],
				{
					file_path: join(dir, 'readme.md'),
					content: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'hook crashed',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeReadFileHooks allows permission allow and fails open on crash', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-allow-'));
		const allowPath = join(dir, 'allow.cjs');
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(allowPath, `process.stdout.write(JSON.stringify({permission:'allow'}));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeReadFileHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${allowPath}`, cwd: dir },
				],
				{
					file_path: join(dir, 'readme.md'),
					content: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeReadFile',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('claudeCursorReadFileContent reads the file and returns empty on miss', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-read-content-'));
		const filePath = join(dir, 'readme.md');
		await fs.writeFile(filePath, 'hello\n', 'utf8');
		try {
			assert.strictEqual(await claudeCursorReadFileContent(filePath), 'hello\n');
			assert.strictEqual(await claudeCursorReadFileContent(join(dir, 'missing.md')), '');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
