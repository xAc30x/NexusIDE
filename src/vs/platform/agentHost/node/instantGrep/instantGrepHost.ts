/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { Worker } from 'worker_threads';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../base/common/network.js';
import { isEqual, isEqualOrParent } from '../../../../base/common/extpath.js';
import { isAbsolute, join, resolve } from '../../../../base/common/path.js';
import { isLinux } from '../../../../base/common/platform.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { rgDiskPath } from '../../../../base/node/ripgrep.js';
import type { IInstantGrepStatus } from '../../common/instantGrep.js';
import { getCodebaseIndexBaseIgnoreContent } from '../codebaseIndex/codebaseIndexIgnore.js';
import type { IInstantGrepBuildRequest, InstantGrepBuildResult } from './instantGrepBuild.js';
import { DOCUMENT_BINARY, DOCUMENT_MUST_SCAN, InstantGrepIndexReader, readMetadata } from './instantGrepFormat.js';
import { cacheDirectory, chooseCachedSha, diffNameStatus, driftedFrom, findGitRoot, gitHead, listSubmodules, listTrackedIgnored, listUntracked, trackedIgnoreSources } from './instantGrepGit.js';
import { InstantGrepIgnore, readIgnoreTexts } from './instantGrepIgnore.js';
import { buildCovering, gramBucket, literalGroups } from './instantGrepNgrams.js';
import { grepFiles, scanFiles, scanGrep, type IGrepMatch, type IGrepQuery, type IRipgrepContext } from './instantGrepScan.js';
import { hasOwnIgnoreFiles, inScope, regularFiles, relativeTo, reportPath, SearchScope, type GlobMatcher } from './instantGrepScope.js';
import type { InstantGrepWorkerResponse } from './instantGrepWorkerMain.js';

const MAX_RESULTS = 200;
/** A repository with more indexable files or text than this is answered by the direct scan. */
const MAX_INDEX_FILES = 250_000;
const MAX_INDEX_TEXT_BYTES = 512 * 1024 * 1024;
/** How long a failed build waits before the same commit is tried again. */
const BUILD_RETRY_MS = 10 * 60 * 1000;

export interface IInstantGrepHostOptions {
	/** Builds one index. Defaults to a worker thread per build. */
	readonly builder?: (request: IInstantGrepBuildRequest) => Promise<InstantGrepBuildResult>;
	/** Fixed bucket count, so tests can force gram collisions. */
	readonly buckets?: number;
	/** Patterns from `chat.agentHost.codebaseIndex.globalIgnore`, applied like the codebase index applies them. */
	readonly globalIgnore?: () => readonly string[];
	readonly onError?: (message: string, error: unknown) => void;
}

export interface IInstantGrepRequest {
	readonly kind: 'grep' | 'glob';
	readonly roots: readonly string[];
	readonly paths?: readonly string[];
	readonly pattern: string;
	readonly glob?: string;
	readonly caseInsensitive?: boolean;
	/** Index Repositories for Instant Grep. When off, the direct scan answers. */
	readonly enabled: boolean;
	/** Restricted Mode: no git runs and nothing is written; the direct scan answers. */
	readonly restricted: boolean;
}

export interface IInstantGrepResult {
	readonly text: string;
	/** `index` when every part of the answer came from an index, otherwise `scan`. */
	readonly source: 'index' | 'scan';
}

const TOOL_NAMES = new Set(['grep', 'glob', 'Grep', 'Glob']);

export function isInstantGrepToolName(name: string): boolean {
	return TOOL_NAMES.has(name);
}

export function instantGrepKind(name: string): 'grep' | 'glob' {
	return name.toLowerCase() === 'glob' ? 'glob' : 'grep';
}

export function instantGrepRequestFromRecord(kind: 'grep' | 'glob', roots: readonly string[], args: Record<string, unknown> | undefined, enabled: boolean, restricted: boolean): IInstantGrepRequest {
	const record = args ?? {};
	const pathValue = record.path ?? record.paths;
	const paths = typeof pathValue === 'string'
		? [pathValue]
		: Array.isArray(pathValue) ? pathValue.filter((entry): entry is string => typeof entry === 'string') : undefined;
	return {
		kind,
		roots,
		paths,
		pattern: typeof record.pattern === 'string' ? record.pattern : '',
		glob: typeof record.glob === 'string' ? record.glob : undefined,
		caseInsensitive: record['-i'] === true || record.caseInsensitive === true,
		enabled,
		restricted,
	};
}

