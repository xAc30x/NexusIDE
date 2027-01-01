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
	claudeSessionTranscriptPath,
	claudeTranscriptProjectDirName,
	collectClaudeCursorSessionStartCommands,
	runClaudeCursorSessionStartHooks,
	toClaudeCursorModelParams,
} from '../../../node/claude/claudeCursorSessionStartHooks.js';

suite('claudeCursorSessionStartHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects sessionStart from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { sessionStart: [{ command: '.cursor/hooks/start-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { sessionStart: [{ command: '.nexuside/hooks/start-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { sessionStart: [{ command: '~/.cursor/hooks/user-start.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectClaudeCursorSessionStartCommands([first, second], home),
			[
				{ command: '.cursor/hooks/start-a.sh', cwd: first },
				{ command: '.nexuside/hooks/start-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-start.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('runClaudeCursorSessionStartHooks keeps additional_context and env and fails open', async () => {
		const result = await runClaudeCursorSessionStartHooks(
			['keep', 'boom', 'also'],
			{
				session_id: 'sess-1',
				is_background_agent: false,
				composer_mode: 'agent',
				conversation_id: 'sess-1',
				hook_event_name: 'sessionStart',
			},
			async command => {
				if (command === 'boom') {
					throw new Error('boom');
				}
				if (command === 'keep') {
					return JSON.stringify({ additional_context: 'From start.', env: { SESSION_FLAG: '1', SKIP: 2 } });
				}
				return JSON.stringify({ additionalContext: 'Second.' });
			},
		);
		assert.deepStrictEqual(result, {
			additionalContext: 'From start.\n\nSecond.',
			env: { SESSION_FLAG: '1' },
		});
	});

	test('runClaudeCursorSessionStartHooks forwards stdin user_email', async () => {
		let stdin = '';
		await runClaudeCursorSessionStartHooks(
			['capture'],
			{
				session_id: 'sess-1',
				is_background_agent: false,
				composer_mode: 'agent',
				conversation_id: 'sess-1',
				hook_event_name: 'sessionStart',
				user_email: 'dev@example.com',
			},
			async (_command, hookStdin) => {
				stdin = hookStdin;
				return '';
			},
		);
		assert.strictEqual(JSON.parse(stdin).user_email, 'dev@example.com');
	});

	test('runClaudeCursorSessionStartHooks forwards stdin model', async () => {
		let stdin = '';
		await runClaudeCursorSessionStartHooks(
			['capture'],
			{
				session_id: 'sess-1',
				is_background_agent: false,
				composer_mode: 'agent',
				conversation_id: 'sess-1',
				hook_event_name: 'sessionStart',
				model: 'claude-opus-4.6',
			},
			async (_command, hookStdin) => {
				stdin = hookStdin;
				return '';
			},
		);
		assert.strictEqual(JSON.parse(stdin).model, 'claude-opus-4.6');
	});

	test('runClaudeCursorSessionStartHooks forwards stdin model_id', async () => {
		let stdin = '';
		await runClaudeCursorSessionStartHooks(
			['capture'],
			{
				session_id: 'sess-1',
				is_background_agent: false,
				composer_mode: 'agent',
				conversation_id: 'sess-1',
				hook_event_name: 'sessionStart',
				model_id: 'claude-opus-4.6',
			},
			async (_command, hookStdin) => {
				stdin = hookStdin;
				return '';
			},
		);
		assert.strictEqual(JSON.parse(stdin).model_id, 'claude-opus-4.6');
	});

	test('claudeSessionTranscriptPath uses the Claude project directory name', () => {
		assert.strictEqual(claudeTranscriptProjectDirName('/home/you/my repo'), '-home-you-my-repo');
		assert.strictEqual(
			claudeSessionTranscriptPath({
				sessionId: 'sess-1',
				workingDirectory: '/home/you/my-repo',
				home: '/home/you',
			}),
			join('/home/you', '.claude', 'projects', '-home-you-my-repo', 'sess-1.jsonl'),
		);
	});

	test('toClaudeCursorModelParams maps thinkingLevel onto Cursor model_params', () => {
		assert.deepStrictEqual(toClaudeCursorModelParams({ config: { thinkingLevel: 'high' } }), [
			{ id: 'thinking', value: 'true' },
			{ id: 'effort', value: 'high' },
		]);
	});

	test('runClaudeCursorSessionStartHooks sets CURSOR_USER_EMAIL from stdin user_email', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-user-email-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_USER_EMAIL || '');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
					user_email: 'dev@example.com',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'dev@example.com');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSessionStartHooks sets CURSOR_TRANSCRIPT_PATH from stdin transcript_path', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-transcript-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_TRANSCRIPT_PATH || '');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
					transcript_path: '/home/you/.claude/projects/-repo/sess-1.jsonl',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), '/home/you/.claude/projects/-repo/sess-1.jsonl');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSessionStartHooks omits CURSOR_TRANSCRIPT_PATH when stdin transcript_path is absent', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-transcript-env-absent-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_TRANSCRIPT_PATH') ? 'set' : 'unset');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSessionStartHooks sets CURSOR_CODE_REMOTE in a remote workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-code-remote-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_CODE_REMOTE || '');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
				},
				undefined,
				true,
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'true');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSessionStartHooks omits CURSOR_CODE_REMOTE for a local workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-code-remote-local-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'set' : 'unset');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorSessionStartHooks omits CURSOR_USER_EMAIL when stdin user_email is null', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-start-user-email-env-null-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'set' : 'unset');\n`);
		try {
			await runClaudeCursorSessionStartHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{
					session_id: 'sess-1',
					is_background_agent: false,
					composer_mode: 'agent',
					conversation_id: 'sess-1',
					hook_event_name: 'sessionStart',
					user_email: null,
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
