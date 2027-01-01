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
	collectClaudeCursorStopCommands,
	runClaudeCursorStopHooks,
} from '../../../node/claude/claudeCursorStopHooks.js';

suite('claudeCursorStopHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects stop from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { stop: [{ command: '.cursor/hooks/loop-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { stop: [{ command: '.nexuside/hooks/loop-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { stop: [{ command: '~/.cursor/hooks/user-loop.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorStopCommands([first, second], home),
			[
				{ command: '.cursor/hooks/loop-a.sh', cwd: first },
				{ command: '.nexuside/hooks/loop-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-loop.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects stop matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { stop: [{ command: '.cursor/hooks/loop.sh', matcher: 'Stop' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorStopCommands(workspace, home),
			[{ command: '.cursor/hooks/loop.sh', cwd: workspace, matcher: 'Stop' }],
		);
	});

	test('runClaudeCursorStopHooks skips a matcher that is not Stop', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorStopHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'AgentResponse' }],
				{
					status: 'completed',
					loop_count: 0,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'stop',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorStopHooks runs a Stop matcher', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorStopHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Stop' }],
				{
					status: 'completed',
					loop_count: 0,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'stop',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).hook_event_name, 'stop');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorStopHooks sends status and loop_count on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-stop-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorStopHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					status: 'completed',
					loop_count: 0,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'stop',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.status, 'completed');
			assert.strictEqual(stdin.loop_count, 0);
			assert.strictEqual(stdin.hook_event_name, 'stop');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