type LayerKind = 'add' | 'modify' | 'delete';

/** Edits on top of an indexed commit, keyed by path relative to the checkout, and the nested checkouts in it. */
interface IWorktreeLayer {
	readonly kinds: ReadonlyMap<string, LayerKind>;
	readonly checkouts: readonly string[];
}

/** What one scope contributed, with absolute paths; the request decides how they are written. */
interface IScopeResult {
	readonly matches: readonly IGrepMatch[];
	readonly paths: readonly string[];
	readonly truncated: boolean;
	readonly invalidPattern?: string;
	readonly source: 'index' | 'scan';
}

/**
 * Instant Grep. Each git checkout is indexed once per commit in a worker thread, under the common git dir, so linked
 * worktrees share the cache. A query reads the index of the commit and the worktree layer, which git lists afresh on
 * every query, so edits by the user and by agents are seen at once. Until an index can answer, and when the setting is
 * off, the folder is not a git checkout, Restricted Mode is on or the pattern has no literal to look up, the direct scan
 * answers with ripgrep under the same ignore rules.
 */
export class InstantGrepHost extends Disposable {

	private readonly _repos = new Map<string, RepoIndex>();
	private readonly _gitRoots = new Map<string, Promise<string | undefined>>();
	private readonly _workers = new Set<Worker>();
	private readonly _baseIgnoreFile = join(tmpdir(), `instant-grep-${generateUuid()}.ignore`);
	private _baseIgnoreContent: Promise<void> | undefined;
	private _baseIgnoreWritten: string | undefined;
	private _rgPath: Promise<string> | undefined;

	constructor(private readonly _options: IInstantGrepHostOptions = {}) {
		super();
		this._register(toDisposable(() => {
			for (const repo of this._repos.values()) {
				repo.dispose();
			}
			this._repos.clear();
			for (const worker of this._workers) {
				void worker.terminate();
			}
			this._workers.clear();
			void fs.rm(this._baseIgnoreFile, { force: true }).catch(() => undefined);
		}));
	}

	/**
	 * Loads or builds the index of the checkout that holds `root` and of its submodules, and resolves once they can
	 * answer. Restricted Mode returns at once, without running git or writing anything.
	 */
	async open(root: string, options?: { readonly restricted?: boolean }): Promise<void> {
		if (options?.restricted) {
			return;
		}
		const gitRoot = await this._gitRoot(root);
		if (!gitRoot) {
			return;
		}
		const repo = this._repo(gitRoot);
		await repo.whenReady();
		for (const submodule of await repo.submodules()) {
			const child = await this._gitRoot(join(gitRoot, submodule));
			if (child && child !== gitRoot) {
				await this._repo(child).whenReady();
			}
		}
	}

	/** The commit and worktree document counts of the checkout that holds `root`, for the renderer. */
	async status(root: string): Promise<IInstantGrepStatus> {
		const gitRoot = await this._gitRoot(root);
		const repo = gitRoot ? this._repos.get(gitRoot) : undefined;
		const reader = repo?.reader;
		if (!repo || !reader) {
			return { commitDocuments: 0, worktreeDocuments: 0 };
		}
		const layer = await repo.layer(reader, await this._ignore(repo.root));
		let worktreeDocuments = 0;
		for (const kind of layer.kinds.values()) {
			if (kind !== 'delete') {
				worktreeDocuments++;
			}
		}
		return { commitDocuments: reader.paths.length, worktreeDocuments };
	}

