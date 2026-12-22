/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as fs from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { Worker } from 'worker_threads';
import { Throttler } from '../../../../base/common/async.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Disposable, DisposableMap, toDisposable } from '../../../../base/common/lifecycle.js';
import { FileAccess, Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { rgDiskPath } from '../../../../base/node/ripgrep.js';
import { createDecorator } from '../../../instantiation/common/instantiation.js';
import { ILogService } from '../../../log/common/log.js';
import { AgentHostCodebaseIndexEmbeddingsModelConfigKey, AgentHostCodebaseIndexEmbeddingsUrlConfigKey, AgentHostCodebaseIndexEnabledConfigKey, AgentHostCodebaseIndexGlobalIgnoreConfigKey, AgentHostCodebaseIndexMaxFileSizeConfigKey, AgentHostCodebaseIndexMaxFilesConfigKey, AgentHostWorkspaceTrustConfigKey, platformRootSchema } from '../../common/agentHostSchema.js';
import { isAgentHostWorkspaceTrusted } from '../../common/agentHostWorkspaceTrust.js';
import { IAgentConfigurationService } from '../agentConfigurationService.js';
import { DEFAULT_AGENT_HOST_WATCH_EXCLUDES, IAgentHostFileMonitorService } from '../agentHostFileMonitorService.js';
import { HttpCodebaseIndexEmbeddingClient, type ICodebaseIndexEmbeddingClient } from './codebaseIndexEmbeddingClient.js';
import { CODEBASE_INDEX_ROOT_IGNORE_FILES, getCodebaseIndexBaseIgnoreContent, getCodebaseIndexRipgrepArgs } from './codebaseIndexIgnore.js';
import type { ICodebaseIndexFileRequest, ICodebaseIndexFileResult, ICodebaseIndexHit, ICodebaseIndexWorkerApi, ICodebaseIndexWorkerData, ICodebaseIndexWorkerRequest, ICodebaseIndexWorkerResponse } from './codebaseIndexProtocol.js';
import { getCodebaseIndexTreeSitterRoot } from './codebaseIndexTreeSitter.js';
import { CodebaseIndexStore } from './codebaseIndexStore.js';

/** The worker API as the host sees it: every call crosses the thread boundary. */
export type CodebaseIndexWorkerClient = {
	[K in keyof ICodebaseIndexWorkerApi]: (...args: Parameters<ICodebaseIndexWorkerApi[K]>) => Promise<Awaited<ReturnType<ICodebaseIndexWorkerApi[K]>>>;
};

/** How far one folder's index has come. */
export interface ICodebaseIndexStatus {
	/** Whether files are still being read, so results may miss some of them. */
	readonly indexing: boolean;
	readonly indexedFiles: number;
	readonly totalFiles: number;
	/** Whether the folder has more files than the file limit, so some are never indexed. */
	readonly truncated: boolean;
}

export type CodebaseIndexFolderOutcome =
	| { readonly kind: 'disabled' }
	| { readonly kind: 'untrusted' }
	| { readonly kind: 'unsupported' }
	| { readonly kind: 'searched'; readonly status: ICodebaseIndexStatus };

export interface ICodebaseSearchHit extends ICodebaseIndexHit {
	readonly folder: URI;
}

export interface ICodebaseSearchResult {
	readonly hits: readonly ICodebaseSearchHit[];
	readonly folders: ReadonlyArray<{ readonly folder: URI; readonly outcome: CodebaseIndexFolderOutcome }>;
}

export interface ICodebaseSearchFolder {
	readonly folder: URI;
	/** The folder whose trust applies, such as the repository of a worktree. Defaults to the folder. */
	readonly trustRoot?: URI;
}

export const IAgentHostCodebaseIndexService = createDecorator<IAgentHostCodebaseIndexService>('agentHostCodebaseIndexService');

/**
 * The local codebase index. Each trusted folder is listed with ripgrep under the index's ignore rules, chunked and
 * scored in a worker thread, and kept on disk so a restart reads only changed files. Nothing is indexed for an
 * untrusted folder, and revoking trust deletes the folder's index.
 */
export interface IAgentHostCodebaseIndexService {
	readonly _serviceBrand: undefined;
	isEnabled(): boolean;
	/**
	 * Starts indexing a folder ahead of the first search, when the index is enabled and the folder is trusted. Resolves
	 * once the current indexing pass finishes; failures are logged, not thrown.
	 */
	warm(folder: ICodebaseSearchFolder): Promise<void>;
	search(folders: readonly ICodebaseSearchFolder[], query: string, limit: number, pathPrefix: string | undefined): Promise<ICodebaseSearchResult>;
}

/** Files read per worker request, and files stat-ed at once while looking for changes. */
const INDEX_BATCH_SIZE = 100;
const STAT_CONCURRENCY = 64;
/** Folders the file monitor ignores on top of its defaults; changes there never reach the index. */
const MONITOR_EXCLUDES = [...DEFAULT_AGENT_HOST_WATCH_EXCLUDES, '**/node_modules/**', '**/.venv/**', '**/__pycache__/**'];

class FolderIndex extends Disposable {

	readonly key: string;
	private readonly _known = new Map<string, { mtime: number; size: number; hash: string }>();
	private readonly _sync = this._register(new Throttler());
	private readonly _loaded: Promise<void>;
	private _status: ICodebaseIndexStatus = { indexing: true, indexedFiles: 0, totalFiles: 0, truncated: false };
	private _disposed = false;
	private _lastSync: Promise<void> = Promise.resolve();

	constructor(
		readonly folder: URI,
		readonly trustRoot: URI,
		private readonly _host: CodebaseIndexService,
	) {
		super();
		this.key = folder.toString();
		this._loaded = this._load();
		this.scheduleSync();
		const monitor = _host.fileMonitor.acquire(folder, () => this.scheduleSync(), { excludes: MONITOR_EXCLUDES });
		if (monitor) {
			this._register(monitor);
		}
	}

	get status(): ICodebaseIndexStatus {
		return this._status;
	}

	whenLoaded(): Promise<void> {
		return this._loaded;
	}

	/** Resolves once the latest scheduled indexing pass finishes. */
	whenSynced(): Promise<void> {
		return this._lastSync;
	}

	scheduleSync(): void {
		this._lastSync = this._sync.queue(token => this._syncFiles(token)).catch(error => {
			if (!this._disposed) {
				this._host.logService.warn(`[CodebaseIndex] Indexing ${this.key} failed: ${error}`);
			}
		});
	}

	override dispose(): void {
		this._disposed = true;
		super.dispose();
	}

	private async _load(): Promise<void> {
		const stored = await this._host.store.getFiles(this.key);
		for (const file of stored) {
			this._known.set(file.relativePath, { mtime: file.mtime, size: file.size, hash: file.hash });
		}
		await this._host.worker.load(this.key, stored.filter(file => file.chunksJson !== '[]'));
	}

	private async _syncFiles(token: CancellationToken): Promise<void> {
		await this._loaded;
		const { files, truncated } = await this._host.listFiles(this.folder);
		if (this._disposed || token.isCancellationRequested) {
			return;
		}
		const listed = new Set(files);
		const removed = [...this._known.keys()].filter(path => !listed.has(path));
		if (removed.length) {
			await this._host.worker.remove(this.key, removed);
			await this._host.store.removeFiles(this.key, removed);
			removed.forEach(path => this._known.delete(path));
		}
		const changed = await this._findChanged(files);
		this._status = { indexing: changed.length > 0, indexedFiles: files.length - changed.length, totalFiles: files.length, truncated };
		const maxFileSize = this._host.getMaxFileSize();
		for (let start = 0; start < changed.length; start += INDEX_BATCH_SIZE) {
			if (this._disposed || token.isCancellationRequested) {
				return;
			}
			const results = await this._host.attachEmbeddings(await this._host.worker.index(this.key, changed.slice(start, start + INDEX_BATCH_SIZE), maxFileSize));
			if (this._disposed) {
				return;
			}
			await this._host.store.updateFiles(this.key, results);
			const embedded = results.filter(result => result.chunks?.some(chunk => chunk.embedding?.length));
			if (embedded.length) {
				await this._host.worker.load(this.key, embedded.map(result => ({ relativePath: result.relativePath, chunksJson: JSON.stringify(result.chunks) })));
			}
			for (const result of results) {
				this._known.set(result.relativePath, { mtime: result.mtime, size: result.size, hash: result.hash });
			}
			this._status = { ...this._status, indexedFiles: this._status.indexedFiles + results.length };
		}
		this._status = { ...this._status, indexing: false };
	}

	/** The listed files whose time or size differ from what is stored, or that are new. */
	private async _findChanged(files: readonly string[]): Promise<ICodebaseIndexFileRequest[]> {
		const changed: ICodebaseIndexFileRequest[] = [];
		for (let start = 0; start < files.length; start += STAT_CONCURRENCY) {
			await Promise.all(files.slice(start, start + STAT_CONCURRENCY).map(async relativePath => {
				const absolutePath = URI.joinPath(this.folder, relativePath).fsPath;
				const stat = await fs.promises.stat(absolutePath).catch(() => undefined);
				if (!stat?.isFile()) {
					return;
				}
				const known = this._known.get(relativePath);
				const mtime = Math.floor(stat.mtimeMs);
				if (!known || known.mtime !== mtime || known.size !== stat.size) {
					changed.push({ relativePath, absolutePath, mtime, size: stat.size, knownHash: known?.hash });
				}
			}));
		}
		return changed;
	}
}

export class CodebaseIndexService extends Disposable implements IAgentHostCodebaseIndexService {

	declare readonly _serviceBrand: undefined;

	readonly store: CodebaseIndexStore;
	readonly worker: CodebaseIndexWorkerClient;
	private readonly _folders = this._register(new DisposableMap<string, FolderIndex>());
	/** Folders asked for while untrusted or disabled, indexed once that changes. */
	private readonly _requested = new Map<string, ICodebaseSearchFolder>();
	private readonly _baseIgnoreFile: string;
	private _baseIgnoreContent: string | undefined;

	constructor(
		databasePath: string,
		storageDirectory: string | undefined,
		worker: CodebaseIndexWorkerClient | undefined,
		@IAgentConfigurationService private readonly _configurationService: IAgentConfigurationService,
		@IAgentHostFileMonitorService public readonly fileMonitor: IAgentHostFileMonitorService,
		@ILogService public readonly logService: ILogService,
		private readonly _embeddingClientFactory: (url: string, model: string) => ICodebaseIndexEmbeddingClient = (url, model) => new HttpCodebaseIndexEmbeddingClient(url, model, logService),
	) {
		super();
		this.store = new CodebaseIndexStore(databasePath);
		this._register(toDisposable(() => void this.store.close()));
		this.worker = worker ?? this._register(new CodebaseIndexWorkerThread(logService, () => this._reloadFolders())).client;
		this._baseIgnoreFile = join(storageDirectory ?? tmpdir(), storageDirectory ? 'codebase-index.ignore' : `codebase-index-${generateUuid()}.ignore`);
		this._register(toDisposable(() => void fs.promises.rm(this._baseIgnoreFile, { force: true }).catch(() => undefined)));
		this._register(this._configurationService.onDidRootConfigChange(() => this._onDidChangeConfiguration()));
	}

	isEnabled(): boolean {
		return this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexEnabledConfigKey) !== false;
	}

	async warm(folder: ICodebaseSearchFolder): Promise<void> {
		const index = this._getFolder(folder);
		if (index instanceof FolderIndex) {
			await index.whenSynced();
		}
	}

	async search(folders: readonly ICodebaseSearchFolder[], query: string, limit: number, pathPrefix: string | undefined): Promise<ICodebaseSearchResult> {
		const hits: ICodebaseSearchHit[] = [];
		const outcomes: Array<{ folder: URI; outcome: CodebaseIndexFolderOutcome }> = [];
		const queryEmbedding = await this._embedQuery(query);
		for (const request of folders) {
			const index = this._getFolder(request);
			if (!(index instanceof FolderIndex)) {
				outcomes.push({ folder: request.folder, outcome: { kind: index } });
				continue;
			}
			await index.whenLoaded();
			for (const hit of await this.worker.search(index.key, query, limit, pathPrefix, queryEmbedding)) {
				hits.push({ ...hit, folder: request.folder });
			}
			outcomes.push({ folder: request.folder, outcome: { kind: 'searched', status: index.status } });
		}
		hits.sort((a, b) => b.score - a.score);
		return { hits: hits.slice(0, limit), folders: outcomes };
	}

	/**
	 * Attaches dense vectors to newly chunked files when an embeddings URL is configured.
	 * Failures leave chunks unchanged so lexical search still works.
	 */
	async attachEmbeddings(results: readonly ICodebaseIndexFileResult[]): Promise<ICodebaseIndexFileResult[]> {
		const client = this._embeddingClient();
		if (!client) {
			return [...results];
		}
		const out: ICodebaseIndexFileResult[] = [];
		for (const result of results) {
			if (!result.chunks?.length) {
				out.push(result);
				continue;
			}
			const vectors = await client.embed(result.chunks.map(chunk => chunk.text));
			if (!vectors || vectors.length !== result.chunks.length) {
				out.push(result);
				continue;
			}
			out.push({
				...result,
				chunks: result.chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] })),
			});
		}
		return out;
	}

	getMaxFileSize(): number {
		return this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexMaxFileSizeConfigKey) ?? 1_048_576;
	}

	private _embeddingClient(): ICodebaseIndexEmbeddingClient | undefined {
		const url = this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexEmbeddingsUrlConfigKey)?.trim()
			|| process.env.NEXUS_CODEBASE_EMBEDDINGS_URL?.trim();
		if (!url) {
			return undefined;
		}
		const model = this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexEmbeddingsModelConfigKey)?.trim()
			|| process.env.NEXUS_CODEBASE_EMBEDDINGS_MODEL?.trim()
			|| 'nomic-embed-text-v1.5';
		return this._embeddingClientFactory(url, model);
	}

	private async _embedQuery(query: string): Promise<readonly number[] | undefined> {
		const client = this._embeddingClient();
		if (!client || !query.trim()) {
			return undefined;
		}
		const vectors = await client.embed([query]);
		return vectors?.[0];
	}

	/** Lists a folder's files under the index's ignore rules, relative to the folder, up to the file limit. */
	async listFiles(folder: URI): Promise<{ files: string[]; truncated: boolean }> {
		const content = getCodebaseIndexBaseIgnoreContent(this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexGlobalIgnoreConfigKey) ?? []);
		if (content !== this._baseIgnoreContent) {
			await fs.promises.mkdir(join(this._baseIgnoreFile, '..'), { recursive: true });
			await fs.promises.writeFile(this._baseIgnoreFile, content);
			this._baseIgnoreContent = content;
		}
		const rootIgnoreFiles: string[] = [];
		for (const name of CODEBASE_INDEX_ROOT_IGNORE_FILES) {
			const path = URI.joinPath(folder, name).fsPath;
			if (await fs.promises.access(path).then(() => true, () => false)) {
				rootIgnoreFiles.push(path);
			}
		}
		const maxFiles = this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexMaxFilesConfigKey) ?? 50_000;
		const args = getCodebaseIndexRipgrepArgs({ baseIgnoreFile: this._baseIgnoreFile, rootIgnoreFiles });
		return runRipgrep(await rgDiskPath(), args, folder.fsPath, maxFiles);
	}

	/** The folder's index, or why there is none. */
	private _getFolder(request: ICodebaseSearchFolder): FolderIndex | 'disabled' | 'untrusted' | 'unsupported' {
		if (request.folder.scheme !== Schemas.file) {
			return 'unsupported';
		}
		const key = request.folder.toString();
		const existing = this._folders.get(key);
		if (existing) {
			return existing;
		}
		this._requested.set(key, request);
		if (!this.isEnabled()) {
			return 'disabled';
		}
		const trustRoot = request.trustRoot ?? request.folder;
		if (!this._isTrusted(trustRoot)) {
			return 'untrusted';
		}
		const index = new FolderIndex(request.folder, trustRoot, this);
		this._folders.set(key, index);
		return index;
	}

	private _isTrusted(resource: URI): boolean {
		return isAgentHostWorkspaceTrusted(resource, this._configurationService.getRootValue(platformRootSchema, AgentHostWorkspaceTrustConfigKey));
	}

	/** A restarted worker starts empty, so every folder loads its stored index into it again. */
	private _reloadFolders(): void {
		for (const [key, index] of [...this._folders]) {
			this._folders.deleteAndDispose(key);
			this._getFolder({ folder: index.folder, trustRoot: index.trustRoot });
		}
	}

	private _onDidChangeConfiguration(): void {
		const enabled = this.isEnabled();
		for (const [key, index] of [...this._folders]) {
			if (!enabled || !this._isTrusted(index.trustRoot)) {
				// Revoking trust or turning the index off deletes what was stored for the folder.
				this._folders.deleteAndDispose(key);
				void this.worker.drop(key);
				void this.store.removeFolder(key);
			} else {
				// The ignore rules or limits may have changed; the sync only reads what differs.
				index.scheduleSync();
			}
		}
		if (enabled) {
			for (const request of this._requested.values()) {
				this._getFolder(request);
			}
		}
	}
}

