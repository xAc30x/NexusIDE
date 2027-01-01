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
	collectClaudeCursorAfterAgentResponseCommands,
	runClaudeCursorAfterAgentResponseHooks,
} from '../../../node/claude/claudeCursorAfterAgentResponseHooks.js';

suite('claudeCursorAfterAgentResponseHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterAgentResponse from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentResponse: [{ command: '.cursor/hooks/log-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentResponse: [{ command: '.nexuside/hooks/log-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentResponse: [{ command: '~/.cursor/hooks/user-log.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorAfterAgentResponseCommands([first, second], home),
			[
				{ command: '.cursor/hooks/log-a.sh', cwd: first },
				{ command: '.nexuside/hooks/log-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-log.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects afterAgentResponse matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentResponse: [{ command: '.cursor/hooks/log.sh', matcher: 'AgentResponse' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorAfterAgentResponseCommands(workspace, home),
			[{ command: '.cursor/hooks/log.sh', cwd: workspace, matcher: 'AgentResponse' }],
		);
	});

	test('runClaudeCursorAfterAgentResponseHooks skips a matcher that is not AgentResponse', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterAgentResponseHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Stop' }],
				{
					text: 'Hello from Claude',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentResponse',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterAgentResponseHooks runs an AgentResponse matcher', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterAgentResponseHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'AgentResponse' }],
				{
					text: 'Hello from Claude',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentResponse',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).text, 'Hello from Claude');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterAgentResponseHooks sends text on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-response-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorAfterAgentResponseHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					text: 'Hello from Claude',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentResponse',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.text, 'Hello from Claude');
			assert.strictEqual(stdin.hook_event_name, 'afterAgentResponse');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