	async search(request: IInstantGrepRequest): Promise<IInstantGrepResult> {
		if (request.roots.length === 0 || !request.pattern) {
			return { text: emptyText(request.kind), source: 'scan' };
		}
		// Git reports real paths, so roots and scopes are compared as real paths too. A scope must stay inside a root
		// once symbolic links are followed: these tools run without a permission prompt.
		const roots = await Promise.all(request.roots.map(realPath));
		const scopes: { root: string; scope: string }[] = [];
		const outside: string[] = [];
		for (const path of request.paths?.length ? request.paths : roots) {
			const scope = await realPath(isAbsolute(path) ? path : join(roots[0], path));
			const root = roots.find(candidate => isEqualOrParent(scope, candidate, !isLinux));
			if (root) {
				scopes.push({ root, scope });
			} else {
				outside.push(path);
			}
		}
		if (outside.length > 0) {
			return { text: `Path is outside the working directories: ${outside.join(', ')}`, source: 'scan' };
		}
		const globalIgnore = this._options.globalIgnore?.() ?? [];
		const searchScopes = new Map<string, Promise<SearchScope>>();
		const parts: IScopeResult[] = [];
		for (const { root, scope } of scopes) {
			let searchScope = searchScopes.get(root);
			if (!searchScope) {
				searchScope = SearchScope.create(root, globalIgnore);
				searchScopes.set(root, searchScope);
			}
			parts.push(await this._searchScope(request, await searchScope, scope));
		}
		const invalid = parts.find(part => part.invalidPattern);
		const source = parts.every(part => part.source === 'index') ? 'index' : 'scan';
		if (invalid) {
			return { text: `Invalid regular expression: ${invalid.invalidPattern}`, source };
		}
		const truncated = parts.some(part => part.truncated);
		const report = (path: string) => reportPath(roots[0], path);
		const text = request.kind === 'grep'
			? formatMatches(uniqueMatches(parts.flatMap(part => part.matches)).map(match => ({ ...match, path: report(match.path) })), truncated)
			: formatPaths(parts.flatMap(part => part.paths.map(report)), truncated);
		return { text, source };
	}

	/** Answers for the files under `path` from the index or the Direct scan, plus the files a literal `!` rule brings back. */
	private async _searchScope(request: IInstantGrepRequest, scope: SearchScope, path: string): Promise<IScopeResult> {
		const scopeRel = relativeTo(scope.workingDirectory, path);
		if (scopeRel && !scope.keeps(scopeRel, await isDirectory(path))) {
			// Ripgrep reads an explicitly named path whatever its ignore files say, so a left-out one is answered here.
			return { matches: [], paths: [], truncated: false, source: 'scan' };
		}
		const [answer, extras] = await Promise.all([this._answer(request, scope, path), scope.extras(scopeRel)]);
		if (extras.length === 0 || answer.invalidPattern) {
			return answer;
		}
		const files = await regularFiles(extras.map(extra => join(scope.workingDirectory, extra)));
		return mergeScopeResults([answer, await this._searchFiles(request, scope, files, answer.source)]);
	}

	private async _answer(request: IInstantGrepRequest, scope: SearchScope, path: string): Promise<IScopeResult> {
		// Trust and the setting are checked before any git command runs in the folder.
		if (!request.enabled || request.restricted) {
			return this._scan(request, scope, path);
		}
		const [rootGit, scopeGit] = await Promise.all([this._gitRoot(scope.workingDirectory), this._gitRoot(path)]);
		if (!scopeGit) {
			return this._scan(request, scope, path);
		}
		// A nested checkout that is not a submodule of the root's checkout is outside its index.
		if (rootGit && scopeGit !== rootGit && !(await this._repo(rootGit).submodules()).includes(relativeTo(rootGit, scopeGit))) {
			return this._scan(request, scope, path);
		}
		try {
			return await this._searchRepo(request, scope, scopeGit, path);
		} catch (error) {
			// The index is an optimization; when it fails, the scan still answers.
			this._options.onError?.(`[InstantGrep] The index could not answer for ${scopeGit}; the direct scan answered`, error);
			return this._scan(request, scope, path);
		}
	}

