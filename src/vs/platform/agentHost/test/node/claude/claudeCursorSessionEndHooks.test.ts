/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	collectClaudeCursorSessionEndCommands,
	runClaudeCursorSessionEndHooks,
} from '../../../node/claude/claudeCursorSessionEndHooks.js';

suite('claudeCursorSessionEndHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects sessionEnd from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-end-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-end-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-end-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { sessionEnd: [{ command: '.cursor/hooks/end-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { sessionEnd: [{ command: '.nexuside/hooks/end-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { sessionEnd: [{ command: '~/.cursor/hooks/user-end.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorSessionEndCommands([first, second], home),
			[
				{ command: '.cursor/hooks/end-a.sh', cwd: first },
				{ command: '.nexuside/hooks/end-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-end.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('runClaudeCursorSessionEndHooks sends reason on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-end-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorSessionEndHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionEnd',
					reason: 'user_close',
					is_background_agent: false,
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).reason, 'user_close');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
