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
	allowBeforeTabFileRead,
	collectAfterTabFileEditCommands,
	collectBeforeTabFileReadCommands,
	runAfterTabFileEdit,
} from '../../node/tabCompletion/tabCompletionCursorHooks.js';

suite('tabCompletionCursorHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects beforeTabFileRead from project and user hooks.json', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-hooks-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: '.cursor/hooks/guard-tab.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: '~/.cursor/hooks/user-tab.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectBeforeTabFileReadCommands(root, home),
			[
				{ command: '.cursor/hooks/guard-tab.sh', cwd: root },
				{ command: '~/.cursor/hooks/user-tab.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects Tab hooks from every workspace root', async () => {
		const primary = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-multi-a-'));
		const extra = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-multi-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-multi-home-'));
		await fs.mkdir(join(primary, '.cursor'), { recursive: true });
		await fs.mkdir(join(extra, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(primary, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: 'primary-tab' }] },
		}), 'utf8');
		await fs.writeFile(join(extra, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: 'extra-tab' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: 'user-tab' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectBeforeTabFileReadCommands([primary, extra], home),
			[
				{ command: 'primary-tab', cwd: primary },
				{ command: 'extra-tab', cwd: extra },
				{ command: 'user-tab', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects afterTabFileEdit from project and user hooks.json', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-after-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-after-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterTabFileEdit: [{ command: '.cursor/hooks/format-tab.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterTabFileEdit: [{ command: '~/.cursor/hooks/user-format-tab.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectAfterTabFileEditCommands(root, home),
			[
				{ command: '.cursor/hooks/format-tab.sh', cwd: root },
				{ command: '~/.cursor/hooks/user-format-tab.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('Tab hooks honor Cursor matchers', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-matcher-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: {
				beforeTabFileRead: [
					{ command: 'read-match', matcher: 'TabRead' },
					{ command: 'read-skip', matcher: 'Write' },
					{ command: 'read-all', matcher: '*' },
				],
				afterTabFileEdit: [
					{ command: 'write-match', matcher: 'TabWrite' },
					{ command: 'write-skip', matcher: 'Read' },
				],
			},
		}), 'utf8');

		assert.deepStrictEqual(await collectBeforeTabFileReadCommands(root, home), [
			{ command: 'read-match', cwd: root },
			{ command: 'read-all', cwd: root },
		]);
		assert.deepStrictEqual(await collectAfterTabFileEditCommands(root, home), [
			{ command: 'write-match', cwd: root },
		]);
	});

	test('Tab hooks run project and user commands from Cursor source directories', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-cwd-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-cwd-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		const projectLog = join(root, 'project-cwd.log');
		const userLog = join(home, 'user-cwd.log');
		const projectScript = join(root, 'print-cwd.cjs');
		const userScript = join(home, '.cursor', 'print-cwd.cjs');
		await fs.writeFile(projectScript, `require('fs').writeFileSync(${JSON.stringify(projectLog)}, process.cwd());\n`, 'utf8');
		await fs.writeFile(userScript, `require('fs').writeFileSync(${JSON.stringify(userLog)}, process.cwd());\n`, 'utf8');
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: `node ${projectScript}` }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeTabFileRead: [{ command: `node ${userScript}` }] },
		}), 'utf8');

		const commands = await collectBeforeTabFileReadCommands(root, home);
		assert.deepStrictEqual(commands.map(command => command.cwd), [root, join(home, '.cursor')]);
		assert.strictEqual(await allowBeforeTabFileRead(commands, { file_path: join(root, 'a.ts'), content: 'x' }), true);
		assert.strictEqual(await fs.readFile(projectLog, 'utf8'), root);
		assert.strictEqual(await fs.readFile(userLog, 'utf8'), join(home, '.cursor'));
	});

	test('Tab hooks set CURSOR_PROJECT_DIR from workspace_roots', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-project-dir-'));
		const beforeLog = join(root, 'before-project-dir.log');
		const afterLog = join(root, 'after-project-dir.log');
		const beforeScript = join(root, 'print-before-project-dir.cjs');
		const afterScript = join(root, 'print-after-project-dir.cjs');
		await fs.writeFile(beforeScript, `require('fs').writeFileSync(${JSON.stringify(beforeLog)}, [process.env.CURSOR_PROJECT_DIR || '', process.env.CLAUDE_PROJECT_DIR || ''].join('\\n'));\n`, 'utf8');
		await fs.writeFile(afterScript, `require('fs').writeFileSync(${JSON.stringify(afterLog)}, [process.env.CURSOR_PROJECT_DIR || '', process.env.CLAUDE_PROJECT_DIR || ''].join('\\n'));\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${beforeScript}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
			undefined,
			{ workspace_roots: [root] },
		), true);
		await runAfterTabFileEdit(
			[`node ${afterScript}`],
			{ file_path: join(root, 'a.ts'), edits: [] },
			undefined,
			{ workspace_roots: [root] },
		);
		assert.strictEqual(await fs.readFile(beforeLog, 'utf8'), `${root}\n${root}`);
		assert.strictEqual(await fs.readFile(afterLog, 'utf8'), `${root}\n${root}`);
	});

	test('Tab hooks set CURSOR_VERSION from product version', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-cursor-version-'));
		const beforeLog = join(root, 'before-cursor-version.log');
		const afterLog = join(root, 'after-cursor-version.log');
		const beforeScript = join(root, 'print-before-cursor-version.cjs');
		const afterScript = join(root, 'print-after-cursor-version.cjs');
		await fs.writeFile(beforeScript, `require('fs').writeFileSync(${JSON.stringify(beforeLog)}, process.env.CURSOR_VERSION || '');\n`, 'utf8');
		await fs.writeFile(afterScript, `require('fs').writeFileSync(${JSON.stringify(afterLog)}, process.env.CURSOR_VERSION || '');\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${beforeScript}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
		), true);
		await runAfterTabFileEdit(
			[`node ${afterScript}`],
			{ file_path: join(root, 'a.ts'), edits: [] },
		);
		const beforeVersion = await fs.readFile(beforeLog, 'utf8');
		const afterVersion = await fs.readFile(afterLog, 'utf8');
		assert.ok(beforeVersion.trim().length > 0, 'CURSOR_VERSION should be non-empty');
		assert.match(beforeVersion, /^\d+\.\d+/);
		assert.strictEqual(afterVersion, beforeVersion);
	});

	test('Tab hooks set CURSOR_USER_EMAIL from stdin user_email', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-user-email-'));
		const beforeLog = join(root, 'before-user-email.log');
		const afterLog = join(root, 'after-user-email.log');
		const beforeScript = join(root, 'print-before-user-email.cjs');
		const afterScript = join(root, 'print-after-user-email.cjs');
		await fs.writeFile(beforeScript, `require('fs').writeFileSync(${JSON.stringify(beforeLog)}, process.env.CURSOR_USER_EMAIL || '');\n`, 'utf8');
		await fs.writeFile(afterScript, `require('fs').writeFileSync(${JSON.stringify(afterLog)}, process.env.CURSOR_USER_EMAIL || '');\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${beforeScript}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
			undefined,
			{ user_email: 'dev@example.com' },
		), true);
		await runAfterTabFileEdit(
			[`node ${afterScript}`],
			{ file_path: join(root, 'a.ts'), edits: [] },
			undefined,
			{ user_email: 'dev@example.com' },
		);
		assert.strictEqual(await fs.readFile(beforeLog, 'utf8'), 'dev@example.com');
		assert.strictEqual(await fs.readFile(afterLog, 'utf8'), 'dev@example.com');
	});

	test('Tab hooks omit CURSOR_USER_EMAIL when stdin user_email is null', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-user-email-null-'));
		const logPath = join(root, 'user-email-null.log');
		const scriptPath = join(root, 'print-user-email-null.cjs');
		await fs.writeFile(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'set' : 'unset');\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${scriptPath}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
			undefined,
			{ user_email: null },
		), true);
		assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
	});

	test('Tab hooks set CURSOR_CODE_REMOTE in a remote workspace', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-code-remote-'));
		const beforeLog = join(root, 'before-code-remote.log');
		const afterLog = join(root, 'after-code-remote.log');
		const beforeScript = join(root, 'print-before-code-remote.cjs');
		const afterScript = join(root, 'print-after-code-remote.cjs');
		await fs.writeFile(beforeScript, `require('fs').writeFileSync(${JSON.stringify(beforeLog)}, process.env.CURSOR_CODE_REMOTE || '');\n`, 'utf8');
		await fs.writeFile(afterScript, `require('fs').writeFileSync(${JSON.stringify(afterLog)}, process.env.CURSOR_CODE_REMOTE || '');\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${beforeScript}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
			undefined,
			{ code_remote: true },
		), true);
		await runAfterTabFileEdit(
			[`node ${afterScript}`],
			{ file_path: join(root, 'a.ts'), edits: [] },
			undefined,
			{ code_remote: true },
		);
		assert.strictEqual(await fs.readFile(beforeLog, 'utf8'), 'true');
		assert.strictEqual(await fs.readFile(afterLog, 'utf8'), 'true');
	});

	test('Tab hooks omit CURSOR_CODE_REMOTE for a local workspace', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-code-remote-local-'));
		const logPath = join(root, 'code-remote-local.log');
		const scriptPath = join(root, 'print-code-remote-local.cjs');
		await fs.writeFile(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'set' : 'unset');\n`, 'utf8');

		assert.strictEqual(await allowBeforeTabFileRead(
			[`node ${scriptPath}`],
			{ file_path: join(root, 'a.ts'), content: 'x' },
		), true);
		assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
	});

	test('Tab hooks send Cursor common stdin fields', async () => {
		const seen: Record<string, unknown>[] = [];
		const input = { file_path: '/ws/a.ts', content: 'secret' };
		await allowBeforeTabFileRead(['hook'], input, async (_command, stdin) => {
			seen.push(JSON.parse(stdin) as Record<string, unknown>);
			return JSON.stringify({ permission: 'allow' });
		}, { workspace_roots: ['/ws'], user_email: 'dev@example.com' });
		assert.strictEqual(seen[0]?.hook_event_name, 'beforeTabFileRead');
		assert.ok(typeof seen[0]?.cursor_version === 'string' && seen[0].cursor_version.length > 0);
		assert.deepStrictEqual(seen[0]?.workspace_roots, ['/ws']);
		assert.strictEqual(seen[0]?.user_email, 'dev@example.com');
		assert.strictEqual(seen[0]?.file_path, '/ws/a.ts');
		assert.strictEqual(seen[0]?.conversation_id, undefined);
		assert.strictEqual(seen[0]?.generation_id, undefined);
		assert.strictEqual(seen[0]?.model, undefined);
		assert.strictEqual(seen[0]?.transcript_path, undefined);

		const afterSeen: Record<string, unknown>[] = [];
		await runAfterTabFileEdit(['hook'], {
			file_path: '/ws/a.ts',
			edits: [],
		}, async (_command, stdin) => {
			afterSeen.push(JSON.parse(stdin) as Record<string, unknown>);
			return '';
		}, { workspace_roots: ['/ws'] });
		assert.strictEqual(afterSeen[0]?.hook_event_name, 'afterTabFileEdit');
		assert.strictEqual(afterSeen[0]?.user_email, null);
	});

	test('allowBeforeTabFileRead denies only on permission deny', async () => {
		const input = { file_path: '/ws/a.ts', content: 'secret' };
		assert.strictEqual(await allowBeforeTabFileRead([], input, async () => ''), true);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({ permission: 'allow' })), true);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({ permission: 'deny' })), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => { throw new Error('boom'); }), true);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => ({ code: 2, stdout: '' })), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => ({ code: 1, stdout: '' })), true);
	});

	test('allowBeforeTabFileRead denies malformed JSON and invalid permission values', async () => {
		const input = { file_path: '/ws/a.ts', content: 'secret' };
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => 'not-json'), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => 'null'), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({ permission: 'maybe' })), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({})), true);
	});

	test('runAfterTabFileEdit invokes commands and fail-opens', async () => {
		const seen: string[] = [];
		const input = {
			file_path: '/ws/a.ts',
			edits: [{
				old_string: '',
				new_string: 'x',
				range: { start_line_number: 1, start_column: 1, end_line_number: 1, end_column: 1 },
				old_line: '',
				new_line: 'x',
			}],
		};
		await runAfterTabFileEdit(['ok', 'boom'], input, async (command, stdin) => {
			seen.push(`${command}:${stdin.includes('"file_path":"/ws/a.ts"')}`);
			if (command === 'boom') {
				throw new Error('hook failed');
			}
			return '';
		});
		assert.deepStrictEqual(seen, ['ok:true', 'boom:true']);
	});
});