	/** The index of the checkout at `gitRoot` answers for the files under `path`, matched through `scope`. */
	private async _searchRepo(request: IInstantGrepRequest, scope: SearchScope, gitRoot: string, path: string): Promise<IScopeResult> {
		// Git and the file system can spell the same folder in another case on Windows and macOS.
		if (!isEqual(gitRoot, scope.top, !isLinux) && await hasOwnIgnoreFiles(gitRoot)) {
			// A submodule's own ignore files do not count from the parent, but its index was built under them.
			return this._scan(request, scope, path);
		}
		const repo = this._repo(gitRoot);
		const reader = await repo.current();
		if (!reader) {
			return this._scan(request, scope, path);
		}
		const layer = this._ignore(gitRoot).then(ignore => repo.layer(reader, ignore));
		const kinds = layer.then(worktree => worktree.kinds);
		// Marked handled here; every path below still awaits it and sees a failure.
		layer.catch(() => undefined);
		kinds.catch(() => undefined);
		const scopeRel = relativeTo(gitRoot, path);
		// Index paths are relative to the checkout; rules and globs apply relative to the working directory.
		const toWorking = scope.fromBase(gitRoot);
		const rules = scope.rulesLeftAfter(gitRoot);
		const keeps = (matcher: GlobMatcher | undefined) => (indexPath: string) => {
			if (!inScope(indexPath, scopeRel)) {
				return false;
			}
			const workingPath = toWorking(indexPath);
			return workingPath !== undefined && (!rules || rules(workingPath)) && (!matcher || matcher(workingPath));
		};
		// A file of the worktree layer can be a symbolic link; the commit's files are regular files.
		const toFiles = async (indexPaths: readonly string[]) => {
			const changed = await kinds;
			const fromWorktree = await regularFiles(indexPaths.filter(indexPath => changed.has(indexPath)).map(indexPath => join(gitRoot, indexPath)));
			return [...indexPaths.filter(indexPath => !changed.has(indexPath)).map(indexPath => join(gitRoot, indexPath)), ...fromWorktree];
		};
		let result: IScopeResult;
		if (request.kind === 'glob') {
			const paths = await toFiles(repo.visiblePaths(reader, await kinds).filter(keeps(scope.globMatcher(request.pattern))));
			result = { matches: [], paths, truncated: false, source: 'index' };
		} else {
			const candidates = await repo.grepCandidates(reader, kinds, request);
			if (!candidates) {
				// No literal to look up, or a case-insensitive search: every file is a candidate, and ripgrep reads them faster.
				return this._scan(request, scope, path);
			}
			const files = await toFiles(candidates.filter(keeps(request.glob ? scope.globMatcher(request.glob) : undefined)));
			const run = await grepFiles(await this._ripgrep(), files, request);
			result = { matches: run.matches, paths: [], truncated: run.truncated, invalidPattern: run.invalidPattern, source: 'index' };
		}
		// Submodules have indexes of their own, searched under their path in the parent unless the rules leave it out.
		const parts = [result];
		for (const submodule of await repo.submodules()) {
			const subRoot = join(gitRoot, submodule);
			const subScope = inScope(scopeRel, submodule) ? path : inScope(submodule, scopeRel) ? subRoot : undefined;
			const subWorking = toWorking(submodule);
			if (subScope && subWorking !== undefined && scope.keeps(subWorking, true) && await this._gitRoot(subRoot) === subRoot) {
				parts.push(await this._searchRepo(request, scope, subRoot, subScope));
			}
		}
		// A nested checkout that is not a submodule has no index here; the Direct scan searches it, as from the parent.
		for (const checkout of (await layer).checkouts) {
			const checkoutRoot = join(gitRoot, checkout);
			const checkoutScope = inScope(scopeRel, checkout) ? path : inScope(checkout, scopeRel) ? checkoutRoot : undefined;
			const checkoutWorking = toWorking(checkout);
			if (checkoutScope && checkoutWorking !== undefined && scope.keeps(checkoutWorking, true)) {
				parts.push(await this._scan(request, scope, checkoutScope));
			}
		}
		return mergeScopeResults(parts);
	}

	/**
	 * The Direct scan: ripgrep run at the top level of `scope`, where its `--ignore-file` patterns anchor. A glob, and
	 * ignore files of the working directory's own, are applied to a listing before ripgrep reads anything, by the same
	 * rules as the index applies them.
	 */
	private async _scan(request: IInstantGrepRequest, scope: SearchScope, path: string): Promise<IScopeResult> {
		const context = await this._ripgrep();
		const top = scope.top;
		const pathArg = relativeTo(top, path) || '.';
		const query: IGrepQuery = { pattern: request.pattern, caseInsensitive: request.caseInsensitive };
		const globPattern = request.kind === 'glob' ? request.pattern : request.glob;
		const rules = scope.rulesLeftAfter(top);
		if (globPattern || rules) {
			// Ripgrep's `--glob` does not apply to files named on its command line, so the rules are applied here.
			const matcher = globPattern ? scope.globMatcher(globPattern) : undefined;
			const toWorking = scope.fromBase(top);
			const listed = await scanFiles(context, top, pathArg);
			const kept: string[] = [];
			for (const file of listed.paths) {
				const workingPath = toWorking(file);
				if (workingPath !== undefined && (!rules || rules(workingPath)) && (!matcher || matcher(workingPath))) {
					kept.push(join(top, file));
				}
			}
			if (request.kind === 'glob') {
				return { matches: [], paths: kept, truncated: listed.truncated, source: 'scan' };
			}
			const run = await grepFiles(context, kept, query);
			return { matches: run.matches, paths: [], truncated: listed.truncated || run.truncated, invalidPattern: run.invalidPattern, source: 'scan' };
		}
		const run = await scanGrep(context, top, pathArg, query);
		return { matches: run.matches.map(match => ({ ...match, path: join(top, match.path) })), paths: [], truncated: run.truncated, invalidPattern: run.invalidPattern, source: 'scan' };
	}

