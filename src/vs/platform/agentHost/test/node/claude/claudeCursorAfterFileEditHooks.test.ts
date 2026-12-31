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
	claudeCursorAfterFileEditEditsFromToolInput,
	collectClaudeCursorAfterFileEditCommands,
	isClaudeFileEditTool,
	runClaudeCursorAfterFileEditHooks,
} from '../../../node/claude/claudeCursorAfterFileEditHooks.js';

suite('claudeCursorAfterFileEditHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterFileEdit from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterFileEdit: [{ command: '.cursor/hooks/format-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { afterFileEdit: [{ command: '.nexuside/hooks/format-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterFileEdit: [{ command: '~/.cursor/hooks/user-format.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorAfterFileEditCommands([first, second], home),
			[
				{ command: '.cursor/hooks/format-a.sh', cwd: first },
				{ command: '.nexuside/hooks/format-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-format.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('maps Claude Write and Edit onto Cursor afterFileEdit edits', () => {
		assert.strictEqual(isClaudeFileEditTool('Write'), true);
		assert.strictEqual(isClaudeFileEditTool('Read'), false);
		assert.deepStrictEqual(claudeCursorAfterFileEditEditsFromToolInput('Write', { content: 'hello\n' }), [
			{ old_string: '', new_string: 'hello\n' },
		]);
		assert.deepStrictEqual(claudeCursorAfterFileEditEditsFromToolInput('Edit', { old_string: 'a', new_string: 'b' }), [
			{ old_string: 'a', new_string: 'b' },
		]);
		assert.deepStrictEqual(claudeCursorAfterFileEditEditsFromToolInput('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' }] }), [
			{ old_string: 'a', new_string: 'b' },
		]);
		assert.deepStrictEqual(claudeCursorAfterFileEditEditsFromToolInput('NotebookEdit', { new_source: 'print(1)\n' }), [
			{ old_string: '', new_string: 'print(1)\n' },
		]);
	});

	test('collects afterFileEdit matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterFileEdit: [{ command: '.cursor/hooks/format.sh', matcher: 'Write' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorAfterFileEditCommands(workspace, home),
			[{ command: '.cursor/hooks/format.sh', cwd: workspace, matcher: 'Write' }],
		);
	});

	test('runClaudeCursorAfterFileEditHooks skips a matcher that misses Write', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterFileEditHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Read' }],
				{
					file_path: join(dir, 'readme.md'),
					edits: [{ old_string: '', new_string: 'hello\n' }],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterFileEdit',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterFileEditHooks runs a matcher that hits Write', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterFileEditHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Write' }],
				{
					file_path: join(dir, 'readme.md'),
					edits: [{ old_string: '', new_string: 'hello\n' }],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterFileEdit',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).hook_event_name, 'afterFileEdit');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterFileEditHooks sends file_path and edits on stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-after-edit-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorAfterFileEditHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					file_path: join(dir, 'readme.md'),
					edits: [{ old_string: '', new_string: 'hello\n' }],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterFileEdit',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.file_path, join(dir, 'readme.md'));
			assert.deepStrictEqual(stdin.edits, [{ old_string: '', new_string: 'hello\n' }]);
			assert.strictEqual(stdin.hook_event_name, 'afterFileEdit');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
