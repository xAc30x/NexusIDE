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
	ClaudeCursorThoughtTracker,
	collectClaudeCursorAfterAgentThoughtCommands,
	collectClaudeCursorAfterAgentThoughtPluginCommands,
	runClaudeCursorAfterAgentThoughtHooks,
} from '../../../node/claude/claudeCursorAfterAgentThoughtHooks.js';
import {
	makeContentBlockStartThinking,
	makeContentBlockStop,
	makeMessageStart,
	makeMessageStop,
	makeStreamEvent,
	makeThinkingDelta,
} from '../claudeMapSessionEventsTestUtils.js';

suite('claudeCursorAfterAgentThoughtHooks', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('collects afterAgentThought from every workspace root and user hooks.json', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-b-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-home-'));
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
			await collectClaudeCursorAfterAgentThoughtCommands([first, second], home),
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
			collectClaudeCursorAfterAgentThoughtPluginCommands([{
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

	test('collects afterAgentThought matcher from hooks.json', async () => {
		const workspace = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-matcher-'));
		const home = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-matcher-home-'));
		await fs.mkdir(join(workspace, '.cursor'), { recursive: true });
		await fs.writeFile(join(workspace, '.cursor', 'hooks.json'), JSON.stringify({
			hooks: { afterAgentThought: [{ command: '.cursor/hooks/thought.sh', matcher: 'AgentThought' }] },
		}), 'utf8');
		assert.deepStrictEqual(
			await collectClaudeCursorAfterAgentThoughtCommands(workspace, home),
			[{ command: '.cursor/hooks/thought.sh', cwd: workspace, matcher: 'AgentThought' }],
		);
	});

	test('runClaudeCursorAfterAgentThoughtHooks skips a matcher that is not AgentThought', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-matcher-skip-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterAgentThoughtHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'Stop' }],
				{
					text: 'plan the edit',
					duration_ms: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentThought',
				},
			);
			await assert.rejects(() => fs.readFile(logPath, 'utf8'));
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterAgentThoughtHooks runs an AgentThought matcher', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-matcher-run-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		try {
			await runClaudeCursorAfterAgentThoughtHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, matcher: 'AgentThought' }],
				{
					text: 'plan the edit',
					duration_ms: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentThought',
				},
			);
			assert.strictEqual(JSON.parse(await fs.readFile(logPath, 'utf8')).text, 'plan the edit');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('ClaudeCursorThoughtTracker aggregates thinking text until the block stops', () => {
		const tracker = new ClaudeCursorThoughtTracker();
		assert.strictEqual(tracker.observe(makeStreamEvent('s1', makeMessageStart())), undefined);
		assert.strictEqual(tracker.observe(makeStreamEvent('s1', makeContentBlockStartThinking(0))), undefined);
		assert.strictEqual(tracker.observe(makeStreamEvent('s1', makeThinkingDelta(0, 'let me think'))), undefined);
		assert.strictEqual(tracker.observe(makeStreamEvent('s1', makeThinkingDelta(0, ' more'))), undefined);
		const thought = tracker.observe(makeStreamEvent('s1', makeContentBlockStop(0)));
		assert.ok(thought);
		assert.strictEqual(thought.text, 'let me think more');
		assert.ok(thought.duration_ms >= 0);
		assert.strictEqual(tracker.observe(makeStreamEvent('s1', makeMessageStop())), undefined);
	});

	test('ClaudeCursorThoughtTracker ignores a stream_event with no event payload', () => {
		const tracker = new ClaudeCursorThoughtTracker();
		assert.strictEqual(tracker.observe({ type: 'stream_event', parent_tool_use_id: null, uuid: 'u', session_id: 's1' } as never), undefined);
	});

	test('runClaudeCursorAfterAgentThoughtHooks sets CURSOR_PLUGIN_ROOT for a plugin hook', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-plugin-root-'));
		const scriptPath = join(dir, 'log-env.cjs');
		const logPath = join(dir, 'env.log');
		writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');\n`);
		try {
			await runClaudeCursorAfterAgentThoughtHooks(
				[{ command: `node ${scriptPath}`, cwd: dir, env: { CURSOR_PLUGIN_ROOT: dir } }],
				{
					text: 'plan the edit',
					duration_ms: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentThought',
				},
			);
			assert.strictEqual(await fs.readFile(logPath, 'utf8'), dir);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	test('runClaudeCursorAfterAgentThoughtHooks sends Cursor stdin and fails open', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'nexus-claude-thought-stdin-'));
		const scriptPath = join(dir, 'stdin.cjs');
		const crashPath = join(dir, 'crash.cjs');
		const logPath = join(dir, 'stdin.json');
		writeFileSync(scriptPath, `let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(logPath)}, data));\n`);
		writeFileSync(crashPath, `process.exit(1);\n`);
		try {
			await runClaudeCursorAfterAgentThoughtHooks(
				[
					{ command: `node ${crashPath}`, cwd: dir },
					{ command: `node ${scriptPath}`, cwd: dir },
				],
				{
					text: 'plan the edit',
					duration_ms: 12,
					session_id: 'sess-1',
					conversation_id: 'sess-1',
					hook_event_name: 'afterAgentThought',
				},
			);
			const stdin = JSON.parse(await fs.readFile(logPath, 'utf8'));
			assert.strictEqual(stdin.text, 'plan the edit');
			assert.strictEqual(stdin.duration_ms, 12);
			assert.strictEqual(stdin.hook_event_name, 'afterAgentThought');
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
