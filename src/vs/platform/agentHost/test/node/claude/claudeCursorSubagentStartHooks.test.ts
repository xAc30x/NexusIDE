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
	claudeCursorSubagentStartFieldsFromToolInput,
	collectClaudeCursorSubagentStartCommands,
	isClaudeCursorSubagentStartTool,
	runClaudeCursorSubagentStartHooks,
} from '../../../node/claude/claudeCursorSubagentStartHooks.js';

suite('claudeCursorSubagentStartHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects subagentStart from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStart: [{ command: '.cursor/hooks/guard-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { subagentStart: [{ command: '.nexuside/hooks/guard-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStart: [{ command: '~/.cursor/hooks/user-guard.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorSubagentStartCommands([first, second], home),
			[
				{ command: '.cursor/hooks/guard-a.sh', cwd: first },
				{ command: '.nexuside/hooks/guard-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-guard.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude Task input onto Cursor subagentStart stdin fields', () => {
		assert.strictEqual(isClaudeCursorSubagentStartTool('Task'), true);
		assert.strictEqual(isClaudeCursorSubagentStartTool('Bash'), false);
		assert.deepStrictEqual(claudeCursorSubagentStartFieldsFromToolInput({
			description: 'Count files',
			subagent_type: 'Explore',
			prompt: 'go',
		}, 'claude-sonnet', 'tool-1'), {
			subagent_id: 'tool-1',
			subagent_type: 'Explore',
			task: 'Count files',
			tool_call_id: 'tool-1',
			subagent_model: 'claude-sonnet',
			is_parallel_worker: false,
		});
	});

	test('collects subagentStart matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStart: [{ command: '.cursor/hooks/guard.sh', matcher: 'Explore' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorSubagentStartCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, matcher: 'Explore' }],
		);
	});

	test('runClaudeCursorSubagentStartHooks skips a matcher that misses subagent_type', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-matcher-skip-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.strictEqual(await runClaudeCursorSubagentStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'generalPurpose' }],
				{
					subagent_id: 'tool-1',
					subagent_type: 'Explore',
					task: 'Count files',
					parent_conversation_id: 'sess-1',
					tool_call_id: 'tool-1',
					subagent_model: 'claude-sonnet',
					is_parallel_worker: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStart',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSubagentStartHooks runs a matcher that hits subagent_type', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-matcher-run-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorSubagentStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Explore' }],
				{
					subagent_id: 'tool-1',
					subagent_type: 'Explore',
					task: 'Count files',
					parent_conversation_id: 'sess-1',
					tool_call_id: 'tool-1',
					subagent_model: 'claude-sonnet',
					is_parallel_worker: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStart',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by matcher',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects subagentStart failClosed from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-fail-closed-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-fail-closed-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { subagentStart: [{ command: '.cursor/hooks/guard.sh', failClosed: true }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorSubagentStartCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, failClosed: true }],
		);
	});

	test('runClaudeCursorSubagentStartHooks denies a crash when failClosed is set', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-fail-closed-crash-'));
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(crashPath, `process.stderr.write('hook crashed');process.exit(1);\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorSubagentStartHooks(
				[{ command: `node ${crashPath}`, cwd: dir, failClosed: true }],
				{
					subagent_id: 'tool-1',
					subagent_type: 'Explore',
					task: 'Count files',
					parent_conversation_id: 'sess-1',
					tool_call_id: 'tool-1',
					subagent_model: 'claude-sonnet',
					is_parallel_worker: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'subagentStart',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'hook crashed',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSubagentStartHooks denies on Cursor permission deny and treats ask as deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-subagent-start-deny-'));
		const denyPath = join(dir, 'deny.cjs');
		const askPath = join(dir, 'ask.cjs');
		writeFileSync(denyPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by policy'}));\n`);
		writeFileSync(askPath, `process.stdout.write(JSON.stringify({permission:'ask',user_message:'confirm subagent'}));\n`);
		const input = {
			subagent_id: 'tool-1',
			subagent_type: 'Explore',
			task: 'Count files',
			parent_conversation_id: 'sess-1',
			tool_call_id: 'tool-1',
			subagent_model: 'claude-sonnet',
			is_parallel_worker: false,
			session_id: 'sess-1',
			conversation_id: 'sess-1',
			hook_event_name: 'subagentStart' as const,
		};
		try {
			assert.deepStrictEqual(await runClaudeCursorSubagentStartHooks(
				[{ command: `node ${denyPath}`, cwd: dir }],
				input,
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by policy',
			});
			assert.deepStrictEqual(await runClaudeCursorSubagentStartHooks(
				[{ command: `node ${askPath}`, cwd: dir }],
				input,
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'confirm subagent',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
