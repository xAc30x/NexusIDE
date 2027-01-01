/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NullLogService } from '../../../log/common/log.js';
import { AgentHostCodebaseIndexGlobalIgnoreConfigKey, AgentHostWorkspaceTrustConfigKey } from '../../common/agentHostSchema.js';
import { AgentHostTabCompletionService } from '../../node/tabCompletion/tabCompletionService.js';

suite('AgentHostTabCompletionService', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('returns empty when the file is ignored or the folder is untrusted', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		await fs.writeFile(join(root, '.nexusignore'), 'secret.ts\n', 'utf8');
		const file = URI.file(join(root, 'secret.ts'));

		const untrusted = createService({
			trust: { enabled: true, trustedUris: [] },
		});
		const ignored = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
		});

		assert.deepStrictEqual(await untrusted.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}), {});

		assert.deepStrictEqual(await ignored.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}), {});
	});

	test('uses Anthropic when ANTHROPIC_API_KEY is set', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const file = URI.file(join(root, 'main.ts'));
		await fs.writeFile(file.fsPath, 'const x = ', 'utf8');

		const calls: unknown[] = [];
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			fetch: async (input, init) => {
				calls.push({ url: String(input), body: init?.body });
				return new Response(JSON.stringify({
					content: [{ type: 'text', text: '1;' }],
				}), { status: 200 });
			},
		});

		assert.deepStrictEqual(await service.complete({
			resource: file.toString(),
			languageId: 'typescript',
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}), { insertText: '1;' });
		assert.strictEqual(calls.length, 1);
	});

	test('skips completion when beforeTabFileRead denies the file', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const file = URI.file(join(root, 'main.ts'));
		let fetchCalls = 0;
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			fetch: async () => {
				fetchCalls++;
				return new Response(JSON.stringify({ content: [{ type: 'text', text: '1;' }] }), { status: 200 });
			},
			collectBeforeTabFileReadCommands: async () => [{ command: 'deny-tab' }],
			allowBeforeTabFileRead: async () => false,
		});

		assert.deepStrictEqual(await service.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}), {});
		assert.strictEqual(fetchCalls, 0);
	});

	test('beforeTabFileRead receives Cursor common stdin context', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const file = URI.file(join(root, 'main.ts'));
		await fs.writeFile(file.fsPath, 'const x = ', 'utf8');
		let seenCommon: unknown;
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			githubToken: 'gh-tok',
			resolveUserEmail: async token => token === 'gh-tok' ? 'dev@example.com' : undefined,
			collectBeforeTabFileReadCommands: async () => [{ command: 'guard-tab' }],
			allowBeforeTabFileRead: async (_commands, _input, _runCommand, common) => {
				seenCommon = common;
				return true;
			},
			fetch: async () => new Response(JSON.stringify({
				content: [{ type: 'text', text: '1;' }],
			}), { status: 200 }),
		});

		assert.deepStrictEqual(await service.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}), { insertText: '1;' });
		assert.deepStrictEqual(seenCommon, { workspace_roots: [root], user_email: 'dev@example.com', code_remote: false });
	});

	test('beforeTabFileRead sends every workspace root', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const extra = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-extra-'));
		const file = URI.file(join(root, 'main.ts'));
		await fs.writeFile(file.fsPath, 'const x = ', 'utf8');
		let seenCommon: unknown;
		let seenFolders: unknown;
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			collectBeforeTabFileReadCommands: async (folders) => {
				seenFolders = folders;
				return [{ command: 'guard-tab' }];
			},
			allowBeforeTabFileRead: async (_commands, _input, _runCommand, common) => {
				seenCommon = common;
				return true;
			},
			fetch: async () => new Response(JSON.stringify({
				content: [{ type: 'text', text: '1;' }],
			}), { status: 200 }),
		});

		assert.deepStrictEqual(await service.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
			workspaceRoots: [root, extra],
		}), { insertText: '1;' });
		assert.deepStrictEqual(seenFolders, [root, extra]);
		assert.deepStrictEqual(seenCommon, { workspace_roots: [root, extra], user_email: null, code_remote: false });
	});

	test('beforeTabFileRead marks a remote Agent Host connection', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const file = URI.file(join(root, 'main.ts'));
		await fs.writeFile(file.fsPath, 'const x = ', 'utf8');
		let seenCommon: unknown;
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			collectBeforeTabFileReadCommands: async () => [{ command: 'guard-tab' }],
			allowBeforeTabFileRead: async (_commands, _input, _runCommand, common) => {
				seenCommon = common;
				return true;
			},
			fetch: async () => new Response(JSON.stringify({
				content: [{ type: 'text', text: '1;' }],
			}), { status: 200 }),
		});

		assert.deepStrictEqual(await service.complete({
			resource: file.toString(),
			prefix: 'const x = ',
			suffix: '',
			workspaceFolder: root,
		}, undefined, 'ssh'), { insertText: '1;' });
		assert.deepStrictEqual(seenCommon, { workspace_roots: [root], user_email: null, code_remote: true });
	});

	test('reportTabFileEdit runs afterTabFileEdit commands', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'nexus-tab-'));
		const file = URI.file(join(root, 'main.ts'));
		const runs: unknown[] = [];
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file(root).toString()] },
			collectAfterTabFileEditCommands: async () => [{ command: 'format-tab' }],
			runAfterTabFileEdit: async (commands, input, _runCommand, common) => {
				runs.push({ commands, input, common });
			},
		});

		const edits = [{
			old_string: '',
			new_string: '1;',
			range: { start_line_number: 1, start_column: 11, end_line_number: 1, end_column: 11 },
			old_line: 'const x = ',
			new_line: 'const x = 1;',
		}];
		await service.reportTabFileEdit({
			resource: file.toString(),
			workspaceFolder: root,
			edits,
		});
		assert.strictEqual(runs.length, 1);
		const run = runs[0] as { commands: unknown; input: Record<string, unknown>; common: unknown };
		assert.deepStrictEqual(run.commands, [{ command: 'format-tab' }]);
		assert.strictEqual(run.input.file_path, file.fsPath);
		assert.deepStrictEqual(run.input.edits, edits);
		assert.deepStrictEqual(run.common, { workspace_roots: [root], user_email: null, code_remote: false });
	});
});

