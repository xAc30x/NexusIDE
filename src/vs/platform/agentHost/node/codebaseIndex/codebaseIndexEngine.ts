/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import * as fs from 'fs';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { TfIdfCalculator } from '../../../../base/common/tfIdf.js';
import { chunkSyntaxTree, chunkUncoveredLines, getCodebaseIndexGrammar, type ICodebaseIndexChunk } from './codebaseIndexChunker.js';
import { isIndexableContent } from './codebaseIndexIgnore.js';
import type { ICodebaseIndexFileRequest, ICodebaseIndexFileResult, ICodebaseIndexHit, ICodebaseIndexStoredFile, ICodebaseIndexWorkerApi } from './codebaseIndexProtocol.js';
import { cosineSimilarity, mixLexicalAndEmbeddingHits } from './codebaseIndexEmbeddings.js';
import { rankCodebaseIndexHits } from './codebaseIndexRanking.js';
import type { ICodebaseIndexParser } from './codebaseIndexTreeSitter.js';

/** Separates a file's relative path from its chunk number in a TF-IDF document key. */
const KEY_SEPARATOR = '\0';

interface IFolderIndex {
	readonly scores: TfIdfCalculator;
	/** Each file's chunks, without their text, which only the TF-IDF calculator keeps. */
	readonly files: Map<string, readonly Omit<ICodebaseIndexChunk, 'text'>[]>;
}

/**
 * The index the worker thread owns: chunking with tree-sitter and scoring with TF-IDF, one index per folder. It holds
 * no file system state of its own beyond the files it is asked to read, so the host decides what is indexed.
 */
export class CodebaseIndexEngine implements ICodebaseIndexWorkerApi {

	private readonly _folders = new Map<string, IFolderIndex>();

	constructor(private readonly _parser: ICodebaseIndexParser | undefined) { }

	load(folderKey: string, files: readonly ICodebaseIndexStoredFile[]): void {
		for (const file of files) {
			this._set(folderKey, file.relativePath, JSON.parse(file.chunksJson) as ICodebaseIndexChunk[]);
		}
	}

	async index(folderKey: string, files: readonly ICodebaseIndexFileRequest[], maxFileSize: number): Promise<ICodebaseIndexFileResult[]> {
		const results: ICodebaseIndexFileResult[] = [];
		for (const file of files) {
			const result = await this._indexFile(file, maxFileSize);
			if (result.chunks) {
				this._set(folderKey, file.relativePath, result.chunks);
			}
			results.push(result);
		}
		return results;
	}

	remove(folderKey: string, relativePaths: readonly string[]): void {
		const folder = this._folders.get(folderKey);
		for (const relativePath of relativePaths) {
			this._delete(folder, relativePath);
		}
	}

	search(folderKey: string, query: string, limit: number, pathPrefix: string | undefined, queryEmbedding?: readonly number[]): ICodebaseIndexHit[] {
		const folder = this._folders.get(folderKey);
		if (!folder) {
			return [];
		}
		const lexical: ICodebaseIndexHit[] = [];
		for (const { key, score } of folder.scores.calculateScores(query, CancellationToken.None)) {
			const separator = key.lastIndexOf(KEY_SEPARATOR);
			const relativePath = key.slice(0, separator);
			if (pathPrefix && !relativePath.startsWith(pathPrefix)) {
				continue;
			}
			const chunk = folder.files.get(relativePath)?.[Number(key.slice(separator + 1))];
			if (chunk) {
				lexical.push({ relativePath, startLine: chunk.startLine, endLine: chunk.endLine, symbol: chunk.symbol, score });
			}
		}
		const embeddingHits = queryEmbedding?.length ? this._embeddingHits(folder, queryEmbedding, pathPrefix) : [];
		return rankCodebaseIndexHits(mixLexicalAndEmbeddingHits(lexical, embeddingHits), query, limit);
	}

	private _embeddingHits(folder: IFolderIndex, queryEmbedding: readonly number[], pathPrefix: string | undefined): ICodebaseIndexHit[] {
		const hits: ICodebaseIndexHit[] = [];
		for (const [relativePath, chunks] of folder.files) {
			if (pathPrefix && !relativePath.startsWith(pathPrefix)) {
				continue;
			}
			for (const chunk of chunks) {
				if (!chunk.embedding?.length) {
					continue;
				}
				const score = cosineSimilarity(queryEmbedding, chunk.embedding);
				if (score > 0) {
					hits.push({ relativePath, startLine: chunk.startLine, endLine: chunk.endLine, symbol: chunk.symbol, score });
				}
			}
		}
		return hits;
	}

	drop(folderKey: string): void {
		this._folders.delete(folderKey);
	}

	private async _indexFile(file: ICodebaseIndexFileRequest, maxFileSize: number): Promise<ICodebaseIndexFileResult> {
		const skipped = (hash = ''): ICodebaseIndexFileResult => ({ relativePath: file.relativePath, mtime: file.mtime, size: file.size, hash, chunks: [] });
		if (file.size > maxFileSize) {
			return skipped();
		}
		let content: string;
		try {
			content = await fs.promises.readFile(file.absolutePath, 'utf8');
		} catch {
			return skipped();
		}
		const hash = createHash('sha1').update(content).digest('hex');
		if (hash === file.knownHash) {
			return { relativePath: file.relativePath, mtime: file.mtime, size: file.size, hash, chunks: undefined };
		}
		if (!isIndexableContent(content)) {
			return skipped(hash);
		}
		return { relativePath: file.relativePath, mtime: file.mtime, size: file.size, hash, chunks: await this._chunk(file.relativePath, content) };
	}

	private async _chunk(relativePath: string, content: string): Promise<ICodebaseIndexChunk[]> {
		const lines = content.split(/\r\n|\r|\n/);
		const grammar = getCodebaseIndexGrammar(relativePath);
		const chunks = grammar && this._parser ? await this._parser.parse(grammar, content, root => chunkSyntaxTree(root, lines)) : undefined;
		// The path is scored with the first chunk, so a query that names a file finds it.
		const result = chunks ?? chunkUncoveredLines(lines);
		return result.map((chunk, index) => index === 0 ? { ...chunk, text: relativePath + '\n' + chunk.text } : chunk);
	}

	private _set(folderKey: string, relativePath: string, chunks: readonly ICodebaseIndexChunk[]): void {
		let folder = this._folders.get(folderKey);
		if (!folder) {
			folder = { scores: new TfIdfCalculator(), files: new Map() };
			this._folders.set(folderKey, folder);
		}
		this._delete(folder, relativePath);
		if (chunks.length === 0) {
			return;
		}
		folder.scores.updateDocuments(chunks.map((chunk, index) => ({ key: relativePath + KEY_SEPARATOR + index, textChunks: [chunk.text] })));
		folder.files.set(relativePath, chunks.map(({ startLine, endLine, symbol, embedding }) => ({ startLine, endLine, symbol, embedding })));
	}

	private _delete(folder: IFolderIndex | undefined, relativePath: string): void {
		const chunks = folder?.files.get(relativePath);
		if (!folder || !chunks) {
			return;
		}
		for (let index = 0; index < chunks.length; index++) {
			folder.scores.deleteDocument(relativePath + KEY_SEPARATOR + index);
		}
		folder.files.delete(relativePath);
	}
}
