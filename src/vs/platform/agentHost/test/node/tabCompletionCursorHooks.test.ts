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
			['.cursor/hooks/guard-tab.sh', '~/.cursor/hooks/user-tab.sh'],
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
			['.cursor/hooks/format-tab.sh', '~/.cursor/hooks/user-format-tab.sh'],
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

		assert.deepStrictEqual(await collectBeforeTabFileReadCommands(root, home), ['read-match', 'read-all']);
		assert.deepStrictEqual(await collectAfterTabFileEditCommands(root, home), ['write-match']);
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