function createService(opts: {
	trust: { enabled: boolean; trustedUris: string[] };
	env?: NodeJS.ProcessEnv;
	fetch?: typeof globalThis.fetch;
	githubToken?: string;
	resolveUserEmail?: (githubToken: string) => Promise<string | undefined>;
	collectBeforeTabFileReadCommands?: (workspaceFolder?: string | readonly string[]) => Promise<readonly { readonly command: string }[]>;
	allowBeforeTabFileRead?: (commands: unknown, input: unknown, runCommand: unknown, common: unknown) => Promise<boolean>;
	collectAfterTabFileEditCommands?: () => Promise<readonly { readonly command: string }[]>;
	runAfterTabFileEdit?: (commands: readonly (string | { readonly command: string })[], input: unknown, runCommand: unknown, common: unknown) => Promise<void>;
}): AgentHostTabCompletionService {
	const configurationService = {
		getRootValue(_schema: unknown, key: string) {
			if (key === AgentHostWorkspaceTrustConfigKey) {
				return opts.trust;
			}
			if (key === AgentHostCodebaseIndexGlobalIgnoreConfigKey) {
				return [];
			}
			return undefined;
		},
	};
	const authenticationService = {
		getAuthToken: () => opts.githubToken,
	};
	const copilotApiService = {
		utilityChatCompletion: async () => {
			throw new Error('unexpected utility call');
		},
		resolveUserEmail: opts.resolveUserEmail,
	};
	return new AgentHostTabCompletionService(
		configurationService as never,
		authenticationService as never,
		copilotApiService as never,
		new NullLogService(),
		opts.fetch ?? (async () => new Response('{}', { status: 500 })),
		opts.env ?? {},
		opts.collectBeforeTabFileReadCommands ?? (async () => []),
		opts.allowBeforeTabFileRead ?? (async () => true),
		opts.collectAfterTabFileEditCommands ?? (async () => []),
		opts.runAfterTabFileEdit ?? (async () => { }),
	);
}
