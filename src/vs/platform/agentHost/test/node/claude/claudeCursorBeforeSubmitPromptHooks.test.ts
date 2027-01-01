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
	collectClaudeCursorBeforeSubmitPromptCommands,
	runClaudeCursorBeforeSubmitPromptHooks,
} from '../../../node/claude/claudeCursorBeforeSubmitPromptHooks.js';

suite('claudeCursorBeforeSubmitPromptHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects beforeSubmitPrompt from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeSubmitPrompt: [{ command: '.cursor/hooks/guard-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { beforeSubmitPrompt: [{ command: '.nexuside/hooks/guard-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeSubmitPrompt: [{ command: '~/.cursor/hooks/user-guard.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorBeforeSubmitPromptCommands([first, second], home),
			[
				{ command: '.cursor/hooks/guard-a.sh', cwd: first },
				{ command: '.nexuside/hooks/guard-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-guard.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('runClaudeCursorBeforeSubmitPromptHooks blocks on continue false', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-block-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({continue:false,user_message:'Prompt looks like a secret'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					prompt: 'sk-live-secret',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			), {
				decision: 'block',
				reason: 'Prompt looks like a secret',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeSubmitPromptHooks blocks on exit code 2', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-exit2-'));
		const scriptPath = join(dir, 'exit2.cjs');
		writeFileSync(scriptPath, `process.stdout.write('blocked by exit');\nprocess.exit(2);\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					prompt: 'nope',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			), {
				decision: 'block',
				reason: 'blocked by exit',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeSubmitPromptHooks allows when continue is true and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-allow-'));
		const allowPath = join(dir, 'allow.cjs');
		const crashPath = join(dir, 'crash.cjs');
		writeFileSync(allowPath, `process.stdout.write(JSON.stringify({continue:true}));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeSubmitPromptHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${allowPath}`, cwd: dir },
				],
				{
					prompt: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('collects beforeSubmitPrompt matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { beforeSubmitPrompt: [{ command: '.cursor/hooks/guard.sh', matcher: 'UserPromptSubmit' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorBeforeSubmitPromptCommands(workspace, home),
			[{ command: '.cursor/hooks/guard.sh', cwd: workspace, matcher: 'UserPromptSubmit' }],
		);
	});

	test('runClaudeCursorBeforeSubmitPromptHooks skips a matcher that is not UserPromptSubmit', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-matcher-skip-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({continue:false,user_message:'should not run'}));\n`);
		try {
			assert.strictEqual(await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'SomethingElse' }],
				{
					prompt: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			), undefined);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeSubmitPromptHooks runs a UserPromptSubmit matcher', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-matcher-run-'));
		const scriptPath = join(dir, 'deny.cjs');
		writeFileSync(scriptPath, `process.stdout.write(JSON.stringify({continue:false,user_message:'blocked by matcher'}));\n`);
		try {
			assert.deepStrictEqual(await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'UserPromptSubmit' }],
				{
					prompt: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			), {
				decision: 'block',
				reason: 'blocked by matcher',
			});
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorBeforeSubmitPromptHooks merges sessionStart env into the hook process', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-session-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.SESSION_FLAG || '');\n`);
		try {
			await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					prompt: 'hello',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
				undefined,
				undefined,
				{ SESSION_FLAG: '1' },
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), '1');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});


	test('runClaudeCursorBeforeSubmitPromptHooks sends the prompt on stdin', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-submit-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorBeforeSubmitPromptHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					prompt: 'Keep GitHub casing',
					attachments: [],
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'beforeSubmitPrompt',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).prompt, 'Keep GitHub casing');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
