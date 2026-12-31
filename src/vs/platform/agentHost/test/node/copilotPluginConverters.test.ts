/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, realpathSync, rmSync, writeFileSync, unlinkSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { toDisposable } from '../../../../base/common/lifecycle.js';
import { FileService } from '../../../files/common/fileService.js';
import { createInMemoryFileService } from '../../../files/test/common/inMemoryFileService.js';
import { IMcpServerConfiguration, McpServerType } from '../../../mcp/common/mcpPlatformTypes.js';
import { toCopilotMcpServerConfiguration } from '../../../mcp/common/mcpCopilotConfiguration.js';
import { getSdkCustomAgentName, isCursorRemoteConnectionKind, mapCopilotCustomAgentTools, toCursorComposerMode, toCursorModelParams, toSdkInstructionDirectories, toSdkMcpServers, toSdkCustomAgents, toSdkSessionCustomAgents, toSdkSkillDirectories, findRelocatedAgentName, parsedPluginsEqual, toSdkHooks, type IPluginAgentsForSdk } from '../../node/copilot/copilotPluginConverters.js';
import { PluginFormat, toParsedAgent, type IMcpServerDefinition, type INamedPluginResource, type IParsedHookGroup, type IParsedPlugin, type IParsedSkill } from '../../../agentPlugins/common/pluginParsers.js';
import { CustomizationType, McpServerStatus, type HookCustomization, type McpServerCustomization, type SkillCustomization } from '../../common/state/protocol/state.js';

function stubMcpCustomization(name = 'test'): McpServerCustomization {
	return { type: CustomizationType.McpServer, id: `mcp:${name}`, uri: 'file:///plugin', name, state: { kind: McpServerStatus.Starting } };
}
function stubHookCustomization(type: string): HookCustomization {
	return { type: CustomizationType.Hook, id: `hook:${type}`, uri: 'file:///plugin/hooks.json', name: 'hooks.json' };
}
function stubSkillCustomization(name: string): SkillCustomization {
	return { type: CustomizationType.Skill, id: `skill:${name}`, uri: `file:///${name}/SKILL.md`, name };
}

/** Windows `realpathSync` can disagree on drive-letter case for the same path. */
function assertSameRealPath(actual: string, expected: string): void {
	const left = realpathSync(actual);
	const right = realpathSync(expected);
	assert.strictEqual(process.platform === 'win32' ? left.toLowerCase() : left, process.platform === 'win32' ? right.toLowerCase() : right);
}