	/** Searches exactly `files`, absolute regular files under the working directory, under the request's glob. */
	private async _searchFiles(request: IInstantGrepRequest, scope: SearchScope, files: readonly string[], source: 'index' | 'scan'): Promise<IScopeResult> {
		const globPattern = request.kind === 'glob' ? request.pattern : request.glob;
		const matcher = globPattern ? scope.globMatcher(globPattern) : undefined;
		const kept = matcher ? files.filter(file => matcher(relativeTo(scope.workingDirectory, file))) : [...files];
		if (request.kind === 'glob') {
			return { matches: [], paths: kept, truncated: false, source };
		}
		const run = await grepFiles(await this._ripgrep(), kept, request);
		return { matches: run.matches, paths: [], truncated: run.truncated, invalidPattern: run.invalidPattern, source };
	}

	private _repo(gitRoot: string): RepoIndex {
		let repo = this._repos.get(gitRoot);
		if (!repo) {
			repo = new RepoIndex(gitRoot, {
				build: request => this._build(request),
				ignoreTexts: root => this._ignoreTexts(root),
				buckets: this._options.buckets,
				onError: (message, error) => this._options.onError?.(message, error),
			});
			this._repos.set(gitRoot, repo);
		}
		return repo;
	}

	/** The checkout root of `path`, a folder or a file. Only found roots are remembered, so `git init` is picked up. */
	private _gitRoot(path: string): Promise<string | undefined> {
		const key = resolve(path);
		let root = this._gitRoots.get(key);
		if (!root) {
			root = findGitRoot(key);
			this._gitRoots.set(key, root);
			void root.then(found => {
				if (!found) {
					this._gitRoots.delete(key);
				}
			});
		}
		return root;
	}

	private _ignoreTexts(root: string): Promise<string[]> {
		return readIgnoreTexts(root, this._options.globalIgnore?.() ?? []);
	}

	private async _ignore(root: string): Promise<InstantGrepIgnore> {
		return InstantGrepIgnore.fromTexts(await this._ignoreTexts(root));
	}

	private async _ripgrep(): Promise<IRipgrepContext> {
		this._rgPath ??= rgDiskPath();
		const content = getCodebaseIndexBaseIgnoreContent(this._options.globalIgnore?.() ?? []);
		if (this._baseIgnoreWritten !== content) {
			this._baseIgnoreContent = fs.writeFile(this._baseIgnoreFile, content).then(() => { this._baseIgnoreWritten = content; });
		}
		await this._baseIgnoreContent;
		return { rgPath: await this._rgPath, baseIgnoreFile: this._baseIgnoreFile };
	}

	private _build(request: IInstantGrepBuildRequest): Promise<InstantGrepBuildResult> {
		if (this._options.builder) {
			return this._options.builder(request);
		}
		return new Promise((resolvePromise, reject) => {
			const worker = new Worker(FileAccess.asFileUri('vs/platform/agentHost/node/instantGrep/instantGrepWorkerMain.js').fsPath, { name: 'Instant Grep indexer', workerData: request });
			this._workers.add(worker);
			let settled = false;
			const settle = (action: () => void) => {
				if (!settled) {
					settled = true;
					this._workers.delete(worker);
					action();
				}
			};
			worker.once('message', (response: InstantGrepWorkerResponse) => settle(() => {
				if (response.kind === 'result') {
					resolvePromise(response.result);
				} else {
					const error = new Error(response.message);
					error.stack = response.stack;
					reject(error);
				}
			}));
			worker.once('error', error => settle(() => reject(error)));
			worker.once('exit', code => settle(() => reject(new Error(`Instant Grep indexer exited with code ${code}`))));
		});
	}
}

