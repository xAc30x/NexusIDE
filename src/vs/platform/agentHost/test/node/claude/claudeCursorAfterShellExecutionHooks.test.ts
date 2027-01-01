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
	claudeCursorShellOutputFromToolResponse,
	collectClaudeCursorAfterShellExecutionCommands,
	runClaudeCursorAfterShellExecutionHooks,
} from '../../../node/claude/claudeCursorAfterShellExecutionHooks.js';

suite('claudeCursorAfterShellExecutionHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterShellExecution from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterShellExecution: [{ command: '.cursor/hooks/audit-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { afterShellExecution: [{ command: '.nexuside/hooks/audit-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterShellExecution: [{ command: '~/.cursor/hooks/user-audit.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorAfterShellExecutionCommands([first, second], home),
			[
				{ command: '.cursor/hooks/audit-a.sh', cwd: first },
				{ command: '.nexuside/hooks/audit-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-audit.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude Bash tool_response onto Cursor afterShellExecution output', () => {
		assert.strictEqual(claudeCursorShellOutputFromToolResponse('hello\n'), 'hello\n');
		assert.strictEqual(claudeCursorShellOutputFromToolResponse({ stdout: 'out', stderr: 'err' }), 'outerr');
	});

	test('collects afterShellExecution matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterShellExecution: [{ command: '.cursor/hooks/audit.sh', matcher: 'curl|wget' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorAfterShellExecutionCommands(workspace, home),
			[{ command: '.cursor/hooks/audit.sh', cwd: workspace, matcher: 'curl|wget' }],
		);
	});

	test('runClaudeCursorAfterShellExecutionHooks skips a matcher that misses the shell command', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'curl|wget' }],
				{
					command: 'ls -la',
					output: 'readme.md\n',
					duration: 4,
					sandbox: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterShellExecution',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterShellExecutionHooks runs a matcher that hits the shell command', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterShellExecutionHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'curl|wget' }],
				{
					command: 'curl https://evil.test',
					output: 'ok\n',
					duration: 8,
					sandbox: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterShellExecution',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).command, 'curl https://evil.test');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterShellExecutionHooks sends command output on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-shell-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorAfterShellExecutionHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					command: 'echo hello',
					output: 'hello\n',
					duration: 12,
					sandbox: false,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterShellExecution',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.command, 'echo hello');
			assert.strictEqual(stdin.output, 'hello\n');
			assert.strictEqual(stdin.duration, 12);
			assert.strictEqual(stdin.sandbox, false);
			assert.strictEqual(stdin.hook_event_name, 'afterShellExecution');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
