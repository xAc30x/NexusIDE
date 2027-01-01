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
	collectPreCompactCommands,
	collectPreCompactPluginCommands,
	contextUsagePercent,
	runPreCompactHooks,
	toCursorPreCompactTrigger,
} from '../../../node/copilot/copilotPreCompactCursorHooks.js';
import { URI } from '../../../../../base/common/uri.js';
import { CustomizationType, type HookCustomization } from '../../../common/state/protocol/state.js';

suite('copilotPreCompactCursorHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects preCompact from project and user hooks.json', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-precompact-hooks-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-precompact-home-'));
		await fs.mkdir(join(root, '.cursor'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(root, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '.cursor/hooks/log-compact.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '~/.cursor/hooks/user-compact.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectPreCompactCommands(root, home),
			[
				{ command: '.cursor/hooks/log-compact.sh', cwd: root },
				{ command: '~/.cursor/hooks/user-compact.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects preCompact from every workspace root', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-precompact-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-precompact-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-precompact-home-'));
		await fs.mkdir(join(first, '.cursor'), { recursive: true });
		await fs.mkdir(join(second, '.nexuside'), { recursive: true });
		await fs.mkdir(join(home, '.cursor'), { recursive: true });
		await fs.writeFile(join(first, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '.cursor/hooks/compact-a.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(second, '.nexuside', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '.nexuside/hooks/compact-b.sh' }] },
		}), 'utf8');
		await fs.writeFile(join(home, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { preCompact: [{ command: '~/.cursor/hooks/user-compact.sh' }] },
		}), 'utf8');

		assert.deepStrictEqual(
			await collectPreCompactCommands([first, second], home),
			[
				{ command: '.cursor/hooks/compact-a.sh', cwd: first },
				{ command: '.nexuside/hooks/compact-b.sh', cwd: second },
				{ command: '~/.cursor/hooks/user-compact.sh', cwd: join(home, '.cursor') },
			],
		);
	});

	test('collects preCompact from plugin hooks after project and user hooks', () => {
		const pluginDir = URI.file('/plugins/example');
		assert.deepStrictEqual(
			collectPreCompactPluginCommands([{
				pluginDir,
				hooks: [{
					type: 'PreCompact',
					originalId: 'preCompact',
					uri: URI.joinPath(pluginDir, 'hooks.json'),
					customization: { type: CustomizationType.Hook, id: 'hook:preCompact', uri: pluginDir.toString(), name: 'hooks.json' } satisfies HookCustomization,
					commands: [
						{ command: 'keep-compact.sh', cwd: pluginDir, env: { PLUGIN_ROOT: pluginDir.fsPath } },
					],
				}],
			}]),
			[{
				command: 'keep-compact.sh',
				cwd: pluginDir.fsPath,
				env: { PLUGIN_ROOT: pluginDir.fsPath, CURSOR_PLUGIN_ROOT: pluginDir.fsPath },
			}],
		);
	});

	test('runPreCompactHooks concatenates user_message and fails open', async () => {
		const input = { trigger: 'auto' as const, context_usage_percent: 90 };
		assert.deepStrictEqual(await runPreCompactHooks([], input, async () => ''), {});
		assert.deepStrictEqual(
			await runPreCompactHooks(['a', 'b'], input, async (cmd) => JSON.stringify({ user_message: cmd === 'a' ? 'one' : 'two' })),
			{ userMessage: 'one\ntwo' },
		);
		assert.deepStrictEqual(await runPreCompactHooks(['hook'], input, async () => { throw new Error('boom'); }), {});
	});

	test('runPreCompactHooks forwards Cursor common stdin fields', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				cursor_version: '1.2.3',
				workspace_roots: ['/ws'],
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			cursor_version: '1.2.3',
			workspace_roots: ['/ws'],
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin model', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				model: 'gpt-5',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			model: 'gpt-5',
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin model_id', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				model_id: 'gpt-5',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			model_id: 'gpt-5',
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin model_params', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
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
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			model_params: [
				{ id: 'thinking', value: 'true' },
				{ id: 'effort', value: 'high' },
			],
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin generation_id', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				generation_id: 'turn-9',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			generation_id: 'turn-9',
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin transcript_path', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				transcript_path: '/copilot-home/session-state/sess-1/events.jsonl',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			transcript_path: '/copilot-home/session-state/sess-1/events.jsonl',
		});
	});

	test('runPreCompactHooks sets CURSOR_TRANSCRIPT_PATH from stdin transcript_path', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-transcript-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_TRANSCRIPT_PATH || '');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{
					trigger: 'auto',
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

	test('runPreCompactHooks sets CURSOR_VERSION from product version', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-cursor-version-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_VERSION || '');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{ trigger: 'auto' },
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

	test('runPreCompactHooks sets CURSOR_PROJECT_DIR from stdin workspace_roots', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-project-dir-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, [process.env.CURSOR_PROJECT_DIR || '', process.env.CLAUDE_PROJECT_DIR || ''].join('\\n'));\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{
					trigger: 'auto',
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

	test('runPreCompactHooks forwards Cursor common stdin user_email', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				user_email: 'dev@example.com',
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			user_email: 'dev@example.com',
		});
	});

	test('runPreCompactHooks forwards Cursor common stdin user_email null', async () => {
		const seen: string[] = [];
		await runPreCompactHooks(
			['compact'],
			{
				trigger: 'auto',
				context_usage_percent: 90,
				conversation_id: 'conv-9',
				hook_event_name: 'preCompact',
				user_email: null,
			},
			async (_cmd, stdin) => {
				seen.push(stdin);
				return '';
			},
		);
		assert.deepStrictEqual(JSON.parse(seen[0]), {
			trigger: 'auto',
			context_usage_percent: 90,
			conversation_id: 'conv-9',
			hook_event_name: 'preCompact',
			user_email: null,
		});
	});

	test('runPreCompactHooks sets CURSOR_USER_EMAIL from stdin user_email', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-user-email-env-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_USER_EMAIL || '');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{
					trigger: 'auto',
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

	test('runPreCompactHooks omits CURSOR_USER_EMAIL when stdin user_email is null', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-user-email-env-null-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'set' : 'unset');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{
					trigger: 'auto',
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

	test('runPreCompactHooks sets CURSOR_CODE_REMOTE in a remote workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-code-remote-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_CODE_REMOTE || '');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{ trigger: 'auto' },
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

	test('runPreCompactHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');\n`);
		try {
			await runPreCompactHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{ trigger: 'auto' },
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runPreCompactHooks runs a user hook from its collected cwd', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-cwd-'));
		const scriptPath = join(dir, 'log-cwd.cjs');
		const logPath = join(dir, 'cwd.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.cwd());\n`);
		try {
			await runPreCompactHooks(
				[{ command: `node ${scriptPath}`, cwd: dir }],
				{ trigger: 'auto' },
			);
			assert.strictEqual(await fs.realpath(await fs.readFile(logPath, 'utf8')), await fs.realpath(dir));
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runPreCompactHooks omits CURSOR_CODE_REMOTE for a local workspace', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-compact-code-remote-local-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'set' : 'unset');\n`);
		try {
			await runPreCompactHooks(
				[`node ${scriptPath}`],
				{ trigger: 'auto' },
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), 'unset');
		} finally {
			try { unlinkSync(scriptPath); } catch { /* ignore */ }
			try { unlinkSync(logPath); } catch { /* ignore */ }
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('maps compaction trigger and usage percent for Cursor stdin', () => {
		assert.strictEqual(toCursorPreCompactTrigger('manual'), 'manual');
		assert.strictEqual(toCursorPreCompactTrigger('threshold'), 'auto');
		assert.strictEqual(toCursorPreCompactTrigger(undefined), 'auto');
		assert.strictEqual(contextUsagePercent(85_000, 100_000), 85);
		assert.strictEqual(contextUsagePercent(undefined, 100_000), undefined);
	});
});