/** Runs ripgrep and collects the listed paths, normalized to `/`, stopping at `maxFiles`. */
function runRipgrep(rgPath: string, args: readonly string[], cwd: string, maxFiles: number): Promise<{ files: string[]; truncated: boolean }> {
	return new Promise((resolve, reject) => {
		const child = cp.spawn(rgPath, args, { cwd });
		const files: string[] = [];
		let buffer = '';
		let truncated = false;
		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (chunk: string) => {
			if (truncated) {
				return;
			}
			buffer += chunk;
			let newline: number;
			while ((newline = buffer.indexOf('\n')) >= 0) {
				const line = buffer.slice(0, newline).replace(/\r$/, '');
				buffer = buffer.slice(newline + 1);
				if (!line) {
					continue;
				}
				if (files.length >= maxFiles) {
					truncated = true;
					child.kill();
					break;
				}
				files.push(line.replace(/\\/g, '/').replace(/^\.\//, ''));
			}
		});
		child.on('error', reject);
		// Ripgrep exits with 1 when it lists nothing and 2 when some paths could not be read; both still list what they can.
		child.on('close', () => resolve({ files, truncated }));
	});
}

/** Owns the worker thread, restarting it after a crash up to three times, like `NodeWorkerDiffComputeService`. */
class CodebaseIndexWorkerThread extends Disposable {

	private _worker: Worker | undefined;
	private _failures = 0;
	private _nextId = 1;
	private readonly _pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

	readonly client: CodebaseIndexWorkerClient = {
		load: (...args) => this._call('load', args),
		index: (...args) => this._call('index', args),
		remove: (...args) => this._call('remove', args),
		search: (...args) => this._call('search', args),
		drop: (...args) => this._call('drop', args),
	};

	constructor(
		private readonly _logService: ILogService,
		private readonly _onDidRestart: () => void,
	) {
		super();
		this._register(toDisposable(() => this._terminate(new Error('Codebase index worker disposed'))));
	}

	private _call<T>(fn: ICodebaseIndexWorkerRequest['fn'], args: readonly unknown[]): Promise<T> {
		const worker = this._ensureWorker();
		const id = this._nextId++;
		return new Promise<T>((resolve, reject) => {
			this._pending.set(id, { resolve: value => resolve(value as T), reject });
			worker.postMessage({ id, fn, args } satisfies ICodebaseIndexWorkerRequest);
		});
	}

	private _ensureWorker(): Worker {
		if (this._failures >= 3) {
			throw new Error('Codebase index worker failed too many times');
		}
		if (!this._worker) {
			const worker = new Worker(FileAccess.asFileUri('vs/platform/agentHost/node/codebaseIndex/codebaseIndexWorkerMain.js').fsPath, { name: 'Codebase index worker', workerData: { treeSitterRoot: getCodebaseIndexTreeSitterRoot() } satisfies ICodebaseIndexWorkerData });
			worker.on('message', (response: ICodebaseIndexWorkerResponse) => {
				const pending = this._pending.get(response.id);
				this._pending.delete(response.id);
				if (response.err) {
					const error = new Error(response.err.message);
					error.stack = response.err.stack;
					pending?.reject(error);
				} else {
					pending?.resolve(response.res);
				}
			});
			worker.on('error', error => {
				this._logService.error('[CodebaseIndex] Worker error', error);
				this._failures++;
				this._terminate(error);
				if (this._failures < 3) {
					this._onDidRestart();
				}
			});
			this._worker = worker;
		}
		return this._worker;
	}

	private _terminate(error: Error): void {
		void this._worker?.terminate();
		this._worker = undefined;
		for (const pending of this._pending.values()) {
			pending.reject(error);
		}
		this._pending.clear();
	}
}
