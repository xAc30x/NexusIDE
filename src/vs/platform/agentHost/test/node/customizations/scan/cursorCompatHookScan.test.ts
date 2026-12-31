/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { URI } from '../../../../../../base/common/uri.js';
import { IFileService } from '../../../../../files/common/files.js';
import { createInMemoryFileService } from '../../../../../files/test/common/inMemoryFileService.js';
import { scanCursorCompatHooks } from '../../../../node/copilot/customizations/scan/cursorCompatHookScan.js';
import { claudeTestUserHome as userHome, claudeTestWorkspace as workspace, seedFile } from '../claudeCustomizationTestUtils.js';

suite('cursorCompatHookScan', () => {

	const disposables = new DisposableStore();
	let fileService: IFileService;
	const seed = (path: string, content = '') => seedFile(fileService, path, content);

	setup(() => {
		fileService = createInMemoryFileService(disposables);
	});

	teardown(() => {
		disposables.clear();
	});
	ensureNoDisposablesAreLeakedInTestSuite();

	test('parses overlapping Cursor event aliases and shell hooks from project and user hooks.json', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			version: 1,
			hooks: {
				sessionStart: [{ command: '.cursor/hooks/init.sh' }],
				stop: [{ command: '.cursor/hooks/cleanup.sh' }],
				beforeSubmitPrompt: [{ command: '.cursor/hooks/guard-prompt.sh' }],
				postToolUseFailure: [{ command: '.cursor/hooks/on-tool-fail.sh' }],
				beforeShellExecution: [{ command: '.cursor/hooks/approve-network.sh' }],
				afterShellExecution: [{ command: '.cursor/hooks/audit-shell.sh' }],
				beforeMCPExecution: [{ command: '.cursor/hooks/guard-mcp.sh' }],
				beforeReadFile: [{ command: '.cursor/hooks/guard-read.sh' }],
				afterFileEdit: [{ command: '.cursor/hooks/format.sh' }],
				afterAgentResponse: [{ command: '.cursor/hooks/log-response.sh' }],
				workspaceOpen: [{ command: '.cursor/hooks/on-workspace-open.sh' }],
			},
		}));
		await seed('/home/.cursor/hooks.json', JSON.stringify({
			hooks: {
				preToolUse: [{ command: '~/.cursor/hooks/guard-tool.sh' }],
			},
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(
			groups.map(g => ({ type: g.type, originalId: g.originalId, command: g.commands[0]?.command })),
			[
				{ type: 'SessionStart', originalId: 'sessionStart', command: '.cursor/hooks/init.sh' },
				{ type: 'Stop', originalId: 'stop', command: '.cursor/hooks/cleanup.sh' },
				{ type: 'UserPromptSubmit', originalId: 'beforeSubmitPrompt', command: '.cursor/hooks/guard-prompt.sh' },
				{ type: 'ErrorOccurred', originalId: 'postToolUseFailure', command: '.cursor/hooks/on-tool-fail.sh' },
				{ type: 'BeforeShellExecution', originalId: 'beforeShellExecution', command: '.cursor/hooks/approve-network.sh' },
				{ type: 'AfterShellExecution', originalId: 'afterShellExecution', command: '.cursor/hooks/audit-shell.sh' },
				{ type: 'BeforeMCPExecution', originalId: 'beforeMCPExecution', command: '.cursor/hooks/guard-mcp.sh' },
				{ type: 'BeforeReadFile', originalId: 'beforeReadFile', command: '.cursor/hooks/guard-read.sh' },
				{ type: 'AfterFileEdit', originalId: 'afterFileEdit', command: '.cursor/hooks/format.sh' },
				{ type: 'AfterAgentResponse', originalId: 'afterAgentResponse', command: '.cursor/hooks/log-response.sh' },
				{ type: 'WorkspaceOpen', originalId: 'workspaceOpen', command: '.cursor/hooks/on-workspace-open.sh' },
				{ type: 'PreToolUse', originalId: 'preToolUse', command: '~/.cursor/hooks/guard-tool.sh' },
			],
		);
	});

	test('reads .nexuside/hooks.json as Cursor-compatible project hooks', async () => {
		await seed('/workspace/.nexuside/hooks.json', JSON.stringify({
			hooks: { agentStop: [{ command: '.nexuside/hooks/stop.sh' }] },
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(groups.map(g => ({ type: g.type, command: g.commands[0]?.command })), [
			{ type: 'Stop', command: '.nexuside/hooks/stop.sh' },
		]);
	});

	test('with no working directory only scans ~/.cursor/hooks.json', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: 'echo project' }] },
		}));
		await seed('/home/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: 'echo user' }] },
		}));

		const groups = await scanCursorCompatHooks(undefined, userHome, fileService);

		assert.deepStrictEqual(groups.map(g => g.commands[0]?.command), ['echo user']);
	});

	test('missing files and non-executable Cursor-only events yield no groups', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: {
				beforeTabFileRead: [{ command: 'echo tab-read' }],
			},
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(groups, []);
	});

	test('parses afterAgentThought for the reasoning-finish host path', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: {
				afterAgentThought: [{ command: 'echo thought' }],
			},
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(groups.map(g => ({ type: g.type, originalId: g.originalId, command: g.commands[0]?.command })), [
			{ type: 'AfterAgentThought', originalId: 'afterAgentThought', command: 'echo thought' },
		]);
	});

	test('runs user hooks from ~/.cursor and project hooks from the workspace root', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: '.cursor/hooks/init.sh' }] },
		}));
		await seed('/workspace/.nexuside/hooks.json', JSON.stringify({
			hooks: { stop: [{ command: '.nexuside/hooks/stop.sh' }] },
		}));
		await seed('/home/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: './hooks/user-init.sh' }] },
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(
			groups.map(g => ({ command: g.commands[0]?.command, cwd: g.commands[0]?.cwd?.path })),
			[
				{ command: '.cursor/hooks/init.sh', cwd: '/workspace' },
				{ command: '.nexuside/hooks/stop.sh', cwd: '/workspace' },
				{ command: './hooks/user-init.sh', cwd: '/home/.cursor' },
			],
		);
	});

	test('collects project hooks from every workspace root', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: '.cursor/hooks/init-a.sh' }] },
		}));
		await seed('/extra/.nexuside/hooks.json', JSON.stringify({
			hooks: { stop: [{ command: '.nexuside/hooks/stop-b.sh' }] },
		}));
		await seed('/home/.cursor/hooks.json', JSON.stringify({
			hooks: { sessionStart: [{ command: './hooks/user-init.sh' }] },
		}));

		const groups = await scanCursorCompatHooks([workspace, URI.from({ scheme: workspace.scheme, path: '/extra' })], userHome, fileService);

		assert.deepStrictEqual(
			groups.map(g => ({ command: g.commands[0]?.command, cwd: g.commands[0]?.cwd?.path })),
			[
				{ command: '.cursor/hooks/init-a.sh', cwd: '/workspace' },
				{ command: '.nexuside/hooks/stop-b.sh', cwd: '/extra' },
				{ command: './hooks/user-init.sh', cwd: '/home/.cursor' },
			],
		);
	});

	test('parses afterMCPExecution for Copilot PostToolUse tracking', async () => {
		await seed('/workspace/.cursor/hooks.json', JSON.stringify({
			hooks: { afterMCPExecution: [{ command: 'echo mcp-after' }] },
		}));

		const groups = await scanCursorCompatHooks(workspace, userHome, fileService);

		assert.deepStrictEqual(groups.map(g => ({ type: g.type, command: g.commands[0]?.command })), [
			{ type: 'AfterMCPExecution', command: 'echo mcp-after' },
		]);
	});
});
