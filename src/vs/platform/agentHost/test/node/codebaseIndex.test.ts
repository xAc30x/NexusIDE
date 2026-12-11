/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, mkdtempSync, promises as fsPromises, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NullLogService } from '../../../log/common/log.js';
import { AgentHostCodebaseIndexGlobalIgnoreConfigKey, AgentHostWorkspaceTrustConfigKey } from '../../common/agentHostSchema.js';
import { AgentConfigurationService } from '../../node/agentConfigurationService.js';
import { AgentHostStateManager } from '../../node/agentHostStateManager.js';
import type { IAgentHostFileMonitorService } from '../../node/agentHostFileMonitorService.js';
import { chunkUncoveredLines } from '../../node/codebaseIndex/codebaseIndexChunker.js';
import { CodebaseIndexEngine } from '../../node/codebaseIndex/codebaseIndexEngine.js';
import { isIndexableContent } from '../../node/codebaseIndex/codebaseIndexIgnore.js';
import { getSymbolBoost, rankCodebaseIndexHits, splitIdentifierWords } from '../../node/codebaseIndex/codebaseIndexRanking.js';
import { CodebaseIndexService, type CodebaseIndexWorkerClient } from '../../node/codebaseIndex/codebaseIndexService.js';
import { createCodebaseIndexParser, type ICodebaseIndexParser } from '../../node/codebaseIndex/codebaseIndexTreeSitter.js';
import { formatSearchResult } from '../../node/shared/codebaseSearchToolGroup.js';

const nullFileMonitor: IAgentHostFileMonitorService = { _serviceBrand: undefined, acquire: () => undefined, dispose: () => { } };

/** Runs the worker's engine on this thread, recording which files it was asked to read. */
function inProcessWorker(parser: ICodebaseIndexParser | undefined, readFiles: string[] = []): CodebaseIndexWorkerClient {
	const engine = new CodebaseIndexEngine(parser);
	return {
		load: async (folderKey, files) => engine.load(folderKey, files),
		index: async (folderKey, files, maxFileSize) => {
			readFiles.push(...files.map(file => file.relativePath));
			return engine.index(folderKey, files, maxFileSize);
		},
		remove: async (folderKey, paths) => engine.remove(folderKey, paths),
		search: async (folderKey, query, limit, pathPrefix, queryEmbedding) => engine.search(folderKey, query, limit, pathPrefix, queryEmbedding),
		drop: async folderKey => engine.drop(folderKey),
	};
}

function writeFiles(root: string, files: Record<string, string>): void {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(join(root, path, '..'), { recursive: true });
		writeFileSync(join(root, path), content);
	}
}

