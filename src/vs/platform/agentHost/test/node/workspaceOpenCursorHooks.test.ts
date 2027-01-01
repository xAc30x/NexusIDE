/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import {
	collectCursorWorkspaceOpenHookCommands,
	cursorWorkspaceOpenPluginPaths,
	runCursorWorkspaceOpenHooks,
} from '../../node/workspaceOpen/workspaceOpenCursorHooks.js';

suite('workspaceOpenCursorHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects workspaceOpen from every workspace root then user hooks', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-open-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-open-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-open-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { workspaceOpen: [{ command: '.cursor/hooks/open-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { workspaceOpen: [{ command: '.nexuside/hooks/open-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { workspaceOpen: [{ command: '~/.cursor/hooks/open-user.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectCursorWorkspaceOpenHookCommands([first, second], home),
			[
				{ command: '.cursor/hooks/open-a.sh', cwd: first },
				{ command: '.nexuside/hooks/open-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/open-user.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('workspaceOpen stdin carries only app-lifecycle fields', async () => {
		let seen: Record<string, unknown> | undefined;
		await runCursorWorkspaceOpenHooks(
			[{ command: 'open-hook' }],
			{ workspace_roots: ['/ws/primary', '/ws/extra'], user_email: 'dev@example.com' },
			async (_command, stdin) => {
				seen = JSON.parse(stdin) as Record<string, unknown>;
				return '';
			},
		);
		assert.ok(seen);
		assert.deepStrictEqual(Object.keys(seen).sort(), ['cursor_version', 'hook_event_name', 'user_email', 'workspace_roots']);
		assert.strictEqual(seen.hook_event_name, 'workspaceOpen');
		assert.ok(typeof seen.cursor_version === 'string' && seen.cursor_version.length > 0);
		assert.deepStrictEqual(seen.workspace_roots, ['/ws/primary', '/ws/extra']);
		assert.strictEqual(seen.user_email, 'dev@example.com');
	});

	test('workspaceOpen spawn sets Cursor env from stdin', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-open-env-'));
		const scriptPath = join(root, 'env.cjs');
		const logPath = join(root, 'env.log');
		await fs.writeFile(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, [
			process.env.CURSOR_PROJECT_DIR || '',
			process.env.CLAUDE_PROJECT_DIR || '',
			process.env.CURSOR_VERSION || '',
			process.env.CURSOR_USER_EMAIL || '',
			process.env.CURSOR_CODE_REMOTE || '',
		].join('\\n'));\n`);

		await runCursorWorkspaceOpenHooks(
			[{ command: `node ${scriptPath}`, cwd: root }],
			{ workspace_roots: [root], user_email: 'dev@example.com', code_remote: true },
		);
		const lines = (await fs.readFile(logPath, 'utf8')).split('\n');
		assert.strictEqual(lines[0], root);
		assert.strictEqual(lines[1], root);
		assert.match(lines[2], /^\d+\.\d+/);
		assert.strictEqual(lines[3], 'dev@example.com');
		assert.strictEqual(lines[4], 'true');
	});

	test('workspaceOpen collects absolute pluginPaths from hook stdout', async () => {
		assert.deepStrictEqual(
			cursorWorkspaceOpenPluginPaths(JSON.stringify({ pluginPaths: ['/plugins/one', 'relative', '/plugins/one', '/plugins/two'] })),
			['/plugins/one', '/plugins/two'],
		);
		assert.deepStrictEqual(cursorWorkspaceOpenPluginPaths('not-json'), []);

		const paths = await runCursorWorkspaceOpenHooks(
			[{ command: 'open-a' }, { command: 'open-b' }],
			{ workspace_roots: ['/ws'] },
			async command => command === 'open-a'
				? JSON.stringify({ pluginPaths: ['/plugins/one'] })
				: JSON.stringify({ pluginPaths: ['/plugins/two'] }),
		);
		assert.deepStrictEqual(paths, ['/plugins/one', '/plugins/two']);
	});

	test('workspaceOpen omits CURSOR_USER_EMAIL and CURSOR_CODE_REMOTE when unavailable', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-open-local-'));
		const scriptPath = join(root, 'local.cjs');
		const logPath = join(root, 'local.log');
		await fs.writeFile(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, [
			Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'email' : 'no-email',
			Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'remote' : 'local',
		].join('\\n'));\n`);

		await runCursorWorkspaceOpenHooks(
			[{ command: `node ${scriptPath}`, cwd: root }],
			{ workspace_roots: [root], user_email: null, code_remote: false },
		);
		assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'no-email\nlocal');
	});
});
