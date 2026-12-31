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
	claudeCursorSubagentStopFieldsFromTool,
	collectClaudeCursorSubagentStopCommands,
	isClaudeCursorSubagentStopTool,
	runClaudeCursorSubagentStopHooks,
} from '../../../node/claude/claudeCursorSubagentStopHooks.js';

suite('claudeCursorSubagentStopHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects subagentStop from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStop: [{ command: '.cursor/hooks/audit-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { subagentStop: [{ command: '.nexuside/hooks/audit-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStop: [{ command: '~/.cursor/hooks/user-audit.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorSubagentStopCommands([first, second], home),
			[
				{ command: '.cursor/hooks/audit-a.sh', cwd: first },
				{ command: '.nexuside/hooks/audit-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-audit.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude Task input and result onto Cursor subagentStop stdin fields', () => {
		assert.strictEqual(isClaudeCursorSubagentStopTool('Task'), true);
		assert.strictEqual(isClaudeCursorSubagentStopTool('Bash'), false);
		assert.deepStrictEqual(claudeCursorSubagentStopFieldsFromTool({
			description: 'Count files',
			subagent_type: 'Explore',
			prompt: 'go',
		}, 'done', 12), {
			subagent_type: 'Explore',
			status: 'completed',
			task: 'go',
			description: 'Count files',
			summary: 'done',
			duration_ms: 12,
			message_count: 0,
			tool_call_count: 0,
			loop_count: 0,
			modified_files: [],
			agent_transcript_path: null,
		});
	});

	test('collects subagentStop matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStop: [{ command: '.cursor/hooks/audit.sh', matcher: 'Explore' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorSubagentStopCommands(workspace, home),
			[{ command: '.cursor/hooks/audit.sh', cwd: workspace, matcher: 'Explore' }],
		);
	});

	test('runClaudeCursorSubagentStopHooks skips a matcher that misses subagent_type', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorSubagentStopHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'generalPurpose' }],
				{
					subagent_type: 'Explore',
					status: 'completed',
					task: 'go',
					description: 'Count files',
					summary: 'done',
					duration_ms: 12,
					message_count: 0,
					tool_call_count: 0,
					loop_count: 0,
					modified_files: [],
					agent_transcript_path: null,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStop',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSubagentStopHooks runs a matcher that hits subagent_type', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorSubagentStopHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Explore' }],
				{
					subagent_type: 'Explore',
					status: 'completed',
					task: 'go',
					description: 'Count files',
					summary: 'done',
					duration_ms: 12,
					message_count: 0,
					tool_call_count: 0,
					loop_count: 0,
					modified_files: [],
					agent_transcript_path: null,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStop',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).subagent_type, 'Explore');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSubagentStopHooks sends Cursor stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-stop-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorSubagentStopHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					subagent_type: 'Explore',
					status: 'completed',
					task: 'go',
					description: 'Count files',
					summary: 'done',
					duration_ms: 12,
					message_count: 0,
					tool_call_count: 0,
					loop_count: 0,
					modified_files: [],
					agent_transcript_path: null,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStop',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.subagent_type, 'Explore');
			assert.strictEqual(stdin.status, 'completed');
			assert.strictEqual(stdin.summary, 'done');
			assert.strictEqual(stdin.hook_event_name, 'subagentStop');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
