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
	claudeCursorMcpCallFromToolName,
	claudeCursorMcpToolInputString,
	collectClaudeCursorBeforeMcpExecutionCommands,
	runClaudeCursorBeforeMcpExecutionHooks,
} from '../../../node/claude/claudeCursorBeforeMcpExecutionHooks.js';

suite('claudeCursorBeforeMcpExecutionHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects beforeMCPExecution from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeMCPExecution: [{ command: '.cursor/hooks/guard-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { beforeMCPExecution: [{ command: '.nexuside/hooks/guard-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeMCPExecution: [{ command: '~/.cursor/hooks/user-guard.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorBeforeMcpExecutionCommands([first, second], home),
			[
				{ command: '.cursor/hooks/guard-a.sh', cwd: first },
				{ command: '.nexuside/hooks/guard-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-guard.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude mcp__server__tool onto Cursor beforeMCPExecution and skips host MCP', () => {
		assert.deepStrictEqual(claudeCursorMcpCallFromToolName('mcp__linear__list_issues'), {
			serverName: 'linear',
			toolName: 'list_issues',
		});
		assert.strictEqual(claudeCursorMcpCallFromToolName('Read'), undefined);
		assert.strictEqual(claudeCursorMcpCallFromToolName('mcp__instant_grep__Grep'), undefined);
		assert.strictEqual(claudeCursorMcpCallFromToolName('mcp__client__viewUnreviewedComments'), undefined);
		assert.strictEqual(claudeCursorMcpCallFromToolName('mcp__host__viewUnreviewedComments'), undefined);
		assert.strictEqual(claudeCursorMcpToolInputString({ id: 1 }), '{"id":1}');
	});

	test('runClaudeCursorBeforeMcpExecutionHooks denies on Cursor permission deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-deny-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by policy'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by policy',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeMcpExecutionHooks treats Cursor ask as deny', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-ask-'));
		const scriptPath = join(dir, 'ask.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'ask',user_message:'confirm mcp'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'confirm mcp',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeMcpExecutionHooks denies malformed JSON', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-bad-'));
		const scriptPath = join(dir, 'bad.cjs');
		writeFileSync(scriptPath, `process.stdout.write('not-json');\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'Hook returned invalid JSON',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeMCPExecution matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeMCPExecution: [{ command: '.cursor/hooks/guard.sh', matcher: 'linear' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeMcpExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, matcher: 'linear' }],
		);
	});

	test('runClaudeCursorBeforeMcpExecutionHooks skips a matcher that misses the MCP server', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-matcher-skip-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'github' }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeMcpExecutionHooks runs a matcher that hits the MCP server', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-matcher-run-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({permission:'deny',user_message:'blocked by matcher'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'linear' }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by matcher',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeMCPExecution failClosed from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-fail-closed-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-fail-closed-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeMCPExecution: [{ command: '.cursor/hooks/guard.sh', failClosed: true }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeMcpExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, failClosed: true }],
		);
	});

	test('runClaudeCursorBeforeMcpExecutionHooks denies a crash when failClosed is set', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-fail-closed-crash-'));
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(crashPath, `process.stderr.write('hook crashed');process.exit(1);\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[{ command: `node ${crashPath}`, cwd: dir, failClosed: true }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'hook crashed',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeMcpExecutionHooks allows permission allow and fails open on crash', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-mcp-allow-'));
		const allowPath = join(dir, 'allow.cjs');
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(allowPath, `process.stdout.write(JSON.stringify({permission:'allow'}));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeMcpExecutionHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${allowPath}`, cwd: dir },
				],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeMCPExecution',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
