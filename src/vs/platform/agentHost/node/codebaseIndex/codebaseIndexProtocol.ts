/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ICodebaseIndexChunk } from './codebaseIndexChunker.js';

/** A file the worker should read and index. */
export interface ICodebaseIndexFileRequest {
	/** Path relative to the folder, with `/` separators. */
	readonly relativePath: string;
	readonly absolutePath: string;
	readonly mtime: number;
	readonly size: number;
	/** The stored content hash; the worker reuses the stored chunks when the content still matches. */
	readonly knownHash?: string;
}

/** What the worker found for one requested file. */
export interface ICodebaseIndexFileResult {
	readonly relativePath: string;
	readonly mtime: number;
	readonly size: number;
	readonly hash: string;
	/**
	 * The new chunks, `[]` when the file is skipped (binary, minified, too large or unreadable), or `undefined` when the
	 * content matched `knownHash` and the stored chunks still apply.
	 */
	readonly chunks: readonly ICodebaseIndexChunk[] | undefined;
}

/** A stored file loaded back into the worker: its chunks as the JSON the store keeps. */
export interface ICodebaseIndexStoredFile {
	readonly relativePath: string;
	readonly chunksJson: string;
}

/** One scored chunk, before the host reads its current lines. */
export interface ICodebaseIndexHit {
	readonly relativePath: string;
	readonly startLine: number;
	readonly endLine: number;
	readonly symbol?: string;
	readonly score: number;
}

/** The calls the host makes to the index worker. Each is keyed by folder, so one worker serves every folder. */
export interface ICodebaseIndexWorkerApi {
	load(folderKey: string, files: readonly ICodebaseIndexStoredFile[]): void;
	index(folderKey: string, files: readonly ICodebaseIndexFileRequest[], maxFileSize: number): Promise<ICodebaseIndexFileResult[]>;
	remove(folderKey: string, relativePaths: readonly string[]): void;
	/**
	 * Scores chunks for `query`. When `queryEmbedding` is set and chunks carry embeddings, lexical
	 * TF-IDF scores are mixed with cosine similarity (index v2).
	 */
	search(folderKey: string, query: string, limit: number, pathPrefix: string | undefined, queryEmbedding?: readonly number[]): ICodebaseIndexHit[];
	drop(folderKey: string): void;
}

/** What the host passes the worker thread when starting it. */
export interface ICodebaseIndexWorkerData {
	/** See `getCodebaseIndexTreeSitterRoot`. */
	readonly treeSitterRoot: string;
}

export type CodebaseIndexWorkerFunction = keyof ICodebaseIndexWorkerApi;

export interface ICodebaseIndexWorkerRequest {
	readonly id: number;
	readonly fn: CodebaseIndexWorkerFunction;
	readonly args: readonly unknown[];
}

export interface ICodebaseIndexWorkerResponse {
	readonly id: number;
	readonly res?: unknown;
	readonly err?: { readonly message: string; readonly stack?: string };
}