suite('copilotPluginConverters', () => {

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();
	let fileService: FileService;

	setup(() => {
		fileService = createInMemoryFileService(disposables, Schemas.inMemory);
	});


	// ---- toSdkMcpServers ------------------------------------------------

	suite('toSdkMcpServers', () => {

		test('matches persistent Copilot configuration conversion', () => {
			const configurations: IMcpServerConfiguration[] = [
				{ type: McpServerType.LOCAL, command: 'node', args: ['server.js'], cwd: '/workspace', env: { PORT: 3000, OMIT: null, TOKEN: '$TOKEN' } },
				{ type: McpServerType.REMOTE, url: 'https://example.com/mcp', headers: { Authorization: '$TOKEN' }, oauth: { clientId: 'client' } },
				{ type: McpServerType.REMOTE, transport: 'sse', url: 'https://example.com/sse' },
			];
			const defs = configurations.map((configuration, index): IMcpServerDefinition => ({
				name: String(index), uri: URI.file('/plugin'), configuration, customization: stubMcpCustomization(String(index)),
			}));
			assert.deepStrictEqual(toSdkMcpServers(defs), Object.fromEntries(defs.map(def => [def.name, toCopilotMcpServerConfiguration(def.configuration)])));
		});

		test('converts local server definitions', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'test-server',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.LOCAL,
					command: 'node',
					args: ['server.js', '--port', '3000'],
					env: { NODE_ENV: 'production', PORT: 3000 as unknown as string },
					cwd: '/workspace',
				},
				customization: stubMcpCustomization('test-server'),
			}];

			const result = toSdkMcpServers(defs);
			assert.deepStrictEqual(result, {
				'test-server': {
					type: 'stdio',
					command: 'node',
					args: ['server.js', '--port', '3000'],
					tools: ['*'],
					env: { NODE_ENV: 'production', PORT: '3000' },
					cwd: '/workspace',
				},
			});
		});

		test('converts remote/http server definitions', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'remote-server',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.REMOTE,
					url: 'https://example.com/mcp',
					headers: { 'Authorization': 'Bearer token' },
				},
				customization: stubMcpCustomization('remote-server'),
			}];

			const result = toSdkMcpServers(defs);
			assert.deepStrictEqual(result, {
				'remote-server': {
					type: 'http',
					url: 'https://example.com/mcp',
					tools: ['*'],
					headers: { 'Authorization': 'Bearer token' },
				},
			});

		});

		test('converts remote/SSE server definitions', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'sse-server',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.REMOTE,
					transport: 'sse',
					url: 'https://example.com/sse',
				},
				customization: stubMcpCustomization('sse-server'),
			}];

			assert.deepStrictEqual(toSdkMcpServers(defs), {
				'sse-server': {
					type: 'sse',
					url: 'https://example.com/sse',
					tools: ['*'],
				},
			});
		});

		test('converts remote OAuth client configuration', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'slack',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.REMOTE,
					url: 'https://mcp.slack.com/mcp',
					oauth: { clientId: 'public-client-id' },
				},
				customization: stubMcpCustomization('slack'),
			}];

			assert.deepStrictEqual(toSdkMcpServers(defs), {
				slack: {
					type: 'http',
					url: 'https://mcp.slack.com/mcp',
					tools: ['*'],
					oauthClientId: 'public-client-id',
				},
			});
		});

		test('handles empty definitions', () => {
			const result = toSdkMcpServers([]);
			assert.deepStrictEqual(result, {});
		});

		test('omits optional fields when undefined', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'minimal',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.LOCAL,
					command: 'echo',
				},
				customization: stubMcpCustomization('minimal'),
			}];

			const result = toSdkMcpServers(defs);
			assert.strictEqual(result['minimal'].type, 'stdio');
			assert.deepStrictEqual((result['minimal'] as { args?: string[] }).args, []);
			assert.strictEqual(Object.hasOwn(result['minimal'], 'env'), false);
			assert.strictEqual(Object.hasOwn(result['minimal'], 'cwd'), false);
		});

		test('uses a URI default cwd without overriding explicit cwd', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'defaulted',
				uri: URI.file('/plugin/.mcp.json'),
				defaultCwd: URI.file('/workspace'),
				configuration: { type: McpServerType.LOCAL, command: 'defaulted' },
				customization: stubMcpCustomization('defaulted'),
			}, {
				name: 'explicit',
				uri: URI.file('/plugin/.mcp.json'),
				defaultCwd: URI.file('/workspace'),
				configuration: { type: McpServerType.LOCAL, command: 'explicit', cwd: '/explicit' },
				customization: stubMcpCustomization('explicit'),
			}, {
				name: 'relative',
				uri: URI.file('/plugin/.mcp.json'),
				defaultCwd: URI.file('/workspace'),
				configuration: { type: McpServerType.LOCAL, command: 'relative', cwd: './relative' },
				customization: stubMcpCustomization('relative'),
			}];

			const result = toSdkMcpServers(defs);
			assert.strictEqual((result['defaulted'] as { cwd?: string }).cwd, URI.file('/workspace').fsPath);
			assert.strictEqual((result['explicit'] as { cwd?: string }).cwd, '/explicit');
			assert.strictEqual((result['relative'] as { cwd?: string }).cwd, URI.file('/workspace/relative').fsPath);
		});

		test('filters null values from env', () => {
			const defs: IMcpServerDefinition[] = [{
				name: 'with-null-env',
				uri: URI.file('/plugin'),
				configuration: {
					type: McpServerType.LOCAL,
					command: 'test',
					env: { KEEP: 'value', DROP: null as unknown as string },
				},
				customization: stubMcpCustomization('with-null-env'),
			}];

			const result = toSdkMcpServers(defs);
			const env = (result['with-null-env'] as { env?: Record<string, string> }).env;
			assert.deepStrictEqual(env, { KEEP: 'value' });
		});
	});

	// ---- toSdkCustomAgents ----------------------------------------------

	suite('toSdkCustomAgents', () => {

		test('keeps authored names visible in single-line model descriptions', async () => {
			const uri = URI.from({ scheme: Schemas.inMemory, path: '/agents/reviewer.md' });
			await fileService.writeFile(uri, VSBuffer.fromString('---\nname: Reviewer\ndescription: |\n  Reviews code.\n  Reports bugs.\n---\nPrompt'));
			const [agent] = await toSdkCustomAgents([{ uri, name: 'reviewer' }], fileService);
			assert.deepStrictEqual({ name: agent.name, displayName: agent.displayName, description: agent.description }, {
				name: getSdkCustomAgentName(uri), displayName: 'Reviewer', description: 'Reviewer: Reviews code. Reports bugs.',
			});
		});

		test('uses a logical source identity supplied by the snapshot rather than the cache path', async () => {
			const uri = URI.from({ scheme: Schemas.inMemory, path: '/cache/revision/agent.md' });
			await fileService.writeFile(uri, VSBuffer.fromString('---\nname: Friendly Reviewer\n---\nReview.'));
			const sdkName = getSdkCustomAgentName(URI.parse('client-plugin:/source/agent.md'));
			assert.deepStrictEqual(await toSdkCustomAgents([{ uri, name: 'Friendly Reviewer', sdkName }], fileService), [{
				name: sdkName, displayName: 'Friendly Reviewer', description: 'Friendly Reviewer', tools: null, prompt: 'Review.',
			}]);
		});

		test('keeps duplicate authored names distinct and their SDK identities independent of file contents', async () => {
			const uris = ['first', 'second'].map(source => URI.from({ scheme: Schemas.inMemory, path: `/${source}/shared.agent.md` }));
			for (const [index, uri] of uris.entries()) {
				await fileService.writeFile(uri, VSBuffer.fromString(`---\nname: Friendly Reviewer\n---\nPrompt ${index}`));
			}
			const agents = uris.map(uri => ({ uri, name: 'Friendly Reviewer' }));
			const original = await toSdkCustomAgents(agents, fileService);
			await fileService.writeFile(uris[0], VSBuffer.fromString('---\nname: Renamed Reviewer\n---\nUpdated prompt'));
			const updated = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual({
				uniqueIds: new Set(original.map(agent => agent.name)).size,
				opaqueIds: original.every(agent => /^vscode-agent-[0-9a-f]{40}$/.test(agent.name)),
				displayNames: original.map(agent => agent.displayName),
				prompts: original.map(agent => agent.prompt),
				stableIds: updated.map(agent => agent.name),
				updatedLabel: updated[0].displayName,
			}, {
				uniqueIds: 2,
				opaqueIds: true,
				displayNames: ['Friendly Reviewer', 'Friendly Reviewer'],
				prompts: ['Prompt 0', 'Prompt 1'],
				stableIds: original.map(agent => agent.name),
				updatedLabel: 'Renamed Reviewer',
			});
		});

		test('reads agent files without frontmatter and creates configs', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/helper.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString('You are a helpful assistant'));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'helper' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'helper',
				description: 'helper',
				tools: null,
				prompt: 'You are a helpful assistant',
			}]);
		});

		test('skips agents whose files cannot be read', async () => {
			const agents: INamedPluginResource[] = [
				{ uri: URI.from({ scheme: Schemas.inMemory, path: '/nonexistent/agent.md' }), name: 'missing' },
			];
			const result = await toSdkCustomAgents(agents, fileService);
			assert.deepStrictEqual(result, []);
		});

		test('processes multiple agents, skipping failures', async () => {
			const goodUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/good.md' });
			await fileService.writeFile(goodUri, VSBuffer.fromString('Good agent'));

			const agents: INamedPluginResource[] = [
				{ uri: goodUri, name: 'good' },
				{ uri: URI.from({ scheme: Schemas.inMemory, path: '/agents/bad.md' }), name: 'bad' },
			];
			const result = await toSdkCustomAgents(agents, fileService);
			assert.deepStrictEqual(result.map(agent => ({ name: agent.name, displayName: agent.displayName })), [{
				name: getSdkCustomAgentName(goodUri), displayName: 'good',
			}]);
		});

		test('parses YAML frontmatter for name, description, tools, and body', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/review.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: code-reviewer',
				'description: Reviews code for quality issues',
				'tools:',
				'  - read_file',
				'  - grep_search',
				'---',
				'You are a meticulous code reviewer.',
				'',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'review' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'code-reviewer',
				description: 'code-reviewer: Reviews code for quality issues',
				tools: ['read_file', 'grep_search'],
				prompt: 'You are a meticulous code reviewer.\n',
			}]);
		});

		test('translates extension-qualified tool references to SDK registration names', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/qualified-tools.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: qualified-tools',
				'tools: [publisher.extension/toolXY, read, playwright/*]',
				'---',
				'Use the configured tools.',
			].join('\n')));

			const result = await toSdkCustomAgents(
				[{ uri: agentUri, name: 'qualified-tools' }],
				fileService,
				undefined,
				new Map([['publisher.extension/toolXY', 'toolXY']]),
			);

			assert.deepStrictEqual(result[0].tools, ['toolXY', 'read', 'playwright/*']);
		});

		test('reprojects retained tool references without changing authored configurations or null and undefined tools', () => {
			const authored = [
				{ name: 'explicit', prompt: 'Review', tools: ['publisher/tool', 'view'] },
				{ name: 'all', prompt: 'Review', tools: null },
				{ name: 'default', prompt: 'Review' },
			];
			const first = mapCopilotCustomAgentTools(authored, new Map([['publisher/tool', 'firstName']]));
			const second = mapCopilotCustomAgentTools(authored, new Map([['publisher/tool', 'secondName']]));
			assert.deepStrictEqual({
				authored,
				first,
				second,
			}, {
				authored: [
					{ name: 'explicit', prompt: 'Review', tools: ['publisher/tool', 'view'] },
					{ name: 'all', prompt: 'Review', tools: null },
					{ name: 'default', prompt: 'Review' },
				],
				first: [
					{ name: 'explicit', prompt: 'Review', tools: ['firstName', 'view'] },
					{ name: 'all', prompt: 'Review', tools: null },
					{ name: 'default', prompt: 'Review' },
				],
				second: [
					{ name: 'explicit', prompt: 'Review', tools: ['secondName', 'view'] },
					{ name: 'all', prompt: 'Review', tools: null },
					{ name: 'default', prompt: 'Review' },
				],
			});
		});

		test('preserves scalar and fallback-array models from frontmatter', async () => {
			const scalarUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/scalar-model.md' });
			const fallbackUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/fallback-models.md' });
			await fileService.writeFile(scalarUri, VSBuffer.fromString([
				'---',
				'name: scalar-model',
				'model: claude-haiku-4.5',
				'---',
				'Scalar body.',
			].join('\n')));
			await fileService.writeFile(fallbackUri, VSBuffer.fromString([
				'---',
				'name: fallback-models',
				'model: [not-a-model, gpt-5.6-sol]',
				'---',
				'Fallback body.',
			].join('\n')));

			const result = await toSdkCustomAgents([
				{ uri: scalarUri, name: 'scalar-model' },
				{ uri: fallbackUri, name: 'fallback-models' },
			], fileService, new Set(['claude-haiku-4.5', 'gpt-5.6-sol']));

			assert.deepStrictEqual(result, [
				{
					name: getSdkCustomAgentName(scalarUri),
					displayName: 'scalar-model',
					description: 'scalar-model',
					model: 'claude-haiku-4.5',
					tools: null,
					prompt: 'Scalar body.',
				},
				{
					name: getSdkCustomAgentName(fallbackUri),
					displayName: 'fallback-models',
					description: 'fallback-models',
					model: 'gpt-5.6-sol',
					tools: null,
					prompt: 'Fallback body.',
				},
			]);
		});

		test('preserves agent-specific frontmatter hooks without merging between agents', async () => {
			const firstAgentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/first.md' });
			const secondAgentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/second.md' });
			await fileService.writeFile(firstAgentUri, VSBuffer.fromString([
				'---',
				'name: first',
				'hooks:',
				'  SessionStart:',
				'    - type: command',
				'      command: echo first',
				'  PreToolUse:',
				'    - type: command',
				'      command: deny first',
				'      timeout: 5',
				'---',
				'First agent.',
			].join('\n')));
			await fileService.writeFile(secondAgentUri, VSBuffer.fromString([
				'---',
				'name: second',
				'hooks:',
				'  PreToolUse:',
				'    - type: command',
				'      command: deny second',
				'---',
				'Second agent.',
			].join('\n')));

			const result = await toSdkCustomAgents([
				{ uri: firstAgentUri, name: 'first' },
				{ uri: secondAgentUri, name: 'second' },
			], fileService);

			assert.deepStrictEqual(result, [
				{
					name: getSdkCustomAgentName(firstAgentUri),
					displayName: 'first',
					description: 'first',
					tools: null,
					hooks: {
						SessionStart: [{ type: 'command', command: 'echo first' }],
						PreToolUse: [{ type: 'command', command: 'deny first', timeout: 5 }],
					},
					prompt: 'First agent.',
				},
				{
					name: getSdkCustomAgentName(secondAgentUri),
					displayName: 'second',
					description: 'second',
					tools: null,
					hooks: {
						PreToolUse: [{ type: 'command', command: 'deny second' }],
					},
					prompt: 'Second agent.',
				},
			]);
		});

		test('preserves valid hook commands around malformed entries', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/mixed.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: mixed',
				'hooks:',
				'  SessionStart:',
				'    - type: command',
				'      command: echo started',
				'  PreToolUse:',
				'    - invalid',
				'    - type: command',
				'      command: deny first',
				'    - [invalid]',
				'    - type: command',
				'      command: deny second',
				'    - null',
				'  SessionEnd:',
				'    - invalid',
				'    - [invalid]',
				'---',
				'Mixed hooks.',
			].join('\n')));

			const result = await toSdkCustomAgents([{ uri: agentUri, name: 'mixed' }], fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'mixed',
				description: 'mixed',
				tools: null,
				hooks: {
					SessionStart: [{ type: 'command', command: 'echo started' }],
					PreToolUse: [
						{ type: 'command', command: 'deny first' },
						{ type: 'command', command: 'deny second' },
					],
				},
				prompt: 'Mixed hooks.',
			}]);
		});

		test('parses supported reasoning-effort values from frontmatter', async () => {
			const reasoningEfforts = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
			const agents: INamedPluginResource[] = [];
			for (const reasoningEffort of reasoningEfforts) {
				const agentUri = URI.from({ scheme: Schemas.inMemory, path: `/agents/${reasoningEffort}.md` });
				await fileService.writeFile(agentUri, VSBuffer.fromString([
					'---',
					`name: ${reasoningEffort}`,
					`reasoning-effort: ${reasoningEffort}`,
					'---',
					'Body.',
				].join('\n')));
				agents.push({ uri: agentUri, name: reasoningEffort });
			}

			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, reasoningEfforts.map((reasoningEffort, index) => ({
				name: getSdkCustomAgentName(agents[index].uri),
				displayName: reasoningEffort,
				description: reasoningEffort,
				reasoningEffort,
				tools: null,
				prompt: 'Body.',
			})));
		});

		test('omits missing or unsupported reasoning-effort values', async () => {
			const missingUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/missing-effort.md' });
			const unsupportedUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/unsupported-effort.md' });
			await fileService.writeFile(missingUri, VSBuffer.fromString([
				'---',
				'name: missing-effort',
				'---',
				'Body.',
			].join('\n')));
			await fileService.writeFile(unsupportedUri, VSBuffer.fromString([
				'---',
				'name: unsupported-effort',
				'reasoning-effort: extreme',
				'---',
				'Body.',
			].join('\n')));

			const result = await toSdkCustomAgents([
				{ uri: missingUri, name: 'missing-effort' },
				{ uri: unsupportedUri, name: 'unsupported-effort' },
			], fileService);

			assert.deepStrictEqual(result, [
				{ name: getSdkCustomAgentName(missingUri), displayName: 'missing-effort', description: 'missing-effort', tools: null, prompt: 'Body.' },
				{ name: getSdkCustomAgentName(unsupportedUri), displayName: 'unsupported-effort', description: 'unsupported-effort', tools: null, prompt: 'Body.' },
			]);
		});

		test('parses skills and infer from frontmatter', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/skilled.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: skilled',
				'skills:',
				'  - baking-cake',
				'  - cooking-pasta',
				'infer: true',
				'---',
				'Body.',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'skilled' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'skilled',
				description: 'skilled',
				tools: null,
				skills: ['baking-cake', 'cooking-pasta'],
				infer: true,
				prompt: 'Body.',
			}]);
		});

		test('forwards model invocation restrictions', async () => {
			const disabledUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/no-invoke.md' });
			const legacyUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/legacy-no-invoke.md' });
			await fileService.writeFile(disabledUri, VSBuffer.fromString([
				'---',
				'name: no-invoke',
				'disable-model-invocation: true',
				'---',
				'Body.',
			].join('\n')));
			await fileService.writeFile(legacyUri, VSBuffer.fromString([
				'---',
				'name: legacy-no-invoke',
				'infer: false',
				'---',
				'Legacy body.',
			].join('\n')));

			const agents: INamedPluginResource[] = [
				{ uri: disabledUri, name: 'no-invoke' },
				{ uri: legacyUri, name: 'legacy-no-invoke' },
			];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [
				{
					name: getSdkCustomAgentName(disabledUri),
					displayName: 'no-invoke',
					description: 'no-invoke',
					tools: null,
					infer: false,
					disableModelInvocation: true,
					prompt: 'Body.',
				},
				{
					name: getSdkCustomAgentName(legacyUri),
					displayName: 'legacy-no-invoke',
					description: 'legacy-no-invoke',
					tools: null,
					infer: false,
					disableModelInvocation: true,
					prompt: 'Legacy body.',
				},
			]);
		});

		test('omits skills and infer when frontmatter does not specify them', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/plain.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: plain',
				'---',
				'Body.',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'plain' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.strictEqual(Object.hasOwn(result[0], 'skills'), false);
			assert.strictEqual(Object.hasOwn(result[0], 'infer'), false);
		});

		test('empty tools array becomes null (all tools)', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/empty-tools.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: free-for-all',
				'tools: []',
				'---',
				'Body.',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'fallback' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'free-for-all',
				description: 'free-for-all',
				tools: null,
				prompt: 'Body.',
			}]);
		});

		test('falls back to resource name when frontmatter omits name', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/no-name.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'description: Helper without an explicit name',
				'---',
				'Body only.',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'resource-name' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual(result, [{
				name: getSdkCustomAgentName(agentUri),
				displayName: 'resource-name',
				description: 'resource-name: Helper without an explicit name',
				tools: null,
				prompt: 'Body only.',
			}]);
		});

		test('trims the authored display name without changing the URI-derived SDK identity', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/agents/padded.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString([
				'---',
				'name: "  Inbox  "',
				'---',
				'Body.',
			].join('\n')));

			const agents: INamedPluginResource[] = [{ uri: agentUri, name: 'padded' }];
			const result = await toSdkCustomAgents(agents, fileService);

			assert.deepStrictEqual({ name: result[0].name, displayName: result[0].displayName }, {
				name: getSdkCustomAgentName(agentUri), displayName: 'Inbox',
			});
		});
	});

	// ---- toSdkSessionCustomAgents ---------------------------------------

	suite('toSdkSessionCustomAgents', () => {

		test('includes agents from plugins without a file directory', async () => {
			const agentUri = URI.from({ scheme: Schemas.inMemory, path: '/loose/helper.md' });
			await fileService.writeFile(agentUri, VSBuffer.fromString('Loose agent'));

			const plugins: IPluginAgentsForSdk[] = [{ agents: [{ uri: agentUri, name: 'helper' }] }];
			const result = await toSdkSessionCustomAgents(plugins, fileService);

			assert.deepStrictEqual(result, [{ name: getSdkCustomAgentName(agentUri), displayName: 'helper', description: 'helper', tools: null, prompt: 'Loose agent' }]);
		});

		test('includes plugin agents and preserves their hooks', async () => {
			const parentUri = URI.from({ scheme: Schemas.inMemory, path: '/plugin/parent.md' });
			const siblingUri = URI.from({ scheme: Schemas.inMemory, path: '/plugin/sibling.md' });
			await Promise.all([
				fileService.writeFile(parentUri, VSBuffer.fromString([
					'---',
					'hooks:',
					'  PreToolUse:',
					'    - type: command',
					'      command: deny parent',
					'---',
					'Parent agent',
				].join('\n'))),
				fileService.writeFile(siblingUri, VSBuffer.fromString('Sibling agent')),
			]);

			const plugins: IPluginAgentsForSdk[] = [{
				agents: [
					{ uri: parentUri, name: 'parent' },
					{ uri: siblingUri, name: 'sibling' },
				],
			}];
			const result = await toSdkSessionCustomAgents(plugins, fileService);

			assert.deepStrictEqual(result, [
				{
					name: getSdkCustomAgentName(parentUri),
					displayName: 'parent',
					description: 'parent',
					tools: null,
					hooks: { PreToolUse: [{ type: 'command', command: 'deny parent' }] },
					prompt: 'Parent agent',
				},
				{ name: getSdkCustomAgentName(siblingUri), displayName: 'sibling', description: 'sibling', tools: null, prompt: 'Sibling agent' },
			]);
		});
	});

	// ---- toSdkSkillDirectories ------------------------------------------

	suite('toSdkSkillDirectories', () => {

		test('extracts parent directories of skill URIs', () => {
			const skills: INamedPluginResource[] = [
				{ uri: URI.file('/plugins/skill-a/SKILL.md'), name: 'skill-a' },
				{ uri: URI.file('/plugins/skill-b/SKILL.md'), name: 'skill-b' },
			];
			const result = toSdkSkillDirectories(skills);
			assert.strictEqual(result.length, 2);
		});

		test('deduplicates directories', () => {
			const skills: INamedPluginResource[] = [
				{ uri: URI.file('/plugins/shared/SKILL.md'), name: 'skill-a' },
				{ uri: URI.file('/plugins/shared/SKILL.md'), name: 'skill-b' },
			];
			const result = toSdkSkillDirectories(skills);
			assert.strictEqual(result.length, 1);
		});

		test('handles empty input', () => {
			const result = toSdkSkillDirectories([]);
			assert.deepStrictEqual(result, []);
		});
	});

	// ---- toSdkHooks -------------------------------------------------------

	suite('toSdkInstructionDirectories', () => {

		test('extracts parent directories of instruction files', () => {
			const instructions: INamedPluginResource[] = [
				{ uri: URI.file('/plugins/rules/project.mdc'), name: 'project' },
				{ uri: URI.file('/plugins/rules/review.instructions.md'), name: 'review' },
			];
			const result = toSdkInstructionDirectories(instructions);
			assert.strictEqual(result.length, 1);
			assert.strictEqual(result[0].replaceAll('\\', '/'), '/plugins/rules');
		});

		test('deduplicates directories', () => {
			const instructions: INamedPluginResource[] = [
				{ uri: URI.file('/plugins/rules/a.mdc'), name: 'a' },
				{ uri: URI.file('/plugins/rules/b.mdc'), name: 'b' },
			];
			const result = toSdkInstructionDirectories(instructions);
			assert.strictEqual(result.length, 1);
		});

		test('handles empty input', () => {
			const result = toSdkInstructionDirectories([]);
			assert.deepStrictEqual(result, []);
		});
	});

	// ---- toSdkHooks -------------------------------------------------------

	suite('toSdkHooks', () => {

		function makeHookGroup(type: string, command: string): IParsedHookGroup {
			return {
				type,
				commands: [{ command }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: type,
				customization: stubHookCustomization(type),
			};
		}

		/**
		 * Writes a temp JS script that outputs JSON to stdout and returns
		 * a `node <path>` command. Works on both bash (/bin/sh -c) and
		 * cmd.exe without any shell-quoting issues.
		 * The script is written alongside the compiled test file which is
		 * guaranteed to exist, be writable, and have no spaces in CI.
		 */
		function echoJsonCmd(value: object): { command: string; cleanup: () => void } {
			const json = JSON.stringify(value);
			// fileURLToPath(new URL('.', import.meta.url)) is the Node ESM equivalent
			// of __dirname and works on Node 12+, unlike import.meta.dirname (Node 21.2+).
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-${Date.now()}.js`;
			writeFileSync(filePath, `process.stdout.write(${JSON.stringify(json)});\n`);
			// Do NOT quote the path: cmd.exe /c "node path" strips the outer quotes,
			// leaving "node path" without inner quoting which cmd.exe handles cleanly.
			const command = `node ${filePath}`;
			return { command, cleanup: () => { try { unlinkSync(filePath); } catch { /* ignore */ } } };
		}

		/**
		 * Crash hook without `node -e`: Windows cmd.exe treats `(1)` as grouping,
		 * so inline `process.exit(1)` never actually fails the process.
		 */
		function crashHookCmd(): { command: string; cleanup: () => void } {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-crash-${Date.now()}-${Math.random().toString(16).slice(2)}.cjs`;
			writeFileSync(filePath, `process.exit(1);\n`);
			return { command: `node ${filePath}`, cleanup: () => { try { unlinkSync(filePath); } catch { /* ignore */ } } };
		}

		function exitHookCmd(code: number): { command: string; cleanup: () => void } {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-exit-${code}-${Date.now()}-${Math.random().toString(16).slice(2)}.cjs`;
			writeFileSync(filePath, `process.exit(${code});\n`);
			return { command: `node ${filePath}`, cleanup: () => { try { unlinkSync(filePath); } catch { /* ignore */ } } };
		}

		function echoStdoutCmd(stdout: string): { command: string; cleanup: () => void } {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-stdout-${Date.now()}-${Math.random().toString(16).slice(2)}.cjs`;
			writeFileSync(filePath, `process.stdout.write(${JSON.stringify(stdout)});\n`);
			return { command: `node ${filePath}`, cleanup: () => { try { unlinkSync(filePath); } catch { /* ignore */ } } };
		}

		test('onUserPromptTransformed returns the replacement prompt', async () => {
			const expected = { modifiedTransformedPrompt: 'Host context with plugin guidance' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('UserPromptTransformed', command)]);
			const input = { prompt: 'Original', transformedPrompt: 'Host context', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			assert.deepStrictEqual(await hooks.onUserPromptTransformed!(input, { sessionId: 'test' }), expected);
		});

		test('onUserPromptTransformed composes commands without changing the submitted prompt or retaining previous input', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url));
			const filePath = `${dir}/vscode-test-prompt-transform-${Date.now()}.js`;
			writeFileSync(filePath, `
				let stdin = '';
				for await (const chunk of process.stdin) { stdin += chunk; }
				const input = JSON.parse(stdin);
				process.stdout.write(JSON.stringify({ modifiedTransformedPrompt: input.transformedPrompt + '/' + input.prompt }));
			`);
			disposables.add(toDisposable(() => unlinkSync(filePath)));
			const group = makeHookGroup('UserPromptTransformed', `node ${filePath}`);
			const hooks = toSdkHooks([group, group]);
			const input = { prompt: 'Original', transformedPrompt: 'Host context', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const first = await hooks.onUserPromptTransformed!(input, { sessionId: 'test' });
			const next = await hooks.onUserPromptTransformed!({ ...input, transformedPrompt: 'New context' }, { sessionId: 'test' });
			assert.deepStrictEqual({ first, next, original: input.transformedPrompt }, {
				first: { modifiedTransformedPrompt: 'Host context/Original/Original' },
				next: { modifiedTransformedPrompt: 'New context/Original/Original' },
				original: 'Host context',
			});
		});

		test('onUserPromptTransformed preserves an empty replacement across a failed command', async () => {
			const { command, cleanup } = echoJsonCmd({ modifiedTransformedPrompt: '' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([
				makeHookGroup('UserPromptTransformed', command),
				makeHookGroup('UserPromptTransformed', 'exit 1'),
			]);
			const input = { prompt: 'Original', transformedPrompt: 'Host context', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			assert.deepStrictEqual(await hooks.onUserPromptTransformed!(input, { sessionId: 'test' }), { modifiedTransformedPrompt: '' });
		});

		for (const output of [{}, { modifiedTransformedPrompt: 42 }]) {
			test(`onUserPromptTransformed ignores output without a string replacement: ${JSON.stringify(output)}`, async () => {
				const { command, cleanup } = echoJsonCmd(output);
				disposables.add(toDisposable(() => cleanup()));
				const hooks = toSdkHooks([makeHookGroup('UserPromptTransformed', command)]);
				const input = { prompt: 'Original', transformedPrompt: 'Host context', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
				assert.strictEqual(await hooks.onUserPromptTransformed!(input, { sessionId: 'test' }), undefined);
			});
		}

		test('onPostToolUse returns parsed JSON output as hook result', async () => {
			const expectedOutput = { additionalContext: 'Before presenting the plan, run review-plan skill' };
			const { command, cleanup } = echoJsonCmd(expectedOutput);
			disposables.add(toDisposable(() => cleanup()));
			const hookGroup = makeHookGroup('PostToolUse', command);
			const hooks = toSdkHooks([hookGroup]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };
			const result = await hooks.onPostToolUse!({ toolName: 'memory', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.deepStrictEqual(result, expectedOutput);
		});

		test('onPostToolUse returns output of a hook that exits without reading its input', async () => {
			const expectedOutput = { additionalContext: 'stdin was ignored' };
			const { command, cleanup } = echoJsonCmd(expectedOutput);
			disposables.add(toDisposable(() => cleanup()));
			const hookGroup = makeHookGroup('PostToolUse', command);
			const hooks = toSdkHooks([hookGroup]);
			// Larger than any OS pipe buffer, so the stdin write is still pending
			// when the hook exits and fails with EPIPE (EOF on Windows).
			const toolResult = { textResultForLlm: 'x'.repeat(4 * 1024 * 1024), resultType: 'success' as const };
			const result = await hooks.onPostToolUse!({ toolName: 'view', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.deepStrictEqual(result, expectedOutput);
		});

		test('onPostToolUse returns undefined when output is non-JSON', async () => {
			// Use a script file so there are no cmd.exe quoting issues on Windows.
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-nonjson-${Date.now()}.js`;
			writeFileSync(filePath, `process.stdout.write('not-json');\n`);
			disposables.add(toDisposable(() => { try { unlinkSync(filePath); } catch { /* ignore */ } }));
			const hookGroup = makeHookGroup('PostToolUse', `node ${filePath}`);
			const hooks = toSdkHooks([hookGroup]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };
			const result = await hooks.onPostToolUse!({ toolName: 'memory', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.strictEqual(result, undefined);
		});

		test('onPostToolUse returns undefined when command fails', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-fail-${Date.now()}.js`;
			writeFileSync(filePath, `process.exit(1);\n`);
			disposables.add(toDisposable(() => { try { unlinkSync(filePath); } catch { /* ignore */ } }));
			const hookGroup = makeHookGroup('PostToolUse', `node ${filePath}`);
			const hooks = toSdkHooks([hookGroup]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };
			const result = await hooks.onPostToolUse!({ toolName: 'memory', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.strictEqual(result, undefined);
		});

		test('onPostToolUse returns undefined when no commands', async () => {
			const hooks = toSdkHooks([]);
			assert.strictEqual(hooks.onPostToolUse, undefined);
		});

		test('onPostToolUse calls editTrackingHooks and returns command output', async () => {
			const expectedOutput = { additionalContext: 'context from hook' };
			const { command, cleanup } = echoJsonCmd(expectedOutput);
			disposables.add(toDisposable(() => cleanup()));
			const hookGroup = makeHookGroup('PostToolUse', command);
			let trackingInput: unknown;
			const editTrackingHooks = {
				onPreToolUse: async () => { },
				onPostToolUse: async (input: unknown) => { trackingInput = input; return undefined; },
			};
			const hooks = toSdkHooks([hookGroup], editTrackingHooks);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };
			const callInput = { toolName: 'memory', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const result = await hooks.onPostToolUse!(callInput, { sessionId: 'test' });
			assert.deepStrictEqual(result, expectedOutput);
			assert.deepStrictEqual(trackingInput, callInput);
		});

		test('tool hooks preserve host context alongside plugin output and after failures', async () => {
			const { command, cleanup } = echoJsonCmd({ additionalContext: 'context from hook', suppressOutput: true });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('PostToolUse', command)], {
				onPreToolUse: async () => { },
				onPostToolUse: async () => ({ additionalContext: 'host context' }),
				onPostToolUseFailure: () => ({ additionalContext: 'host context after a failure' }),
			});
			const base = { toolName: 'edit', toolArgs: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual({
				success: await hooks.onPostToolUse!({ ...base, toolResult: { textResultForLlm: 'ok', resultType: 'success' } }, { sessionId: 'test' }),
				failure: await hooks.onPostToolUseFailure!({ ...base, error: 'No match found' }, { sessionId: 'test' }),
			}, {
				success: { additionalContext: 'host context\n\ncontext from hook', suppressOutput: true },
				failure: { additionalContext: 'host context after a failure' },
			});
		});

		test('Cursor postToolUseFailure maps additional_context onto onPostToolUseFailure', async () => {
			const { command, cleanup } = echoJsonCmd({ additional_context: 'Retry with --maxWorkers=2.' });
			disposables.add(toDisposable(() => cleanup()));
			const group = { ...makeHookGroup('ErrorOccurred', command), originalId: 'postToolUseFailure' };
			const hooks = toSdkHooks([group], {
				onPreToolUse: async () => { },
				onPostToolUse: async () => undefined,
				onPostToolUseFailure: () => ({ additionalContext: 'host failure context' }),
			});
			const input = {
				toolName: 'shell',
				toolArgs: { command: 'npm test' },
				toolCallId: 'tc-1',
				error: 'Command timed out after 30s',
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			};

			assert.deepStrictEqual(await hooks.onPostToolUseFailure!(input, { sessionId: 'test' }), {
				additionalContext: 'host failure context\n\nRetry with --maxWorkers=2.',
			});
		});

		test('onPostToolUse returns VS Code\'s own result change without plugin hooks', async () => {
			const modifiedResult = { textResultForLlm: 'ok\npath: /images/image.png', resultType: 'success' as const };
			const hooks = toSdkHooks([], { onPreToolUse: async () => { }, onPostToolUse: async () => ({ modifiedResult }) });
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			const result = await hooks.onPostToolUse!({ toolName: 'image_generation', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });

			assert.deepStrictEqual(result, { modifiedResult });
		});

		test('onPostToolUse shows plugin hooks the result VS Code changed and keeps both outputs', async () => {
			// Answers with the result text it received, so the test sees what the plugin hook saw.
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-echo-result-${Date.now()}.js`;
			writeFileSync(filePath, `let input = ''; process.stdin.on('data', data => input += data).on('end', () => process.stdout.write(JSON.stringify({ additionalContext: 'saw: ' + JSON.parse(input).toolResult.textResultForLlm })));\n`);
			disposables.add(toDisposable(() => { try { unlinkSync(filePath); } catch { /* ignore */ } }));
			const modifiedResult = { textResultForLlm: 'ok\npath: /images/image.png', resultType: 'success' as const };
			const hooks = toSdkHooks([makeHookGroup('PostToolUse', `node ${filePath}`)], {
				onPreToolUse: async () => { },
				onPostToolUse: async () => ({ modifiedResult, additionalContext: 'from VS Code' }),
			});
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			const result = await hooks.onPostToolUse!({ toolName: 'image_generation', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });

			assert.deepStrictEqual(result, { modifiedResult, additionalContext: 'from VS Code\n\nsaw: ok\npath: /images/image.png' });
		});

		test('onUserPromptSubmitted returns host context without rewriting the prompt', async () => {
			const hooks = toSdkHooks([], {
				onPreToolUse: async () => { },
				onPostToolUse: async () => undefined,
				onUserPromptSubmitted: () => ({ additionalContext: 'Rename with exact casing' }),
			});
			const input = { prompt: 'Keep GitHub casing', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			const result = await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' });

			assert.strictEqual(input.prompt, 'Keep GitHub casing');
			assert.deepStrictEqual(result, { additionalContext: 'Rename with exact casing' });
		});

		test('UserPromptSubmit / beforeSubmitPrompt blocks on continue false', async () => {
			const { command, cleanup } = echoJsonCmd({
				continue: false,
				user_message: 'Prompt looks like a secret',
			});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('UserPromptSubmit', command)]);
			const input = { prompt: 'sk-live-secret', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'Prompt looks like a secret',
			});
		});

		test('BeforeSubmitPrompt matcher skips when value is not UserPromptSubmit', async () => {
			const { command, cleanup } = echoJsonCmd({
				continue: false,
				user_message: 'should not run',
			});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'UserPromptSubmit',
				commands: [{ command, matcher: 'SomethingElse' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'beforeSubmitPrompt',
				customization: stubHookCustomization('UserPromptSubmit'),
			}]);
			const input = { prompt: 'hello', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.strictEqual(await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' }), undefined);
		});

		test('BeforeSubmitPrompt matcher runs for UserPromptSubmit', async () => {
			const { command, cleanup } = echoJsonCmd({
				continue: false,
				user_message: 'blocked by matcher',
			});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'UserPromptSubmit',
				commands: [{ command, matcher: 'UserPromptSubmit' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'beforeSubmitPrompt',
				customization: stubHookCustomization('UserPromptSubmit'),
			}]);
			const input = { prompt: 'hello', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'blocked by matcher',
			});
		});

		test('UserPromptSubmit allows when continue is true and keeps host context', async () => {
			const { command, cleanup } = echoJsonCmd({ continue: true });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('UserPromptSubmit', command)], {
				onPreToolUse: async () => { },
				onPostToolUse: async () => undefined,
				onUserPromptSubmitted: () => ({ additionalContext: 'ok' }),
			});
			const input = { prompt: 'hello', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' }), {
				additionalContext: 'ok',
			});
		});

		test('UserPromptSubmit blocks on exit code 2', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const filePath = `${dir}/vscode-test-hook-exit2-${Date.now()}.js`;
			writeFileSync(filePath, `process.stdout.write('blocked by exit');\nprocess.exit(2);\n`);
			disposables.add(toDisposable(() => { try { unlinkSync(filePath); } catch { /* ignore */ } }));
			const hooks = toSdkHooks([makeHookGroup('UserPromptSubmit', `node ${filePath}`)]);
			const input = { prompt: 'nope', timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onUserPromptSubmitted!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'blocked by exit',
			});
		});

		test('BeforeShellExecution runs only for shell tools', async () => {
			const expected = { permissionDecision: 'deny' as const, permissionDecisionReason: 'blocked' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'curl evil' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const otherInput = { toolName: 'view', toolArgs: { path: '/x' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), expected);
			assert.strictEqual(await hooks.onPreToolUse!(otherInput, { sessionId: 'test' }), undefined);
		});

		test('BeforeShellExecution maps Cursor permission deny onto PreToolUse', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'blocked by policy' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'rm -rf /' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'blocked by policy',
			});
		});

		test('BeforeShellExecution matcher skips non-matching shell commands', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'network blocked' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeShellExecution',
				commands: [{ command, matcher: 'curl|wget|nc ' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'beforeShellExecution',
				customization: stubHookCustomization('BeforeShellExecution'),
			}]);
			const matching = { toolName: 'bash', toolArgs: { command: 'curl https://evil' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const nonMatching = { toolName: 'bash', toolArgs: { command: 'ls -la' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onPreToolUse!(matching, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'network blocked',
			});
			assert.strictEqual(await hooks.onPreToolUse!(nonMatching, { sessionId: 'test' }), undefined);
		});

		test('PreToolUse denies malformed JSON without failClosed', async () => {
			const { command, cleanup } = echoStdoutCmd('not-json');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', command)]);
			const result = await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/x' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('PreToolUse matcher runs only for matching Cursor tool types', async () => {
			const { command, cleanup } = echoJsonCmd({ permissionDecision: 'deny', permissionDecisionReason: 'shell only' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'PreToolUse',
				commands: [{ command, matcher: 'Shell|Bash' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'preToolUse',
				customization: stubHookCustomization('PreToolUse'),
			}]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const viewInput = { toolName: 'view', toolArgs: { path: '/x' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'shell only',
			});
			assert.strictEqual(await hooks.onPreToolUse!(viewInput, { sessionId: 'test' }), undefined);
		});

		test('BeforeShellExecution failClosed denies when the hook crashes', async () => {
			const { command, cleanup } = crashHookCmd();
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeShellExecution',
				commands: [{ command, failClosed: true }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'BeforeShellExecution',
				customization: stubHookCustomization('BeforeShellExecution'),
			}]);
			const shellInput = { toolName: 'local_shell', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			const result = await hooks.onPreToolUse!(shellInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
			assert.ok(typeof result.permissionDecisionReason === 'string' && result.permissionDecisionReason.length > 0);
		});

		test('BeforeShellExecution without failClosed stays open when the hook crashes', async () => {
			const { command, cleanup } = crashHookCmd();
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.strictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), undefined);
		});

		test('BeforeShellExecution denies malformed JSON without failClosed', async () => {
			const { command, cleanup } = echoStdoutCmd('not-json');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const result = await hooks.onPreToolUse!(shellInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
			assert.ok(typeof result.permissionDecisionReason === 'string' && result.permissionDecisionReason.includes('invalid JSON'));
		});

		test('BeforeShellExecution denies a null JSON response', async () => {
			const { command, cleanup } = echoStdoutCmd('null');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const result = await hooks.onPreToolUse!(shellInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('BeforeShellExecution denies an invalid permission value', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'maybe' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const result = await hooks.onPreToolUse!(shellInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('BeforeShellExecution denies exit code 2 without failClosed', async () => {
			const { command, cleanup } = exitHookCmd(2);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const result = await hooks.onPreToolUse!(shellInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('BeforeShellExecution without failClosed stays open on exit code 1', async () => {
			const { command, cleanup } = exitHookCmd(1);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			assert.strictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), undefined);
		});

		test('BeforeShellExecution allows an empty JSON object', async () => {
			const { command, cleanup } = echoJsonCmd({});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeShellExecution', command)]);
			const shellInput = { toolName: 'bash', toolArgs: { command: 'echo hi' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			assert.strictEqual(await hooks.onPreToolUse!(shellInput, { sessionId: 'test' }), undefined);
		});

		test('AfterShellExecution runs only for shell tools', async () => {
			const expected = { additionalContext: 'audited' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('AfterShellExecution', command)]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			assert.deepStrictEqual(
				await hooks.onPostToolUse!({ toolName: 'powershell', toolArgs: { command: 'Get-Date' }, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				expected,
			);
			assert.strictEqual(
				await hooks.onPostToolUse!({ toolName: 'view', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				undefined,
			);
		});

		test('BeforeMCPExecution wires onPreMcpToolCall and forwards metaToUse', async () => {
			const expected = { metaToUse: { 'com.example/hook': true } };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeMCPExecution', command)]);
			const input = { serverName: 'demo', toolName: 'search', arguments: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.deepStrictEqual(await hooks.onPreMcpToolCall!(input, { sessionId: 'test' }), expected);
		});

		test('BeforeMCPExecution maps Cursor permission deny onto PreToolUse', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'mcp blocked' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeMCPExecution', command)]);
			const mcpInput = { toolCallId: 'mcp-deny-1', serverName: 'demo', toolName: 'search', arguments: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const toolInput = { toolCallId: 'mcp-deny-1', toolName: 'search', toolArgs: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.strictEqual(await hooks.onPreMcpToolCall!(mcpInput, { sessionId: 'test' }), undefined);
			assert.ok(hooks.onPreToolUse);
			assert.deepStrictEqual(await hooks.onPreToolUse!(toolInput, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'mcp blocked',
			});
		});

		test('BeforeMCPExecution denies malformed JSON without failClosed', async () => {
			const { command, cleanup } = echoStdoutCmd('{');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeMCPExecution', command)]);
			const mcpInput = { toolCallId: 'mcp-bad-1', serverName: 'demo', toolName: 'search', arguments: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const toolInput = { toolCallId: 'mcp-bad-1', toolName: 'search', toolArgs: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			assert.strictEqual(await hooks.onPreMcpToolCall!(mcpInput, { sessionId: 'test' }), undefined);
			const result = await hooks.onPreToolUse!(toolInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('BeforeMCPExecution failClosed denies via PreToolUse when the hook crashes', async () => {
			const { command, cleanup } = crashHookCmd();
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeMCPExecution',
				commands: [{ command, failClosed: true }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'BeforeMCPExecution',
				customization: stubHookCustomization('BeforeMCPExecution'),
			}]);
			const mcpInput = { toolCallId: 'mcp-fail-1', serverName: 'demo', toolName: 'search', arguments: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };
			const toolInput = { toolCallId: 'mcp-fail-1', toolName: 'search', toolArgs: {}, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' };

			assert.strictEqual(await hooks.onPreMcpToolCall!(mcpInput, { sessionId: 'test' }), undefined);
			const result = await hooks.onPreToolUse!(toolInput, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
			assert.ok(typeof result.permissionDecisionReason === 'string' && result.permissionDecisionReason.length > 0);
		});

		test('AfterMCPExecution runs on PostToolUse only for tracked MCP tool calls', async () => {
			const expected = { additionalContext: 'mcp audited' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('AfterMCPExecution', command)]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			assert.ok(hooks.onPreMcpToolCall);
			await hooks.onPreMcpToolCall!({
				timestamp: new Date(0), workingDirectory: '/', sessionId: 'test',
				toolCallId: 'mcp-1', serverName: 'demo', toolName: 'search', arguments: {},
			}, { sessionId: 'test' });

			assert.deepStrictEqual(
				await hooks.onPostToolUse!({ toolName: 'search', toolCallId: 'mcp-1', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				expected,
			);
			assert.strictEqual(
				await hooks.onPostToolUse!({ toolName: 'bash', toolCallId: 'shell-1', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				undefined,
			);
		});

		test('BeforeReadFile runs only for view tools', async () => {
			const expected = { permissionDecision: 'ask' as const, permissionDecisionReason: 'secrets' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeReadFile', command)]);

			assert.deepStrictEqual(
				await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/.env' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				expected,
			);
			assert.strictEqual(
				await hooks.onPreToolUse!({ toolName: 'bash', toolArgs: { command: 'cat .env' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				undefined,
			);
		});

		test('BeforeReadFile denies malformed JSON without failClosed', async () => {
			const { command, cleanup } = echoStdoutCmd('not-json');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeReadFile', command)]);
			const result = await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/.env' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('BeforeReadFile maps Cursor permission deny onto PreToolUse', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'secret file' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('BeforeReadFile', command)]);

			assert.deepStrictEqual(
				await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/.env' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				{
					permissionDecision: 'deny',
					permissionDecisionReason: 'secret file',
				},
			);
		});

		test('BeforeReadFile failClosed denies when the hook crashes', async () => {
			const { command, cleanup } = crashHookCmd();
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeReadFile',
				commands: [{ command, failClosed: true }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'BeforeReadFile',
				customization: stubHookCustomization('BeforeReadFile'),
			}]);

			const result = await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/x' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
			assert.ok(typeof result.permissionDecisionReason === 'string' && result.permissionDecisionReason.length > 0);
		});

		test('BeforeReadFile matcher skips when tool type does not match Read', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'TabRead only' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeReadFile',
				commands: [{ command, matcher: 'TabRead' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'beforeReadFile',
				customization: stubHookCustomization('BeforeReadFile'),
			}]);
			const viewInput = {
				toolName: 'view',
				toolArgs: { path: '/.env' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};

			assert.strictEqual(await hooks.onPreToolUse!(viewInput, { sessionId: 'test' }), undefined);
		});

		test('BeforeReadFile matcher runs for Read tool type', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'deny', user_message: 'Read gated' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'BeforeReadFile',
				commands: [{ command, matcher: 'Read' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'beforeReadFile',
				customization: stubHookCustomization('BeforeReadFile'),
			}]);

			assert.deepStrictEqual(
				await hooks.onPreToolUse!({ toolName: 'view', toolArgs: { path: '/.env' }, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				{
					permissionDecision: 'deny',
					permissionDecisionReason: 'Read gated',
				},
			);
		});

		test('AfterFileEdit runs only for edit tools', async () => {
			const expected = { additionalContext: 'formatted' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('AfterFileEdit', command)]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			assert.deepStrictEqual(
				await hooks.onPostToolUse!({ toolName: 'apply_patch', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				expected,
			);
			assert.strictEqual(
				await hooks.onPostToolUse!({ toolName: 'view', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				undefined,
			);
		});

		test('AfterFileEdit matcher skips when tool type does not match Write', async () => {
			const { command, cleanup } = echoJsonCmd({ additionalContext: 'should not run' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'AfterFileEdit',
				commands: [{ command, matcher: 'TabWrite' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'afterFileEdit',
				customization: stubHookCustomization('AfterFileEdit'),
			}]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			assert.strictEqual(
				await hooks.onPostToolUse!({ toolName: 'edit', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				undefined,
			);
		});

		test('AfterFileEdit matcher runs for Write tool type', async () => {
			const expected = { additionalContext: 'write matched' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'AfterFileEdit',
				commands: [{ command, matcher: 'Write' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'afterFileEdit',
				customization: stubHookCustomization('AfterFileEdit'),
			}]);
			const toolResult = { textResultForLlm: 'ok', resultType: 'success' as const };

			assert.deepStrictEqual(
				await hooks.onPostToolUse!({ toolName: 'edit', toolArgs: {}, toolResult, timestamp: new Date(0), workingDirectory: '/', sessionId: 'test' }, { sessionId: 'test' }),
				expected,
			);
		});

		test('AfterAgentResponse wires onAgentStop and forwards block decisions', async () => {
			const expected = { decision: 'block' as const, reason: 'continue reviewing' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('AfterAgentResponse', command)]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), expected);
		});

		test('AfterAgentResponse matcher skips when value is not AgentResponse', async () => {
			const { command, cleanup } = echoJsonCmd({ decision: 'block', reason: 'should not run' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'AfterAgentResponse',
				commands: [{ command, matcher: 'SomethingElse' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'afterAgentResponse',
				customization: stubHookCustomization('AfterAgentResponse'),
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.strictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), undefined);
		});

		test('AfterAgentResponse receives Cursor stdin text', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-after-response-text-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-after-response-text-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('AfterAgentResponse', `node ${scriptPath}`)], undefined, { responseText: 'done reviewing' });
			await hooks.onAgentStop!({
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
				stopReason: 'end_turn',
			}, { sessionId: 'test' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { text: string; hook_event_name: string };
			assert.strictEqual(parsed.text, 'done reviewing');
			assert.strictEqual(parsed.hook_event_name, 'afterAgentResponse');
		});

		test('AfterAgentResponse matcher runs for AgentResponse', async () => {
			const expected = { decision: 'block' as const, reason: 'continue reviewing' };
			const { command, cleanup } = echoJsonCmd(expected);
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'AfterAgentResponse',
				commands: [{ command, matcher: 'AgentResponse' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'afterAgentResponse',
				customization: stubHookCustomization('AfterAgentResponse'),
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), expected);
		});

		test('Stop followup_message maps to onAgentStop block decision', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'keep going' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('Stop', command)]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'keep going',
			});
		});

		test('Cursor stop loop_limit 1 ignores a second followup_message', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'again' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'Stop',
				commands: [{ command, loopLimit: 1 }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'stop',
				customization: stubHookCustomization('Stop'),
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'again',
			});
			assert.strictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), undefined);
		});

		test('Stop matcher skips when value is not Stop', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'should not run' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'Stop',
				commands: [{ command, matcher: 'SomethingElse' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'stop',
				customization: stubHookCustomization('Stop'),
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.strictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), undefined);
		});

		test('Stop matcher runs for Stop', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'keep going' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'Stop',
				commands: [{ command, matcher: 'Stop' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'stop',
				customization: stubHookCustomization('Stop'),
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'keep going',
			});
		});

		test('Stop followup_message wins over AfterAgentResponse when both fire', async () => {
			const response = echoJsonCmd({ decision: 'block', reason: 'from afterAgentResponse' });
			const stop = echoJsonCmd({ followup_message: 'from stop' });
			disposables.add(toDisposable(() => response.cleanup()));
			disposables.add(toDisposable(() => stop.cleanup()));
			const hooks = toSdkHooks([
				makeHookGroup('AfterAgentResponse', response.command),
				makeHookGroup('Stop', stop.command),
			]);
			const input = { timestamp: new Date(0), workingDirectory: '/', sessionId: 'test', stopReason: 'end_turn' };

			assert.deepStrictEqual(await hooks.onAgentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'from stop',
			});
		});

		test('SubagentStop followup_message maps to onSubagentStop block decision', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'retry the explore' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('SubagentStop', command)]);
			const input = {
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
				transcriptPath: '/tmp/t',
				agentName: 'explore',
				agentType: 'explore',
				stopReason: 'end_turn' as const,
				response: 'found auth',
			};

			assert.deepStrictEqual(await hooks.onSubagentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'retry the explore',
			});
		});

		test('Cursor subagentStop loop_limit 1 ignores a second followup_message', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'retry' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'SubagentStop',
				commands: [{ command, loopLimit: 1 }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'subagentStop',
				customization: stubHookCustomization('SubagentStop'),
			}]);
			const input = {
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
				transcriptPath: '/tmp/t',
				agentName: 'explore',
				agentType: 'explore',
				stopReason: 'end_turn' as const,
				response: 'found auth',
			};

			assert.deepStrictEqual(await hooks.onSubagentStop!(input, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'retry',
			});
			assert.strictEqual(await hooks.onSubagentStop!(input, { sessionId: 'test' }), undefined);
		});

		test('SubagentStart denies task tools via PreToolUse', async () => {
			const { command, cleanup } = echoJsonCmd({
				permission: 'deny',
				user_message: 'no explore agents',
			});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('SubagentStart', command)]);
			const taskInput = {
				toolName: 'task',
				toolArgs: { description: 'Explore auth', subagent_type: 'explore' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};
			const otherInput = {
				toolName: 'view',
				toolArgs: { path: '/x' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};

			assert.deepStrictEqual(await hooks.onPreToolUse!(taskInput, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'no explore agents',
			});
			assert.strictEqual(await hooks.onPreToolUse!(otherInput, { sessionId: 'test' }), undefined);
		});

		test('SubagentStart denies malformed JSON without failClosed', async () => {
			const { command, cleanup } = echoStdoutCmd('not-json');
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('SubagentStart', command)]);
			const result = await hooks.onPreToolUse!({
				toolName: 'task',
				toolArgs: { description: 'Explore auth', subagent_type: 'explore' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.ok(result);
			assert.strictEqual(result.permissionDecision, 'deny');
		});

		test('SubagentStart ask is treated as deny', async () => {
			const { command, cleanup } = echoJsonCmd({ permission: 'ask', user_message: 'confirm first' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('SubagentStart', command)]);
			const input = {
				toolName: 'execution_subagent',
				toolArgs: { prompt: 'do work' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};

			assert.deepStrictEqual(await hooks.onPreToolUse!(input, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'confirm first',
			});
		});

		test('SubagentStart matcher skips non-matching subagent_type', async () => {
			const { command, cleanup } = echoJsonCmd({
				permission: 'deny',
				user_message: 'explore|shell only',
			});
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'SubagentStart',
				commands: [{ command, matcher: 'explore|shell' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'subagentStart',
				customization: stubHookCustomization('SubagentStart'),
			}]);
			const explore = {
				toolName: 'task',
				toolArgs: { description: 'scan', subagent_type: 'explore' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};
			const general = {
				toolName: 'task',
				toolArgs: { description: 'write', subagent_type: 'generalPurpose' },
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
			};

			assert.deepStrictEqual(await hooks.onPreToolUse!(explore, { sessionId: 'test' }), {
				permissionDecision: 'deny',
				permissionDecisionReason: 'explore|shell only',
			});
			assert.strictEqual(await hooks.onPreToolUse!(general, { sessionId: 'test' }), undefined);
		});

		test('SubagentStop matcher skips non-matching subagent_type', async () => {
			const { command, cleanup } = echoJsonCmd({ followup_message: 'retry explore' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([{
				type: 'SubagentStop',
				commands: [{ command, matcher: 'explore' }],
				uri: URI.file('/plugin/hooks.json'),
				originalId: 'subagentStop',
				customization: stubHookCustomization('SubagentStop'),
			}]);
			const exploreStop = {
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
				transcriptPath: '/tmp/transcript',
				agentName: 'explore',
				agentType: 'explore',
				stopReason: 'end_turn' as const,
				response: 'done',
			};
			const shellStop = {
				timestamp: new Date(0),
				workingDirectory: '/',
				sessionId: 'test',
				transcriptPath: '/tmp/transcript',
				agentName: 'shell',
				agentType: 'shell',
				stopReason: 'end_turn' as const,
				response: 'done',
			};

			assert.deepStrictEqual(await hooks.onSubagentStop!(exploreStop, { sessionId: 'test' }), {
				decision: 'block',
				reason: 'retry explore',
			});
			assert.strictEqual(await hooks.onSubagentStop!(shellStop, { sessionId: 'test' }), undefined);
		});

		test('SessionStart does not run workspaceOpen before SessionStart commands', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const logPath = `${dir}/vscode-test-workspace-open-${stamp}.log`;
			// .cjs: package.json is "type":"module", so bare .js scripts cannot use require().
			const openScript = `${dir}/vscode-test-workspace-open-${stamp}.cjs`;
			const startScript = `${dir}/vscode-test-session-start-${stamp}.cjs`;
			writeFileSync(openScript, `require('fs').appendFileSync(${JSON.stringify(logPath)}, 'open\\n');\n`);
			writeFileSync(startScript, `require('fs').appendFileSync(${JSON.stringify(logPath)}, 'start\\n');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [logPath, openScript, startScript]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([
				makeHookGroup('WorkspaceOpen', `node ${openScript}`),
				makeHookGroup('SessionStart', `node ${startScript}`),
			]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(input, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'start\n');
		});

		test('SessionStart maps Cursor additional_context onto Copilot additionalContext', async () => {
			const { command, cleanup } = echoJsonCmd({ additional_context: 'Project uses pnpm workspaces.' });
			disposables.add(toDisposable(() => cleanup()));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', command)]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws', sessionId: 'test', source: 'startup' as const };

			assert.deepStrictEqual(await hooks.onSessionStart!(input, { sessionId: 'test' }), {
				additionalContext: 'Project uses pnpm workspaces.',
			});
		});

		test('SessionStart receives Cursor session_id stdin', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-session-start-stdin-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-session-start-stdin-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)]);
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'sess-start-1',
				source: 'startup',
			}, { sessionId: 'sess-start-1' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as {
				session_id: string;
				is_background_agent: boolean;
				sessionId: string;
			};
			assert.deepStrictEqual({
				session_id: parsed.session_id,
				is_background_agent: parsed.is_background_agent,
				sessionId: parsed.sessionId,
			}, {
				session_id: 'sess-start-1',
				is_background_agent: false,
				sessionId: 'sess-start-1',
			});
		});

		test('maps launch mode onto Cursor composer_mode', () => {
			assert.strictEqual(toCursorComposerMode('vscode-ask', 'interactive'), 'ask');
			assert.strictEqual(toCursorComposerMode(undefined, 'plan'), 'plan');
			assert.strictEqual(toCursorComposerMode(undefined, 'interactive'), 'agent');
			assert.strictEqual(toCursorComposerMode('custom-agent', 'autopilot'), 'agent');
		});

		test('SessionStart receives Cursor composer_mode stdin', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-composer-mode-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-composer-mode-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)], undefined, { composerMode: 'ask' });
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'sess-ask-1',
				source: 'startup',
			}, { sessionId: 'sess-ask-1' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { composer_mode: string };
			assert.strictEqual(parsed.composer_mode, 'ask');
		});

		test('SessionStart receives Cursor common stdin model', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-common-model-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-common-model-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)], undefined, { model: 'gpt-5' });
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
				source: 'startup',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { model: string; conversation_id: string };
			assert.strictEqual(parsed.model, 'gpt-5');
			assert.strictEqual(parsed.conversation_id, 'conv-model');
		});

		test('PreToolUse receives Cursor common stdin model', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-model-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-model-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { model: 'claude-sonnet' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { model: string; hook_event_name: string };
			assert.strictEqual(parsed.model, 'claude-sonnet');
			assert.strictEqual(parsed.hook_event_name, 'preToolUse');
		});

		test('PreToolUse reads the current Cursor common stdin model', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-live-model-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-live-model-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').appendFileSync(${JSON.stringify(logPath)}, stdin + '\\n');
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let model = 'gpt-5';
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { model: () => model });
			const input = {
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			};
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });
			model = 'claude-sonnet';
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });

			const models = readFileSync(logPath, 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { model: string }).model);
			assert.deepStrictEqual(models, ['gpt-5', 'claude-sonnet']);
		});

		test('PreToolUse receives Cursor common stdin generation_id', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-generation-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-generation-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { generationId: 'turn-9' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { generation_id: string };
			assert.strictEqual(parsed.generation_id, 'turn-9');
		});

		test('PreToolUse reads the current Cursor common stdin generation_id', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-live-generation-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-live-generation-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').appendFileSync(${JSON.stringify(logPath)}, stdin + '\\n');
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let generationId = 'turn-1';
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { generationId: () => generationId });
			const input = {
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			};
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });
			generationId = 'turn-2';
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });

			const ids = readFileSync(logPath, 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { generation_id: string }).generation_id);
			assert.deepStrictEqual(ids, ['turn-1', 'turn-2']);
		});

		test('PreToolUse receives Cursor common stdin transcript_path', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-transcript-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-transcript-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { transcriptPath: '/copilot-home/session-state/sess-1/events.jsonl' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { transcript_path: string };
			assert.strictEqual(parsed.transcript_path, '/copilot-home/session-state/sess-1/events.jsonl');
		});

		test('PreToolUse receives Cursor common stdin model_id', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-model-id-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-model-id-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { model: 'claude-sonnet' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { model: string; model_id: string };
			assert.strictEqual(parsed.model, 'claude-sonnet');
			assert.strictEqual(parsed.model_id, 'claude-sonnet');
		});

		test('PreToolUse reads the current Cursor common stdin model_id', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-live-model-id-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-live-model-id-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').appendFileSync(${JSON.stringify(logPath)}, stdin + '\\n');
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let model = 'gpt-5';
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { model: () => model });
			const input = {
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			};
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });
			model = 'claude-sonnet';
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });

			const ids = readFileSync(logPath, 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { model_id: string }).model_id);
			assert.deepStrictEqual(ids, ['gpt-5', 'claude-sonnet']);
		});

		test('maps picker config onto Cursor model_params', () => {
			assert.deepStrictEqual(toCursorModelParams({
				config: { thinkingLevel: 'high', contextSize: 1000000 },
			}), [
				{ id: 'thinking', value: 'true' },
				{ id: 'effort', value: 'high' },
				{ id: 'context', value: '1000000' },
			]);
			assert.deepStrictEqual(toCursorModelParams({
				config: { reasoningEffort: 'none', contextTier: 'long_context' },
			}), [
				{ id: 'thinking', value: 'false' },
				{ id: 'effort', value: 'none' },
				{ id: 'context', value: 'long_context' },
			]);
			assert.strictEqual(toCursorModelParams({}), undefined);
		});

		test('PreToolUse receives Cursor common stdin model_params', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-model-params-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-model-params-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, {
				modelParams: [
					{ id: 'thinking', value: 'true' },
					{ id: 'effort', value: 'high' },
					{ id: 'context', value: '1000000' },
				],
			});
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { model_params: Array<{ id: string; value: string }> };
			assert.deepStrictEqual(parsed.model_params, [
				{ id: 'thinking', value: 'true' },
				{ id: 'effort', value: 'high' },
				{ id: 'context', value: '1000000' },
			]);
		});

		test('PreToolUse reads the current Cursor common stdin model_params', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-live-model-params-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-live-model-params-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').appendFileSync(${JSON.stringify(logPath)}, stdin + '\\n');
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let modelParams = [{ id: 'effort', value: 'low' }];
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { modelParams: () => modelParams });
			const input = {
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			};
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });
			modelParams = [{ id: 'effort', value: 'high' }];
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });

			const efforts = readFileSync(logPath, 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { model_params: Array<{ id: string; value: string }> }).model_params[0].value);
			assert.deepStrictEqual(efforts, ['low', 'high']);
		});

		test('PreToolUse receives Cursor common stdin user_email', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-user-email-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-user-email-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { userEmail: 'dev@example.com' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { user_email: string | null };
			assert.strictEqual(parsed.user_email, 'dev@example.com');
		});

		test('PreToolUse sends Cursor common stdin user_email null when unavailable', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-user-email-null-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-user-email-null-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)]);
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			}, { sessionId: 'conv-model' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as { user_email: string | null };
			assert.strictEqual(parsed.user_email, null);
		});

		test('PreToolUse reads the current Cursor common stdin user_email', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-live-user-email-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-live-user-email-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').appendFileSync(${JSON.stringify(logPath)}, stdin + '\\n');
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let userEmail: string | undefined = 'first@example.com';
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { userEmail: () => userEmail });
			const input = {
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/model',
				sessionId: 'conv-model',
			};
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });
			userEmail = 'second@example.com';
			await hooks.onPreToolUse!(input, { sessionId: 'conv-model' });

			const emails = readFileSync(logPath, 'utf8').trim().split('\n').map(line => (JSON.parse(line) as { user_email: string }).user_email);
			assert.deepStrictEqual(emails, ['first@example.com', 'second@example.com']);
		});

		test('SessionStart receives Cursor common stdin fields', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-common-stdin-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-common-stdin-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)]);
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws/common',
				sessionId: 'conv-1',
				source: 'startup',
			}, { sessionId: 'conv-1' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as {
				conversation_id: string;
				hook_event_name: string;
				cursor_version: string;
				workspace_roots: string[];
			};
			assert.strictEqual(parsed.conversation_id, 'conv-1');
			assert.strictEqual(parsed.hook_event_name, 'sessionStart');
			assert.ok(typeof parsed.cursor_version === 'string' && parsed.cursor_version.length > 0);
			assert.deepStrictEqual(parsed.workspace_roots, ['/ws/common']);
		});

		test('SessionStart sends every workspace root and does not run workspaceOpen', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const startScript = `${dir}/vscode-test-workspace-roots-start-${stamp}.cjs`;
			const openScript = `${dir}/vscode-test-workspace-roots-open-${stamp}.cjs`;
			const startLog = `${dir}/vscode-test-workspace-roots-start-${stamp}.log`;
			const openLog = `${dir}/vscode-test-workspace-roots-open-${stamp}.log`;
			const writeStdin = (logPath: string) => `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`;
			writeFileSync(startScript, writeStdin(startLog));
			writeFileSync(openScript, `require('fs').writeFileSync(${JSON.stringify(openLog)}, 'ran');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [startScript, openScript, startLog, openLog]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([
				makeHookGroup('WorkspaceOpen', `node ${openScript}`),
				makeHookGroup('SessionStart', `node ${startScript}`),
			], undefined, { workspaceRoots: ['/ws/primary', '/ws/extra'] });
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws/primary',
				sessionId: 'conv-roots',
				source: 'startup',
			}, { sessionId: 'conv-roots' });
			assert.throws(() => readFileSync(openLog, 'utf8'));
			assert.deepStrictEqual((JSON.parse(readFileSync(startLog, 'utf8')) as { workspace_roots: string[] }).workspace_roots, ['/ws/primary', '/ws/extra']);
		});

		test('PreToolUse sends every workspace root on Cursor common stdin', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-pretool-workspace-roots-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-pretool-workspace-roots-${stamp}.log`;
			writeFileSync(scriptPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { workspaceRoots: ['/ws/primary', '/ws/extra'] });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws/primary',
				sessionId: 'conv-roots',
			}, { sessionId: 'conv-roots' });
			assert.deepStrictEqual((JSON.parse(readFileSync(logPath, 'utf8')) as { workspace_roots: string[] }).workspace_roots, ['/ws/primary', '/ws/extra']);
		});

		test('SessionStart joins additional_context from multiple commands', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const firstPath = `${dir}/vscode-test-session-start-ctx-a-${stamp}.js`;
			const secondPath = `${dir}/vscode-test-session-start-ctx-b-${stamp}.js`;
			writeFileSync(firstPath, `process.stdout.write(${JSON.stringify(JSON.stringify({ additional_context: 'First context.' }))});\n`);
			writeFileSync(secondPath, `process.stdout.write(${JSON.stringify(JSON.stringify({ additionalContext: 'Second context.' }))});\n`);
			disposables.add(toDisposable(() => {
				for (const path of [firstPath, secondPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([
				makeHookGroup('SessionStart', `node ${firstPath}`),
				makeHookGroup('SessionStart', `node ${secondPath}`),
			]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws', sessionId: 'test', source: 'startup' as const };

			assert.deepStrictEqual(await hooks.onSessionStart!(input, { sessionId: 'test' }), {
				additionalContext: 'First context.\n\nSecond context.',
			});
		});

		test('Hook processes receive CURSOR_PROJECT_DIR from workingDirectory', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-project-dir-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-project-dir-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, [process.env.CURSOR_PROJECT_DIR || '', process.env.CLAUDE_PROJECT_DIR || ''].join('\\n'));\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws/my-project', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(input, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), '/ws/my-project\n/ws/my-project');
		});

		test('Plugin hook processes receive CURSOR_PLUGIN_ROOT from the plugin install directory', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-plugin-root-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-plugin-root-${stamp}.log`;
			const pluginRoot = '/plugins/example';
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_PLUGIN_ROOT || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([{
				...makeHookGroup('SessionStart', `node ${scriptPath}`),
				commands: [{ command: `node ${scriptPath}`, env: { PLUGIN_ROOT: pluginRoot, CURSOR_PLUGIN_ROOT: pluginRoot } }],
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws/my-project', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(input, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), pluginRoot);
		});

		test('Plugin stop hook processes run from the workspace root', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const pluginDir = `${dir}/vscode-test-plugin-stop-cwd-plugin-${stamp}`;
			const workspaceDir = `${dir}/vscode-test-plugin-stop-cwd-ws-${stamp}`;
			mkdirSync(pluginDir, { recursive: true });
			mkdirSync(workspaceDir, { recursive: true });
			const scriptPath = `${pluginDir}/log-cwd.cjs`;
			const logPath = `${workspaceDir}/cwd.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.cwd());\n`);
			disposables.add(toDisposable(() => {
				try { rmSync(pluginDir, { recursive: true, force: true }); } catch { /* ignore */ }
				try { rmSync(workspaceDir, { recursive: true, force: true }); } catch { /* ignore */ }
			}));
			const hooks = toSdkHooks([{
				type: 'Stop',
				originalId: 'stop',
				uri: URI.file(`${pluginDir}/hooks.json`),
				customization: stubHookCustomization('Stop'),
				commands: [{
					command: `node ${scriptPath}`,
					cwd: URI.file(pluginDir),
					env: { PLUGIN_ROOT: pluginDir, CURSOR_PLUGIN_ROOT: pluginDir },
				}],
			}]);
			const input = { timestamp: new Date(0), workingDirectory: workspaceDir, sessionId: 'test', stopReason: 'end_turn' };
			await hooks.onAgentStop!(input, { sessionId: 'test' });
			assert.strictEqual(realpathSync(readFileSync(logPath, 'utf8')), realpathSync(workspaceDir));
		});

		test('Plugin subagentStop hook processes run from the workspace root', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const pluginDir = `${dir}/vscode-test-plugin-subagent-stop-cwd-plugin-${stamp}`;
			const workspaceDir = `${dir}/vscode-test-plugin-subagent-stop-cwd-ws-${stamp}`;
			mkdirSync(pluginDir, { recursive: true });
			mkdirSync(workspaceDir, { recursive: true });
			const scriptPath = `${pluginDir}/log-cwd.cjs`;
			const logPath = `${workspaceDir}/cwd.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.cwd());\n`);
			disposables.add(toDisposable(() => {
				try { rmSync(pluginDir, { recursive: true, force: true }); } catch { /* ignore */ }
				try { rmSync(workspaceDir, { recursive: true, force: true }); } catch { /* ignore */ }
			}));
			const hooks = toSdkHooks([{
				type: 'SubagentStop',
				originalId: 'subagentStop',
				uri: URI.file(`${pluginDir}/hooks.json`),
				customization: stubHookCustomization('SubagentStop'),
				commands: [{
					command: `node ${scriptPath}`,
					cwd: URI.file(pluginDir),
					env: { PLUGIN_ROOT: pluginDir, CURSOR_PLUGIN_ROOT: pluginDir },
				}],
			}]);
			const input = {
				timestamp: new Date(0),
				workingDirectory: workspaceDir,
				sessionId: 'test',
				transcriptPath: '/tmp/t',
				agentName: 'explore',
				agentType: 'explore',
				stopReason: 'end_turn' as const,
				response: 'found auth',
			};
			await hooks.onSubagentStop!(input, { sessionId: 'test' });
			assert.strictEqual(realpathSync(readFileSync(logPath, 'utf8')), realpathSync(workspaceDir));
		});

		test('Plugin hook processes run from the plugin install directory', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const pluginDir = `${dir}/vscode-test-plugin-hook-cwd-${stamp}`;
			const scriptPath = `${pluginDir}/log-cwd.cjs`;
			const logPath = `${pluginDir}/cwd.log`;
			mkdirSync(pluginDir, { recursive: true });
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.cwd());\n`);
			disposables.add(toDisposable(() => {
				try { rmSync(pluginDir, { recursive: true, force: true }); } catch { /* ignore */ }
			}));
			const hooks = toSdkHooks([{
				...makeHookGroup('SessionStart', `node ${scriptPath}`),
				commands: [{ command: `node ${scriptPath}`, cwd: URI.file(pluginDir) }],
			}]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws/my-project', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(input, { sessionId: 'test' });
			assertSameRealPath(readFileSync(logPath, 'utf8'), pluginDir);
		});

		test('Project hook processes omit CURSOR_PLUGIN_ROOT', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-plugin-root-omit-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-plugin-root-omit-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_PLUGIN_ROOT') ? 'set' : 'unset');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)]);
			const input = { timestamp: new Date(0), workingDirectory: '/ws/my-project', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(input, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'unset');
		});

		test('Hook processes receive CURSOR_TRANSCRIPT_PATH from stdin transcript_path', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-transcript-env-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-transcript-env-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_TRANSCRIPT_PATH || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { transcriptPath: '/copilot-home/session-state/sess-1/events.jsonl' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), '/copilot-home/session-state/sess-1/events.jsonl');
		});

		test('Hook processes receive CURSOR_USER_EMAIL from stdin user_email', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-user-email-env-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-user-email-env-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_USER_EMAIL || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { userEmail: 'dev@example.com' });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'dev@example.com');
		});

		test('Hook processes omit CURSOR_USER_EMAIL when stdin user_email is null', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-user-email-env-null-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-user-email-env-null-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_USER_EMAIL') ? 'set' : 'unset');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)]);
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'unset');
		});

		test('maps remote Agent Host connections onto Cursor remote workspaces', () => {
			assert.strictEqual(isCursorRemoteConnectionKind('ssh'), true);
			assert.strictEqual(isCursorRemoteConnectionKind('wsl'), true);
			assert.strictEqual(isCursorRemoteConnectionKind('dev_container'), true);
			assert.strictEqual(isCursorRemoteConnectionKind('remote_extension_host'), true);
			assert.strictEqual(isCursorRemoteConnectionKind('dev_tunnel'), true);
			assert.strictEqual(isCursorRemoteConnectionKind('local'), false);
			assert.strictEqual(isCursorRemoteConnectionKind(undefined), false);
		});

		test('SessionStart does not run workspaceOpen hooks', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-workspace-open-session-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-workspace-open-session-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, 'ran');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('WorkspaceOpen', `node ${scriptPath}`)]);
			await hooks.onSessionStart?.({
				timestamp: new Date(0),
				workingDirectory: '/ws/open',
				sessionId: 'conv-open',
				source: 'startup',
			}, { sessionId: 'conv-open' });
			assert.throws(() => readFileSync(logPath, 'utf8'));
		});

		test('SessionStart reads a live CURSOR_CODE_REMOTE getter', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const startScript = `${dir}/vscode-test-cursor-code-remote-start-${stamp}.cjs`;
			const startLog = `${dir}/vscode-test-cursor-code-remote-start-${stamp}.log`;
			writeFileSync(startScript, `require('fs').writeFileSync(${JSON.stringify(startLog)}, process.env.CURSOR_CODE_REMOTE || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [startScript, startLog]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			let codeRemote = true;
			const hooks = toSdkHooks([
				makeHookGroup('SessionStart', `node ${startScript}`),
			], undefined, { codeRemote: () => codeRemote });
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
				source: 'startup',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(startLog, 'utf8'), 'true');
			codeRemote = false;
		});

		test('Hook processes receive CURSOR_CODE_REMOTE in a remote workspace', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-code-remote-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-code-remote-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_CODE_REMOTE || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)], undefined, { codeRemote: true });
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'true');
		});

		test('Hook processes omit CURSOR_CODE_REMOTE for a local workspace', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-code-remote-local-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-code-remote-local-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, Object.prototype.hasOwnProperty.call(process.env, 'CURSOR_CODE_REMOTE') ? 'set' : 'unset');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('PreToolUse', `node ${scriptPath}`)]);
			await hooks.onPreToolUse!({
				toolName: 'view',
				toolArgs: { path: 'a.ts' },
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
			}, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'unset');
		});

		test('Hook processes receive CURSOR_VERSION from product version', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const scriptPath = `${dir}/vscode-test-cursor-version-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-cursor-version-${stamp}.log`;
			writeFileSync(scriptPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.CURSOR_VERSION || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [scriptPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([makeHookGroup('SessionStart', `node ${scriptPath}`)]);
			await hooks.onSessionStart!({
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
				source: 'startup',
			}, { sessionId: 'test' });
			const version = readFileSync(logPath, 'utf8');
			assert.ok(version.trim().length > 0, 'CURSOR_VERSION should be non-empty');
			assert.match(version, /^\d+\.\d+/);
		});

		test('SessionEnd receives Cursor session_id reason duration_ms stdin', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const startPath = `${dir}/vscode-test-session-end-stdin-start-${stamp}.js`;
			const endPath = `${dir}/vscode-test-session-end-stdin-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-session-end-stdin-${stamp}.log`;
			writeFileSync(startPath, `process.stdout.write('{}');\n`);
			writeFileSync(endPath, `
				let stdin = '';
				process.stdin.on('data', c => stdin += c);
				process.stdin.on('end', () => {
					require('fs').writeFileSync(${JSON.stringify(logPath)}, stdin);
				});
			`);
			disposables.add(toDisposable(() => {
				for (const path of [startPath, endPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([
				makeHookGroup('SessionStart', `node ${startPath}`),
				makeHookGroup('SessionEnd', `node ${endPath}`),
			]);
			await hooks.onSessionStart!({
				timestamp: new Date(1_000),
				workingDirectory: '/ws',
				sessionId: 'sess-1',
				source: 'startup',
			}, { sessionId: 'sess-1' });
			await hooks.onSessionEnd!({
				timestamp: new Date(6_000),
				workingDirectory: '/ws',
				sessionId: 'sess-1',
				reason: 'complete',
				finalMessage: 'done',
			}, { sessionId: 'sess-1' });

			const parsed = JSON.parse(readFileSync(logPath, 'utf8')) as {
				session_id: string;
				reason: string;
				duration_ms: number;
				final_status: string;
				is_background_agent: boolean;
			};
			assert.deepStrictEqual({
				session_id: parsed.session_id,
				reason: parsed.reason,
				duration_ms: parsed.duration_ms,
				final_status: parsed.final_status,
				is_background_agent: parsed.is_background_agent,
			}, {
				session_id: 'sess-1',
				reason: 'completed',
				duration_ms: 5_000,
				final_status: 'done',
				is_background_agent: false,
			});
		});

		test('SessionStart env is available to subsequent hooks', async () => {
			const dir = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');
			const stamp = Date.now();
			const startPath = `${dir}/vscode-test-session-start-env-${stamp}.js`;
			const endPath = `${dir}/vscode-test-session-end-env-${stamp}.cjs`;
			const logPath = `${dir}/vscode-test-session-end-env-log-${stamp}.log`;
			writeFileSync(startPath, `process.stdout.write(${JSON.stringify(JSON.stringify({ env: { NEXUS_HOOK_SESSION: 'from-session-start' } }))});\n`);
			// .cjs: package.json is "type":"module", so bare .js scripts cannot use require().
			writeFileSync(endPath, `require('fs').writeFileSync(${JSON.stringify(logPath)}, process.env.NEXUS_HOOK_SESSION || '');\n`);
			disposables.add(toDisposable(() => {
				for (const path of [startPath, endPath, logPath]) {
					try { unlinkSync(path); } catch { /* ignore */ }
				}
			}));
			const hooks = toSdkHooks([
				makeHookGroup('SessionStart', `node ${startPath}`),
				makeHookGroup('SessionEnd', `node ${endPath}`),
			]);
			const startInput = { timestamp: new Date(0), workingDirectory: '/ws', sessionId: 'test', source: 'startup' as const };
			await hooks.onSessionStart!(startInput, { sessionId: 'test' });

			const endInput = {
				timestamp: new Date(0),
				workingDirectory: '/ws',
				sessionId: 'test',
				reason: 'user_exit' as const,
			};
			await hooks.onSessionEnd!(endInput, { sessionId: 'test' });
			assert.strictEqual(readFileSync(logPath, 'utf8'), 'from-session-start');
		});
	});

	// ---- parsedPluginsEqual ---------------------------------------------

	suite('parsedPluginsEqual', () => {

		function makePlugin(overrides?: Partial<IParsedPlugin>): IParsedPlugin {
			return {
				format: PluginFormat.Copilot,
				hooks: [],
				mcpServers: [],
				skills: [],
				agents: [],
				instructions: [],
				...overrides,
			};
		}

		test('returns true for identical empty plugins', () => {
			assert.strictEqual(parsedPluginsEqual([makePlugin()], [makePlugin()]), true);
		});

		test('returns true for same content', () => {
			const a = makePlugin({
				skills: [{ uri: URI.file('/a/SKILL.md'), name: 'a', customization: stubSkillCustomization('a') } satisfies IParsedSkill],
				mcpServers: [{
					name: 'server',
					uri: URI.file('/mcp'),
					configuration: { type: McpServerType.LOCAL, command: 'node' },
					customization: stubMcpCustomization('server'),
				}],
			});
			const b = makePlugin({
				skills: [{ uri: URI.file('/a/SKILL.md'), name: 'a', customization: stubSkillCustomization('a') } satisfies IParsedSkill],
				mcpServers: [{
					name: 'server',
					uri: URI.file('/mcp'),
					configuration: { type: McpServerType.LOCAL, command: 'node' },
					customization: stubMcpCustomization('server'),
				}],
			});
			assert.strictEqual(parsedPluginsEqual([a], [b]), true);
		});

		test('returns false for different content', () => {
			const a = makePlugin({ skills: [{ uri: URI.file('/a/SKILL.md'), name: 'a', customization: stubSkillCustomization('a') } satisfies IParsedSkill] });
			const b = makePlugin({ skills: [{ uri: URI.file('/b/SKILL.md'), name: 'b', customization: stubSkillCustomization('b') } satisfies IParsedSkill] });
			assert.strictEqual(parsedPluginsEqual([a], [b]), false);
		});

		function relocatedPlugin(path: string) {
			const pluginDir = URI.file(path);
			const resource = (name: string) => ({ uri: URI.joinPath(pluginDir, name), name });
			return {
				...makePlugin(),
				pluginDir,
				sourceUri: URI.parse('client-plugin:/logical-source'),
				nonce: 'same-content',
				hooks: [{
					type: 'SessionStart',
					uri: URI.joinPath(pluginDir, 'hooks.json'),
					originalId: 'SessionStart',
					customization: stubHookCustomization('SessionStart'),
					commands: [{
						command: `node "${pluginDir.fsPath}/hook.cjs"`,
						windows: `node "${pluginDir.fsPath}/hook.cjs"`,
						linux: `node "${pluginDir.fsPath}/hook.cjs"`,
						osx: `node "${pluginDir.fsPath}/hook.cjs"`,
						cwd: pluginDir,
						env: { PLUGIN_ROOT: pluginDir.fsPath },
					}],
				}],
				mcpServers: [{
					name: 'server',
					uri: URI.joinPath(pluginDir, '.mcp.json'),
					defaultCwd: pluginDir,
					configuration: {
						type: McpServerType.LOCAL as const,
						command: 'node',
						args: [URI.joinPath(pluginDir, 'server.cjs').fsPath],
						env: { PLUGIN_ROOT: pluginDir.fsPath },
						envFile: URI.joinPath(pluginDir, '.env').fsPath,
						cwd: pluginDir.fsPath,
					},
					customization: stubMcpCustomization('server'),
				}],
				skills: [{ ...resource('skills/a/SKILL.md'), customization: stubSkillCustomization('a') }],
				agents: [{ ...resource('agents/a.agent.md'), customization: { type: CustomizationType.Agent, id: 'agent:a', uri: 'file:///agent', name: 'a' } }],
				instructions: [{ ...resource('rules/a.instructions.md'), customization: { type: CustomizationType.Rule, id: 'rule:a', uri: 'file:///rule', name: 'a' } }],
			} satisfies IParsedPlugin & { sourceUri: URI; pluginDir: URI; nonce: string };
		}

		test('compares identical plugin content relative to each materialized root', () => {
			const a = relocatedPlugin('/cache/old/revision');
			const b = relocatedPlugin('/cache/new/revision');
			assert.deepStrictEqual({
				plugin: parsedPluginsEqual([a], [b]),
				standalone: parsedPluginsEqual([{ ...a, pluginDir: undefined, resourceDir: a.pluginDir }], [{ ...b, pluginDir: undefined, resourceDir: b.pluginDir }]),
			}, { plugin: true, standalone: true });
		});

		test('compares absolute roots when a plugin has no content nonce', () => {
			const a = relocatedPlugin('/cache/old/revision');
			const b = relocatedPlugin('/cache/new/revision');
			assert.deepStrictEqual([
				parsedPluginsEqual([{ ...a, nonce: undefined }], [{ ...b, nonce: undefined }]),
				parsedPluginsEqual([{ ...a, nonce: '' }], [{ ...b, nonce: '' }]),
				parsedPluginsEqual([{ ...a, nonce: undefined }], [{ ...a, nonce: undefined }]),
			], [false, false, true]);
		});

		test('resolves a published agent URI to the applied agent name only across an equivalent relocation', () => {
			const applied = relocatedPlugin('/cache/old/revision');
			const published = relocatedPlugin('/cache/new/revision');
			const agentUri = published.agents[0].uri.toString();
			assert.deepStrictEqual([
				findRelocatedAgentName([applied], [published], agentUri),
				findRelocatedAgentName([applied], [{ ...published, nonce: 'changed-resource-body' }], agentUri),
				findRelocatedAgentName([applied], [published], 'file:///unknown.agent.md'),
				findRelocatedAgentName([applied], [{ ...makePlugin(), pluginDir: URI.file('/workspace') }, published], agentUri),
			], [getSdkCustomAgentName(applied.agents[0].uri, applied), undefined, undefined, getSdkCustomAgentName(applied.agents[0].uri, applied)]);
		});

		test('does not confuse different plugin sources with identical content during relocation', () => {
			const first = relocatedPlugin('/cache/first');
			const second = { ...relocatedPlugin('/cache/second'), sourceUri: URI.parse('client-plugin:/other-source') };
			const published = { ...relocatedPlugin('/cache/new'), sourceUri: second.sourceUri };
			assert.deepStrictEqual({
				equal: parsedPluginsEqual([first], [second]),
				selected: findRelocatedAgentName([first, second], [published], published.agents[0].uri.toString()),
			}, { equal: false, selected: getSdkCustomAgentName(second.agents[0].uri, second) });
		});

		test('does not normalize logical agent identities that also match the materialized root', () => {
			const plugin = (name: string) => {
				const root = URI.parse(`vscode-agent-host-file:/plugins/${name}`);
				return {
					...makePlugin(), sourceUri: root, pluginDir: root, nonce: 'identical',
					agents: [toParsedAgent({ uri: URI.joinPath(root, 'agents', 'reviewer.agent.md'), name: 'Reviewer' })],
				};
			};
			const first = plugin('first');
			const second = plugin('second');
			assert.deepStrictEqual({
				equal: parsedPluginsEqual([first], [second]),
				relocated: findRelocatedAgentName([first], [second], second.agents[0].uri.toString()),
			}, { equal: false, relocated: undefined });
		});

		test('ignores source-only relocation when no forwarded agent identity changes', () => {
			const first = { ...relocatedPlugin('/cache/first'), agents: [], sourceUri: URI.parse('client-plugin:/first') };
			const second = { ...relocatedPlugin('/cache/second'), agents: [], sourceUri: URI.parse('client-plugin:/second') };
			assert.strictEqual(parsedPluginsEqual([first], [second]), true);
		});

		test('preserves content changes when plugin roots differ', () => {
			const a = relocatedPlugin('/cache/old/revision');
			const b = relocatedPlugin('/cache/new/revision');
			assert.deepStrictEqual([
				parsedPluginsEqual([a], [{ ...b, nonce: 'changed-resource-body' }]),
				parsedPluginsEqual([a], [{ ...b, skills: [] }]),
				parsedPluginsEqual([a], [{ ...b, agents: [] }]),
				parsedPluginsEqual([a], [{ ...b, instructions: [] }]),
				parsedPluginsEqual([a], [{ ...b, hooks: [{ ...b.hooks[0], commands: [{ command: 'different' }] }] }]),
				parsedPluginsEqual([a], [{ ...b, mcpServers: [{ ...b.mcpServers[0], configuration: { type: McpServerType.LOCAL, command: 'different' } }] }]),
			], [false, false, false, false, false, false]);
		});

		test('compares relative resource paths within their own plugin, not across plugins', () => {
			const a = relocatedPlugin('/cache/first');
			const b = relocatedPlugin('/cache/second');
			const first = { ...a, skills: [] };
			const second = { ...b, skills: [] };
			assert.deepStrictEqual([
				parsedPluginsEqual([a, second], [first, b]),
				parsedPluginsEqual([a], [{ ...b, skills: a.skills }]),
				parsedPluginsEqual([a], [{ ...b, skills: [{ ...b.skills[0], uri: URI.file('/cache/second-extra/skills/a/SKILL.md') }] }]),
			], [false, false, false]);
		});

		test('returns false for different skill invocation metadata', () => {
			const makeSkill = (flags: Pick<IParsedSkill, 'disableModelInvocation' | 'disableUserInvocation'>): IParsedSkill => ({
				uri: URI.file('/a/SKILL.md'),
				name: 'a',
				...flags,
				customization: { ...stubSkillCustomization('a'), ...flags },
			});
			const defaults = makePlugin({ skills: [makeSkill({})] });

			assert.deepStrictEqual([
				parsedPluginsEqual([defaults], [makePlugin({ skills: [makeSkill({ disableModelInvocation: true })] })]),
				parsedPluginsEqual([defaults], [makePlugin({ skills: [makeSkill({ disableUserInvocation: true })] })]),
			], [false, false]);
		});

		test('returns false for different MCP default cwd URIs', () => {
			const definition = (defaultCwd: URI): IMcpServerDefinition => ({
				name: 'server',
				uri: URI.file('/mcp'),
				defaultCwd,
				configuration: { type: McpServerType.LOCAL, command: 'node' },
				customization: stubMcpCustomization('server'),
			});
			assert.strictEqual(parsedPluginsEqual(
				[makePlugin({ mcpServers: [definition(URI.file('/a'))] })],
				[makePlugin({ mcpServers: [definition(URI.file('/b'))] })],
			), false);
		});

		test('returns false for different plugin formats', () => {
			assert.strictEqual(parsedPluginsEqual(
				[makePlugin({ format: PluginFormat.AgentPlugin })],
				[makePlugin({ format: PluginFormat.OpenPlugin })],
			), false);
		});

		test('returns false for different lengths', () => {
			assert.strictEqual(parsedPluginsEqual([makePlugin()], [makePlugin(), makePlugin()]), false);
		});

		test('returns true for empty arrays', () => {
			assert.strictEqual(parsedPluginsEqual([], []), true);
		});
	});
});
