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
	collectBeforeTabFileReadCommands,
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

	test('allowBeforeTabFileRead denies only on permission deny', async () => {
		const input = { file_path: '/ws/a.ts', content: 'secret' };
		assert.strictEqual(await allowBeforeTabFileRead([], input, async () => ''), true);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({ permission: 'allow' })), true);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => JSON.stringify({ permission: 'deny' })), false);
		assert.strictEqual(await allowBeforeTabFileRead(['hook'], input, async () => { throw new Error('boom'); }), true);
	});
});
