/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	collectAfterAgentThoughtCommands,
	collectAfterAgentThoughtPluginCommands,
	runAfterAgentThoughtHooks,
} from '../../../node/copilot/copilotAfterAgentThoughtCursorHooks.js';
import { URI } from '../../../../../base/common/uri.js';
import { CustomizationType, type HookCustomization } from '../../../common/state/protocol/state.js';

suite('copilotAfterAgentThoughtCursorHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterAgentThought from project and user hooks.json', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-hooks-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '.cursor/hooks/log-thought.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '~/.cursor/hooks/user-thought.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectAfterAgentThoughtCommands(root, home),
			[
				{ command: '.cursor/hooks/log-thought.sh', cwd: root },
				{ command: '~/.cursor/hooks/user-thought.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects afterAgentThought from every workspace root', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '.cursor/hooks/thought-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '.nexuside/hooks/thought-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '~/.cursor/hooks/user-thought.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectAfterAgentThoughtCommands([first, second], home),
			[
				{ command: '.cursor/hooks/thought-a.sh', cwd: first },
				{ command: '.nexuside/hooks/thought-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-thought.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects afterAgentThought from plugin hooks after project and user hooks', () => {
		const pluginDir = URI.file('/plugins/example');
		assert.deepStrictEqual(
			collectAfterAgentThoughtPluginCommands([{
				pluginDir,
				hooks: [{
					type: 'AfterAgentThought',
					originalId: 'afterAgentThought',
					uri: URI.joinPath(pluginDir, 'hooks.json'),
					customization: { type: CustomizationType.Hook, id: 'hook:afterAgentThought', uri: pluginDir.toString(), name: 'hooks.json' } satisfies HookCustomization,
					commands: [
						{ command: 'keep-thought.sh', matcher: 'AgentThought', cwd: pluginDir, env: { PLUGIN_ROOT: pluginDir.fsPath } },
						{ command: 'skip-other.sh', matcher: 'SomethingElse', cwd: pluginDir },
					],
				}],
			}]),
			[{
				command: 'keep-thought.sh',
				cwd: pluginDir.fsPath,
				env: { PLUGIN_ROOT: pluginDir.fsPath, CURSOR_PLUGIN_ROOT: pluginDir.fsPath },
			}],
		);
	});

	test('collects only afterAgentThought hooks whose matcher matches AgentThought', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-matcher-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: {
				afterAgentThought: [
					{ command: 'keep-agent-thought.sh', matcher: 'AgentThought' },
					{ command: 'skip-other.sh', matcher: 'SomethingElse' },
					{ command: 'keep-unmatched-empty.sh' },
				],
			},
		}), 'utf8');

		assert.deepStrictEqual(
			(await collectAfterAgentThoughtCommands(root, home)).map(entry => entry.command),
			['keep-agent-thought.sh', 'keep-unmatched-empty.sh'],
		);
	});

	test('runAfterAgentThoughtHooks fails open and passes Cursor stdin', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['a', 'b'],
			{ text: 'think', duration_ms: 42 },
			async (cmd, stdin) => {
				seen.push(`${cmd}:${stdin}`);
				if (cmd === 'b') {
					throw new Error('boom');
				}
				return '';
			},
		);
		assert.deepStrictEqual(seen, [
			'a:{"text":"think","duration_ms":42}',
			'b:{"text":"think","duration_ms":42}',
		]);
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin fields', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				cursor_version: '1.2.3',
				workspace_roots: ['/ws'],
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			cursor_version: '1.2.3',
			workspace_roots: ['/ws'],
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin model', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				model: 'gpt-5',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			model: 'gpt-5',
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin model_id', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				model_id: 'gpt-5',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			model_id: 'gpt-5',
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin model_params', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				model_params: [
					{ id: 'thinking', value: 'true' },
					{ id: 'effort', value: 'high' },
				],
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			model_params: [
				{ id: 'thinking', value: 'true' },
				{ id: 'effort', value: 'high' },
			],
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin generation_id', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				generation_id: 'turn-9',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			generation_id: 'turn-9',
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin transcript_path', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				transcript_path: '/copilot-home/session-state/sess-1/events.jsonl',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			transcript_path: '/copilot-home/session-state/sess-1/events.jsonl',
		});
	});

	test('runAfterAgentThoughtHooks sets CURSOR_TRANSCRIPT_PATH from stdin transcript_path', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-transcript-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_TRANSCRIPT_PATH || '');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{
					text: 'think',
					transcript_path: '/copilot-home/session-state/sess-1/events.jsonl',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), '/copilot-home/session-state/sess-1/events.jsonl');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks sets CURSOR_VERSION from product version', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-cursor-version-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_VERSION || '');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{ text: 'think' },
			);
			const version = await fs.readFile(logPath, 'utf8');
			assert.ok(version.trim().length > 0, 'CURSOR_VERSION should be non-empty');
			assert.match(version, /^\d+\.\d+/);
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks sets CURSOR_PROJECT_DIR from stdin workspace_roots', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-project-dir-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, [process.env.CURSOR_PROJECT_DIR || '', process.env.CLAUDE_PROJECT_DIR || ''].join('\\n'));\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{
					text: 'think',
					workspace_roots: ['/ws/my-project'],
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), '/ws/my-project\n/ws/my-project');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin user_email', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				user_email: 'dev@example.com',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			user_email: 'dev@example.com',
		});
	});

	test('runAfterAgentThoughtHooks forwards Cursor common stdin user_email null', async () => {
		const seen: string[] = [];
		await runAfterAgentThoughtHooks(
			['thought'],
			{
				text: 'think',
				duration_ms: 7,
				conversation_id: 'conv-9',
				hook_event_name: 'afterAgentThought',
				user_email: null,
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			text: 'think',
			duration_ms: 7,
			conversation_id: 'conv-9',
			hook_event_name: 'afterAgentThought',
			user_email: null,
		});
	});

	test('runAfterAgentThoughtHooks sets CURSOR_USER_EMAIL from stdin user_email', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-user-email-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_USER_EMAIL || '');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{
					text: 'think',
					user_email: 'dev@example.com',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'dev@example.com');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks omits CURSOR_USER_EMAIL when stdin user_email is null', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-user-email-env-null-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'set' : 'unset');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{
					text: 'think',
					user_email: null,
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks sets CURSOR_CODE_REMOTE in a remote workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-code-remote-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_CODE_REMOTE || '');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{ text: 'think' },
				undefined,
				true,
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'true');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{ text: 'think' },
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks runs a user hook from its collected cwd', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-cwd-'));
		const scriptPath = join(dir, 'log-cwd.cjs');
		const logPath = join(dir, 'cwd.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.cwd());\n`);
		try {
			await runAfterAgentThoughtHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{ text: 'think' },
			);
			assert.strictEqual(await fs.realpath(await fs.readFile(logPath, 'utf8')), await fs.realpath(dir));
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runAfterAgentThoughtHooks omits CURSOR_CODE_REMOTE for a local workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-thought-code-remote-local-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'set' : 'unset');\n`);
		try {
			await runAfterAgentThoughtHooks(
				[`node ${scriptPath}`],
				{ text: 'think' },
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
