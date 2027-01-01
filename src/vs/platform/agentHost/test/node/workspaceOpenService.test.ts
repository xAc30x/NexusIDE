/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NullLogService } from '../../../log/common/log.js';
import { AgentHostWorkspaceTrustConfigKey } from '../../common/agentHostSchema.js';
import { AgentHostWorkspaceOpenService } from '../../node/workspaceOpen/workspaceOpenService.js';

suite('AgentHostWorkspaceOpenService', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('runs workspaceOpen once for a trusted multi-root workspace', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-b-'));
		const runs: unknown[] = [];
		const service = createService(store, {
			trust: { enabled: true, trustedUris: [URI.file(first).toString(), URI.file(second).toString()] },
			collect: async roots => {
				runs.push({ collect: roots });
				return [{ command: 'open-hook', cwd: first }];
			},
			run: async (commands, common) => {
				runs.push({ commands, common });
				return [];
			},
		});

		await service.notifyWorkspaceOpen({ workspaceRoots: [first, second] }, 'ssh');
		await service.notifyWorkspaceOpen({ workspaceRoots: [first, second] }, 'ssh');

		assert.strictEqual(runs.length, 2);
		assert.deepStrictEqual(runs[0], { collect: [first, second] });
		assert.deepStrictEqual((runs[1] as { common: unknown }).common, {
			workspace_roots: [first, second],
			user_email: null,
			code_remote: true,
		});
	});

	test('re-runs workspaceOpen when the workspace folder set changes', async () => {
		const first = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-a-'));
		const second = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-b-'));
		const seen: string[][] = [];
		const service = createService(store, {
			trust: { enabled: true, trustedUris: [URI.file(first).toString(), URI.file(second).toString()] },
			run: async (_commands, common) => {
				seen.push([...(common as { workspace_roots: string[] }).workspace_roots]);
				return [];
			},
		});

		await service.notifyWorkspaceOpen({ workspaceRoots: [first] });
		await service.notifyWorkspaceOpen({ workspaceRoots: [first] });
		await service.notifyWorkspaceOpen({ workspaceRoots: [first, second] });

		assert.deepStrictEqual(seen, [[first], [first, second]]);
	});

	test('stores existing pluginPaths returned by workspaceOpen', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-'));
		const plugin = await fs.mkdtemp(join(tmpdir(), 'nexus-open-plugin-'));
		const missing = join(plugin, 'missing');
		const service = createService(store, {
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			run: async () => [plugin, missing],
		});

		await service.notifyWorkspaceOpen({ workspaceRoots: [root] });
		await service.whenWorkspaceOpenSettled();
		assert.deepStrictEqual(service.getWorkspaceOpenPluginPaths(), [plugin]);
	});

	test('fires onDidChangePluginPaths after workspaceOpen stores pluginPaths', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-'));
		const plugin = await fs.mkdtemp(join(tmpdir(), 'nexus-open-plugin-'));
		const service = createService(store, {
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			run: async () => [plugin],
		});
		let changes = 0;
		store.add(service.onDidChangePluginPaths(() => { changes++; }));

		await service.notifyWorkspaceOpen({ workspaceRoots: [root] });
		await service.whenWorkspaceOpenSettled();
		assert.strictEqual(changes, 1);
	});

	test('skips workspaceOpen when a root is untrusted or there are no folders', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-open-svc-'));
		let ran = 0;
		const untrusted = createService(store, {
			trust: { enabled: true, trustedUris: [] },
			run: async () => { ran++; return []; },
		});
		const empty = createService(store, {
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			run: async () => { ran++; return []; },
		});

		await untrusted.notifyWorkspaceOpen({ workspaceRoots: [root] });
		await empty.notifyWorkspaceOpen({ workspaceRoots: [] });
		assert.strictEqual(ran, 0);
	});
});

function createService(store: ReturnType<typeof ensureNoDisposablesAreLeakedInTestSuite>, opts: {
	trust: { enabled: boolean; trustedUris: string[] };
	collect?: (workspaceFolder?: string | readonly string[]) => Promise<readonly { readonly command: string; readonly cwd?: string }[]>;
	run?: (commands: readonly { readonly command: string; readonly cwd?: string }[], common: unknown) => Promise<readonly string[]>;
}): AgentHostWorkspaceOpenService {
	const configurationService = {
		getRootValue(_schema: unknown, key: string) {
			return key === AgentHostWorkspaceTrustConfigKey ? opts.trust : undefined;
		},
	};
	return store.add(new AgentHostWorkspaceOpenService(
		configurationService as never,
		{ getAuthToken: () => undefined } as never,
		{} as never,
		new NullLogService(),
		opts.collect ?? (async () => []),
		opts.run ?? (async () => []),
	));
}