interface IRepoIndexHost {
	build(request: IInstantGrepBuildRequest): Promise<InstantGrepBuildResult>;
	ignoreTexts(root: string): Promise<string[]>;
	readonly buckets: number | undefined;
	onError(message: string, error: unknown): void;
}

/** The index of one checkout: the reader for an acceptable commit, and the build that replaces it. */
class RepoIndex {

	private _reader: InstantGrepIndexReader | undefined;
	private _build: Promise<void> | undefined;
	private _failure: { readonly head: string; readonly at: number; readonly permanent: boolean } | undefined;
	private readonly _drift = new Map<string, boolean>();
	private _submodules: { readonly head: string; readonly paths: Promise<string[]> } | undefined;
	/**
	 * Tracked files that git's ignore rules list, kept per checkout rather than in the shared index because linked
	 * worktrees can differ in them. Listed again when the fingerprint of what decides them changes.
	 */
	private _trackedIgnored: { readonly key: string; readonly paths: Promise<ReadonlySet<string>> } | undefined;
	private _trackedIgnoreSources: Promise<string[]> | undefined;
	private _disposed = false;

	constructor(readonly root: string, private readonly _host: IRepoIndexHost) { }

	get reader(): InstantGrepIndexReader | undefined {
		return this._reader;
	}

	/** The reader that can answer for the current commit, or `undefined` while one is built in the background. */
	async current(): Promise<InstantGrepIndexReader | undefined> {
		const head = await gitHead(this.root);
		if (!head) {
			return undefined;
		}
		const reader = this._reader;
		// Concurrent calls may all find it stale; only the first retires it. A query still reading from it falls back to the scan.
		if (reader && !(await this._usable(reader, head)) && this._reader === reader) {
			this._reader = undefined;
			void reader.dispose();
		}
		if (!this._reader && !this._build && !this._shouldWait(head)) {
			this._build = this._load(head).finally(() => this._build = undefined);
		}
		return this._reader;
	}

	/** Resolves once the current commit has a reader, or its build failed. */
	async whenReady(): Promise<void> {
		await this.current();
		await this._build;
	}

	async submodules(): Promise<string[]> {
		const head = await gitHead(this.root);
		if (!head) {
			return [];
		}
		if (this._submodules?.head !== head) {
			this._submodules = { head, paths: listSubmodules(this.root, head) };
		}
		return this._submodules.paths;
	}

	/**
	 * The worktree layer over the reader's commit: tracked changes, untracked files and nested checkouts, listed afresh.
	 * The files a literal `!` rule brings back are added by the Search scope, for the index and the Direct scan alike.
	 */
	async layer(reader: InstantGrepIndexReader, ignore: InstantGrepIgnore): Promise<IWorktreeLayer> {
		const [changes, untracked] = await Promise.all([diffNameStatus(this.root, reader.sha), listUntracked(this.root)]);
		const gitIgnored = await this._trackedIgnoredPaths(reader.sha, [...changes.flatMap(change => change.oldPath ? [change.path, change.oldPath] : [change.path]), ...untracked.files]);
		const layer = new Map<string, LayerKind>();
		const present = (path: string) => {
			// Ripgrep skips a tracked file that git's ignore rules list, so the index leaves it out too.
			if (ignore.ignores(path) || gitIgnored.has(path)) {
				if (reader.id(path) !== undefined) {
					layer.set(path, 'delete');
				}
			} else {
				layer.set(path, reader.id(path) !== undefined ? 'modify' : 'add');
			}
		};
		for (const change of changes) {
			if (change.oldPath && reader.id(change.oldPath) !== undefined) {
				layer.set(change.oldPath, 'delete');
			}
			if (change.status === 'D') {
				if (reader.id(change.path) !== undefined) {
					layer.set(change.path, 'delete');
				}
			} else {
				present(change.path);
			}
		}
		for (const path of untracked.files) {
			present(path);
		}
		for (const path of gitIgnored) {
			if (!layer.has(path) && reader.id(path) !== undefined) {
				layer.set(path, 'delete');
			}
		}
		// A nested checkout that the checkout's own rules leave out is not searched, as ripgrep would not enter it.
		return { kinds: layer, checkouts: untracked.checkouts.filter(checkout => !ignore.ignores(checkout, true)) };
	}

