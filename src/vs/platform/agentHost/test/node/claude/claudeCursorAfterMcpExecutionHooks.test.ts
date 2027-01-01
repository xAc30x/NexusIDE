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
	claudeCursorMcpResultJson,
	collectClaudeCursorAfterMcpExecutionCommands,
	runClaudeCursorAfterMcpExecutionHooks,
} from '../../../node/claude/claudeCursorAfterMcpExecutionHooks.js';

suite('claudeCursorAfterMcpExecutionHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterMCPExecution from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterMCPExecution: [{ command: '.cursor/hooks/audit-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { afterMCPExecution: [{ command: '.nexuside/hooks/audit-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterMCPExecution: [{ command: '~/.cursor/hooks/user-audit.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorAfterMcpExecutionCommands([first, second], home),
			[
				{ command: '.cursor/hooks/audit-a.sh', cwd: first },
				{ command: '.nexuside/hooks/audit-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-audit.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude MCP tool_response onto Cursor afterMCPExecution result_json', () => {
		assert.strictEqual(claudeCursorMcpResultJson('{"ok":true}'), '{"ok":true}');
		assert.strictEqual(claudeCursorMcpResultJson({ ok: true }), '{"ok":true}');
	});

	test('collects afterMCPExecution matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterMCPExecution: [{ command: '.cursor/hooks/audit.sh', matcher: 'linear' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorAfterMcpExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/audit.sh', cwd: workspace, matcher: 'linear' }],
		);
	});

	test('runClaudeCursorAfterMcpExecutionHooks skips a matcher that misses the MCP server', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'github' }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					result_json: '{"ok":true}',
					duration: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterMCPExecution',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterMcpExecutionHooks runs a matcher that hits the MCP server', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterMcpExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'linear' }],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					result_json: '{"ok":true}',
					duration: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterMCPExecution',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).mcp_server_name, 'linear');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterMcpExecutionHooks sends MCP result on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-mcp-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorAfterMcpExecutionHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					tool_name: 'list_issues',
					tool_input: '{"id":1}',
					mcp_server_name: 'linear',
					result_json: '{"ok":true}',
					duration: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterMCPExecution',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.tool_name, 'list_issues');
			assert.strictEqual(stdin.tool_input, '{"id":1}');
			assert.strictEqual(stdin.mcp_server_name, 'linear');
			assert.strictEqual(stdin.result_json, '{"ok":true}');
			assert.strictEqual(stdin.duration, 12);
			assert.strictEqual(stdin.hook_event_name, 'afterMCPExecution');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
