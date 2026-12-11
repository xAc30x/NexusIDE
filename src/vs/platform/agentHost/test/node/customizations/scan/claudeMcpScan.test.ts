/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { isCustomizationEnabled } from '../../../../common/customizationEnablement.js';
import { DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { IFileService } from '../../../../../files/common/files.js';
import { createInMemoryFileService } from '../../../../../files/test/common/inMemoryFileService.js';
import { CustomizationType, McpServerStatus } from '../../../../common/state/protocol/state.js';
import { scanClaudeMcpServers } from '../../../../node/claude/customizations/scan/claudeMcpScan.js';
import { claudeTestUserHome as userHome, claudeTestWorkspace as workspace, seedFile } from '../claudeCustomizationTestUtils.js';

suite('claudeMcpScan', () => {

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

	test('scans MCP servers from settings.json with real URIs, ignoring unrelated settings keys', async () => {
		const settings = await seed('/workspace/.claude/settings.json', JSON.stringify({
			model: 'claude-x',
			permissions: { allow: [] },
			mcpServers: { srv: { command: 'node', args: ['s.js'] } },
		}));

		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);

		assert.deepStrictEqual(
			servers.map(s => ({ type: s.type, uri: s.uri, name: s.name, enabled: isCustomizationEnabled(s), state: s.state })),
			[{ type: CustomizationType.McpServer, uri: settings.toString(), name: 'srv', enabled: true, state: { kind: McpServerStatus.Stopped } }],
		);
	});

	test('scans a flat .mcp.json server map', async () => {
		const mcp = await seed('/workspace/.mcp.json', JSON.stringify({ flatSrv: { command: 'x' } }));
		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);
		assert.deepStrictEqual(servers.map(s => ({ uri: s.uri, name: s.name })), [{ uri: mcp.toString(), name: 'flatSrv' }]);
	});

	test('scans Cursor workspace and global mcp.json', async () => {
		const workspaceCursor = await seed('/workspace/.cursor/mcp.json', JSON.stringify({
			mcpServers: { cursorWs: { command: 'npx', args: ['-y', 'demo'] } },
		}));
		const userCursor = await seed('/home/.cursor/mcp.json', JSON.stringify({
			mcpServers: { cursorUser: { command: 'node', args: ['u.js'] } },
		}));
		const nexus = await seed('/workspace/.nexuside/mcp.json', JSON.stringify({
			nexusSrv: { command: 'nexus-mcp' },
		}));

		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);
		assert.deepStrictEqual(
			servers.map(s => ({ uri: s.uri, name: s.name })).sort((a, b) => a.name.localeCompare(b.name)),
			[
				{ uri: userCursor.toString(), name: 'cursorUser' },
				{ uri: workspaceCursor.toString(), name: 'cursorWs' },
				{ uri: nexus.toString(), name: 'nexusSrv' },
			].sort((a, b) => a.name.localeCompare(b.name)),
		);
	});

	test('project .mcp.json wins over Cursor when names collide', async () => {
		const rootMcp = await seed('/workspace/.mcp.json', JSON.stringify({ shared: { command: 'from-root' } }));
		await seed('/workspace/.cursor/mcp.json', JSON.stringify({ mcpServers: { shared: { command: 'from-cursor' } } }));

		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);
		assert.deepStrictEqual(servers.map(s => ({ uri: s.uri, name: s.name })), [{ uri: rootMcp.toString(), name: 'shared' }]);
	});

	test('settings.json without an mcpServers block yields no servers', async () => {
		await seed('/workspace/.claude/settings.json', JSON.stringify({ model: 'x', permissions: { allow: [] } }));
		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);
		assert.deepStrictEqual(servers, []);
	});

	test('ignores array-valued MCP entries', async () => {
		await seed('/workspace/.mcp.json', JSON.stringify({ bad: [1, 2], good: { command: 'x' } }));
		const servers = await scanClaudeMcpServers(workspace, userHome, fileService);
		assert.deepStrictEqual(servers.map(s => s.name), ['good']);
	});
});