	/**
	 * Every path a query can see: the commit's documents, minus deletions, plus additions. The commit's documents need no
	 * ignore check, because a reader is only used while the rules it was built under are current.
	 */
	visiblePaths(reader: InstantGrepIndexReader, layer: ReadonlyMap<string, LayerKind>): string[] {
		const paths: string[] = [];
		reader.paths.forEach(path => {
			if (layer.get(path) !== 'delete') {
				paths.push(path);
			}
		});
		for (const [path, kind] of layer) {
			if (kind === 'add') {
				paths.push(path);
			}
		}
		return paths;
	}

	/**
	 * The files a grep must read: the commit's documents that hold every literal of some branch of the pattern, the
	 * documents too large for grams, and every changed or added file. `undefined` when the pattern has no literal to
	 * look up, so every file is a candidate.
	 */
	async grepCandidates(reader: InstantGrepIndexReader, layer: Promise<ReadonlyMap<string, LayerKind>>, query: IGrepQuery): Promise<string[] | undefined> {
		const groups = query.caseInsensitive ? undefined : literalGroups(query.pattern);
		if (!groups) {
			return undefined;
		}
		const ids = new Set<number>();
		for (const group of groups) {
			let branch: Set<number> | undefined;
			for (const literal of group) {
				for (const gram of buildCovering(literal)) {
					const posting = await reader.lookup(gramBucket(gram.text, 0, gram.text.length, reader.buckets));
					branch = branch ? new Set(Array.from(posting).filter(id => branch!.has(id))) : new Set(posting);
				}
			}
			if (!branch) {
				// A branch with no literal long enough to look up matches any file.
				return undefined;
			}
			for (const id of branch) {
				ids.add(id);
			}
		}
		const changed = await layer;
		const paths: string[] = [];
		reader.flags.forEach((flag, id) => {
			if ((ids.has(id) || flag & DOCUMENT_MUST_SCAN) && !(flag & DOCUMENT_BINARY) && !changed.has(reader.paths[id])) {
				paths.push(reader.paths[id]);
			}
		});
		for (const [path, kind] of changed) {
			if (kind !== 'delete') {
				paths.push(path);
			}
		}
		return paths;
	}

	/**
	 * The tracked files git's ignore rules list. `changed` are the paths the worktree layer saw change; a change to a
	 * `.gitignore` among them, to `info/exclude`, to the global excludes file or to git's index lists them again.
	 */
	private async _trackedIgnoredPaths(sha: string, changed: readonly string[]): Promise<ReadonlySet<string>> {
		const fixedSources = this._trackedIgnoreSources ??= trackedIgnoreSources(this.root);
		// A failed lookup is not kept, so the next query asks again.
		fixedSources.catch(() => {
			if (this._trackedIgnoreSources === fixedSources) {
				this._trackedIgnoreSources = undefined;
			}
		});
		const gitignores = changed.filter(path => path === '.gitignore' || path.endsWith('/.gitignore'));
		const sources = [...await fixedSources, ...gitignores.map(path => join(this.root, path))];
		const stamps = await Promise.all(sources.map(source => fs.stat(source).then(stat => `${stat.size}:${stat.mtimeMs}`, () => 'missing')));
		const key = [sha, ...sources, ...stamps].join('\0');
		if (this._trackedIgnored?.key !== key) {
			const paths = listTrackedIgnored(this.root).then(list => new Set(list));
			paths.catch(() => {
				if (this._trackedIgnored?.paths === paths) {
					this._trackedIgnored = undefined;
				}
			});
			this._trackedIgnored = { key, paths };
		}
		return this._trackedIgnored.paths;
	}

	dispose(): void {
		this._disposed = true;
		void this._reader?.dispose();
		this._reader = undefined;
	}

	private _shouldWait(head: string): boolean {
		return !!this._failure && this._failure.head === head && (this._failure.permanent || Date.now() - this._failure.at < BUILD_RETRY_MS);
	}

	/** Whether `reader` can still answer: its files are on disk, its rules are current and HEAD has not drifted far. */
	private async _usable(reader: InstantGrepIndexReader, head: string): Promise<boolean> {
		const metadata = await readMetadata(reader.dir);
		if (!metadata || metadata.ignore !== ignoreHash(await this._host.ignoreTexts(this.root))) {
			return false;
		}
		return reader.sha === head || !(await this._drifted(reader.sha, head));
	}

