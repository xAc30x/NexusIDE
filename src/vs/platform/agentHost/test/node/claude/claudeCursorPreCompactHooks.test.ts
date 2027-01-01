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
	claudeCursorPreCompactTrigger,
	collectClaudeCursorPreCompactCommands,
	runClaudeCursorPreCompactHooks,
} from '../../../node/claude/claudeCursorPreCompactHooks.js';

suite('claudeCursorPreCompactHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects preCompact from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '.cursor/hooks/compact-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '.nexuside/hooks/compact-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '~/.cursor/hooks/user-compact.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorPreCompactCommands([first, second], home),
			[
				{ command: '.cursor/hooks/compact-a.sh', cwd: first },
				{ command: '.nexuside/hooks/compact-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-compact.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude PreCompact trigger onto Cursor auto or manual', () => {
		assert.strictEqual(claudeCursorPreCompactTrigger('manual'), 'manual');
		assert.strictEqual(claudeCursorPreCompactTrigger('auto'), 'auto');
		assert.strictEqual(claudeCursorPreCompactTrigger(undefined), 'auto');
	});

	test('runClaudeCursorPreCompactHooks sends Cursor stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorPreCompactHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					trigger: 'manual',
					context_usage_percent: 0,
					context_tokens: 0,
					context_window_size: 0,
					message_count: 0,
					messages_to_compact: 0,
					is_first_compaction: true,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'preCompact',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.trigger, 'manual');
			assert.strictEqual(stdin.is_first_compaction, true);
			assert.strictEqual(stdin.hook_event_name, 'preCompact');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