suite('CodebaseIndex', () => {

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();
	let parser: ICodebaseIndexParser;
	let root: string;
	let folder: URI;

	suiteSetup(async () => {
		parser = await createCodebaseIndexParser();
	});

	setup(() => {
		root = mkdtempSync(join(tmpdir(), 'codebase-index-'));
		folder = URI.file(join(root, 'repo'));
		mkdirSync(folder.fsPath);
	});

	teardown(async () => {
		// The store closes its database asynchronously on dispose, and Windows can't delete an open file, so
		// retry while the close completes
		await fsPromises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	function createService(options: { databasePath?: string; trusted?: boolean; globalIgnore?: string[]; readFiles?: string[] } = {}) {
		const logService = new NullLogService();
		const stateManager = disposables.add(new AgentHostStateManager(logService));
		const configuration = disposables.add(new AgentConfigurationService(stateManager, logService));
		configuration.updateRootConfig({
			[AgentHostWorkspaceTrustConfigKey]: { enabled: true, trustedUris: options.trusted === false ? [] : [folder.toString()] },
			[AgentHostCodebaseIndexGlobalIgnoreConfigKey]: options.globalIgnore ?? [],
		});
		const service = disposables.add(new CodebaseIndexService(options.databasePath ?? ':memory:', root, inProcessWorker(parser, options.readFiles), configuration, nullFileMonitor, logService));
		return { service, configuration };
	}

	test('lists files under the ripgrep, default, global and root ignore rules', async () => {
		writeFiles(folder.fsPath, {
			'.gitignore': 'dist/\n',
			'.cursorignore': 'secret/\n',
			'.nexusignore': '!package-lock.json\n',
			'src/app.ts': 'export const app = 1;\n',
			'src/app.generated.ts': 'export const generated = 1;\n',
			'dist/app.js': 'compiled\n',
			'secret/key.ts': 'export const key = 1;\n',
			'node_modules/lib/index.js': 'module.exports = 1;\n',
			'.env': 'TOKEN=placeholder\n',
			'logo.png': 'not an image\n',
			'yarn.lock': 'lock\n',
			'package-lock.json': '{}\n',
		});
		const { service } = createService({ globalIgnore: ['*.generated.ts'] });

		const { files, truncated } = await service.listFiles(folder);

		assert.deepStrictEqual({ files: files.sort(), truncated }, {
			files: ['.cursorignore', '.gitignore', '.nexusignore', 'package-lock.json', 'src/app.ts'],
			truncated: false,
		});
	});

	test('finds a symbol by its name and by the words in its body', async () => {
		writeFiles(folder.fsPath, {
			'src/config.ts': [
				'import { readFileSync } from "fs";',
				'',
				'export function parseConfig(path: string) {',
				'\treturn JSON.parse(readFileSync(path, "utf8"));',
				'}',
				'',
				'export class SessionRegistry {',
				'\tregister(session: string) {',
				'\t\treturn session.trim();',
				'\t}',
				'}',
			].join('\n'),
			'src/other.py': 'def unrelated():\n    return 42\n',
		});
		const { service } = createService();
		await service.warm({ folder });

		const byName = await service.search([{ folder }], 'parseConfig', 3, undefined);
		const byWords = await service.search([{ folder }], 'register session', 3, undefined);

		assert.deepStrictEqual({
			byName: byName.hits.map(hit => `${hit.relativePath}:${hit.startLine}-${hit.endLine} ${hit.symbol}`)[0],
			byWords: byWords.hits.map(hit => hit.symbol)[0],
			status: byName.folders.map(entry => entry.outcome),
		}, {
			byName: 'src/config.ts:3-5 parseConfig',
			byWords: 'register',
			status: [{ kind: 'searched', status: { indexing: false, indexedFiles: 2, totalFiles: 2, truncated: false } }],
		});
	});

	test('does not index an untrusted folder, and deletes the index when trust is revoked', async () => {
		writeFiles(folder.fsPath, { 'src/a.ts': 'export function alpha() { return 1; }\n' });
		const { service, configuration } = createService({ trusted: false });

		const untrusted = await service.search([{ folder }], 'alpha', 5, undefined);
		configuration.updateRootConfig({ [AgentHostWorkspaceTrustConfigKey]: { enabled: true, trustedUris: [folder.toString()] } });
		await service.warm({ folder });
		const trusted = await service.search([{ folder }], 'alpha', 5, undefined);
		configuration.updateRootConfig({ [AgentHostWorkspaceTrustConfigKey]: { enabled: true, trustedUris: [] } });
		const revoked = await service.search([{ folder }], 'alpha', 5, undefined);

		assert.deepStrictEqual({
			untrusted: untrusted.folders[0].outcome,
			trusted: trusted.hits.map(hit => hit.symbol),
			revoked: revoked.folders[0].outcome,
			stored: (await service.store.getFiles(folder.toString())).length,
		}, {
			untrusted: { kind: 'untrusted' },
			trusted: ['alpha'],
			revoked: { kind: 'untrusted' },
			stored: 0,
		});
	});

	test('reads only new and changed files after a restart', async () => {
		writeFiles(folder.fsPath, { 'a.ts': 'export function alpha() { }\n', 'b.ts': 'export function beta() { }\n' });
		const databasePath = join(root, 'index.db');
		const first = createService({ databasePath });
		await first.service.warm({ folder });
		first.service.dispose();

		writeFiles(folder.fsPath, { 'b.ts': 'export function betaChanged() { }\n// longer now\n', 'c.ts': 'export function gamma() { }\n' });
		const readFiles: string[] = [];
		const second = createService({ databasePath, readFiles });
		await second.service.warm({ folder });
		const result = await second.service.search([{ folder }], 'alpha', 5, undefined);

		assert.deepStrictEqual({ readFiles: readFiles.sort(), alphaFromStore: result.hits.map(hit => hit.symbol) }, {
			readFiles: ['b.ts', 'c.ts'],
			alphaFromStore: ['alpha'],
		});
	});

	test('indexes and searches through the worker thread', async () => {
		writeFiles(folder.fsPath, { 'src/worker.ts': 'export function computeChecksum(input: string) {\n\treturn input.length;\n}\n' });
		const logService = new NullLogService();
		const stateManager = disposables.add(new AgentHostStateManager(logService));
		const configuration = disposables.add(new AgentConfigurationService(stateManager, logService));
		configuration.updateRootConfig({ [AgentHostWorkspaceTrustConfigKey]: { enabled: true, trustedUris: [folder.toString()] } });
		const service = disposables.add(new CodebaseIndexService(':memory:', root, undefined, configuration, nullFileMonitor, logService));

		await service.warm({ folder });
		const result = await service.search([{ folder }], 'computeChecksum', 5, undefined);

		assert.deepStrictEqual(result.hits.map(hit => `${hit.relativePath}:${hit.startLine}-${hit.endLine} ${hit.symbol}`), ['src/worker.ts:1-3 computeChecksum']);
	});

	test('formats results with current lines and index progress', async () => {
		writeFiles(folder.fsPath, { 'src/a.ts': 'line one\nexport function alpha() {\n\treturn 1;\n}\n' });

		const text = await formatSearchResult('alpha', [{ folder, relativePath: 'src/a.ts', startLine: 2, endLine: 4, symbol: 'alpha', score: 1 }], [
			{ folder, outcome: { kind: 'searched', status: { indexing: true, indexedFiles: 1, totalFiles: 3, truncated: false } } },
		], false);

		assert.strictEqual(text, [
			'The index of repo is still building (1 of 3 files), so results may be incomplete.',
			'1 results for "alpha":',
			'',
			'src/a.ts:2-4 (alpha)',
			'```ts',
			'export function alpha() {',
			'\treturn 1;',
			'}',
			'```',
		].join('\n'));
	});

	test('boosts symbols named after the query and drops chunks inside a better one', () => {
		const query = splitIdentifierWords('register session');
		const hit = (symbol: string | undefined, startLine: number, endLine: number, score: number) => ({ relativePath: 'a.ts', startLine, endLine, symbol, score });

		assert.deepStrictEqual({
			boosts: [getSymbolBoost('registerSession', query), getSymbolBoost('register', query), getSymbolBoost('SessionRegistry', query), getSymbolBoost('unrelated', query), getSymbolBoost(undefined, query)],
			ranked: rankCodebaseIndexHits([hit('SessionRegistry', 1, 10, 1), hit('register', 2, 4, 0.8), hit(undefined, 20, 30, 0.9)], 'register session', 5).map(entry => entry.symbol ?? 'lines'),
		}, {
			boosts: [3, 2, 1.5, 1, 1],
			ranked: ['register', 'lines'],
		});
	});

	test('chunks uncovered lines into windows and skips binary or minified text', () => {
		const lines = Array.from({ length: 120 }, (_, index) => `line ${index + 1}`);

		assert.deepStrictEqual({
			windows: chunkUncoveredLines(lines, [[51, 60]]).map(chunk => [chunk.startLine, chunk.endLine]),
			indexable: [isIndexableContent('const a = 1;\n'), isIndexableContent('a\0b'), isIndexableContent('x'.repeat(1_001))],
		}, {
			windows: [[1, 50], [61, 110], [111, 120]],
			indexable: [true, false, false],
		});
	});
});