	private async _drifted(indexed: string, head: string): Promise<boolean> {
		const key = `${indexed}..${head}`;
		let drifted = this._drift.get(key);
		if (drifted === undefined) {
			drifted = await driftedFrom(this.root, indexed, head);
			this._drift.set(key, drifted);
		}
		return drifted;
	}

	private async _load(head: string): Promise<void> {
		try {
			const cacheDir = await cacheDirectory(this.root);
			const ignoreTexts = await this._host.ignoreTexts(this.root);
			const ignore = ignoreHash(ignoreTexts);
			// An index already on disk answers at once: this commit's, or a near ancestor's built by a linked worktree.
			const names = (await fs.readdir(cacheDir).catch(() => [] as string[])).filter(name => /^[0-9a-f]{40}$/.test(name));
			const cached = await chooseCachedSha(names, this.root, head);
			if (cached && (await readMetadata(join(cacheDir, cached)))?.ignore === ignore && (cached === head || !(await this._drifted(cached, head)))) {
				const reader = await InstantGrepIndexReader.open(join(cacheDir, cached));
				if (reader && this._accept(reader)) {
					return;
				}
			}
			const result = await this._host.build({ repo: this.root, sha: head, cacheDir, ignoreTexts, ignoreHash: ignore, maxFiles: MAX_INDEX_FILES, maxTextBytes: MAX_INDEX_TEXT_BYTES, buckets: this._host.buckets });
			if (result.kind === 'tooLarge') {
				this._failure = { head, at: Date.now(), permanent: true };
				return;
			}
			const reader = await InstantGrepIndexReader.open(join(cacheDir, head));
			if (!reader) {
				throw new Error('The index could not be read after it was built');
			}
			this._accept(reader);
		} catch (error) {
			this._failure = { head, at: Date.now(), permanent: false };
			this._host.onError(`[InstantGrep] Indexing ${this.root} failed; the direct scan answers until it is retried`, error);
		}
	}

	private _accept(reader: InstantGrepIndexReader): boolean {
		if (this._disposed) {
			void reader.dispose();
			return false;
		}
		void this._reader?.dispose();
		this._reader = reader;
		this._failure = undefined;
		return true;
	}
}

/** A digest of the ignore rules an index was built under; other rules mean a rebuild. */
export function ignoreHash(texts: readonly string[]): string {
	return createHash('sha256').update(texts.join('\0')).digest('hex');
}

function mergeScopeResults(parts: readonly IScopeResult[]): IScopeResult {
	return {
		matches: parts.flatMap(part => part.matches),
		paths: parts.flatMap(part => part.paths),
		truncated: parts.some(part => part.truncated),
		invalidPattern: parts.find(part => part.invalidPattern)?.invalidPattern,
		source: parts.every(part => part.source === 'index') ? 'index' : 'scan',
	};
}

async function realPath(path: string): Promise<string> {
	try {
		return await fs.realpath(path);
	} catch {
		return resolve(path);
	}
}

function formatMatches(matches: readonly IGrepMatch[], truncated: boolean): string {
	const ordered = [...matches].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
	const limited = ordered.slice(0, MAX_RESULTS);
	const body = limited.map(match => `${match.path}:${match.line}:${match.text}`).join('\n');
	return (body || 'No matches found.') + (truncated || ordered.length > MAX_RESULTS ? '\nResults truncated.' : '');
}

function formatPaths(paths: readonly string[], truncated: boolean): string {
	const unique = [...new Set(paths)].sort();
	const limited = unique.slice(0, MAX_RESULTS);
	return (limited.join('\n') || 'No files found.') + (truncated || unique.length > MAX_RESULTS ? '\nResults truncated.' : '');
}

function emptyText(kind: 'grep' | 'glob'): string {
	return kind === 'glob' ? 'No files found.' : 'No matches found.';
}

/** Each matched line once: a `!` file can also be one the index or ripgrep already searched. */
function uniqueMatches(matches: readonly IGrepMatch[]): IGrepMatch[] {
	const seen = new Set<string>();
	return matches.filter(match => {
		const key = `${match.path}\0${match.line}`;
		if (seen.has(key)) {
			return false;
		}
		seen.add(key);
		return true;
	});
}

function isDirectory(path: string): Promise<boolean> {
	return fs.stat(path).then(stat => stat.isDirectory(), () => false);
}
