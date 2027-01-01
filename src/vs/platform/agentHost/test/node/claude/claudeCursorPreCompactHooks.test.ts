/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { CustomizationType, type HookCustomization } from '../../../common/state/protocol/state.js';
import {
	claudeCursorPreCompactTrigger,
	collectClaudeCursorPreCompactCommands,
	collectClaudeCursorPreCompactPluginCommands,
	runClaudeCursorPreCompactHooks,
} from '../../../node/claude/claudeCursorPreCompactHooks.js';

suite('claudeCursorPreCompactHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects preCompact from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-home-'));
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
			await collectClaudeCursorPreCompactCommands([first, second], home),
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
			collectClaudeCursorPreCompactPluginCommands([{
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

	test('maps Claude PreCompact trigger onto Cursor auto or manual', () => {
		assert.strictEqual(claudeCursorPreCompactTrigger('manual'), 'manual');
		assert.strictEqual(claudeCursorPreCompactTrigger('auto'), 'auto');
		assert.strictEqual(claudeCursorPreCompactTrigger(undefined), 'auto');
	});

	test('runClaudeCursorPreCompactHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');\n`);
		try {
			await runClaudeCursorPreCompactHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{
					trigger: 'auto',
					context_usage_percent: 0,
					context_tokens: 0,
					context_window_size: 0,
					message_count: 0,
					messages_to_compact: 0,
					is_first_compaction: true,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'preCompact',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorPreCompactHooks sends Cursor stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-precompact-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorPreCompactHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					trigger: 'manual',
					context_usage_percent: 0,
					context_tokens: 0,
					context_window_size: 0,
					message_count: 0,
					messages_to_compact: 0,
					is_first_compaction: true,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'preCompact',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.trigger, 'manual');
			assert.strictEqual(stdin.is_first_compaction, true);
			assert.strictEqual(stdin.hook_event_name, 'preCompact');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
