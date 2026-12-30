/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '../../../log/common/log.js';

/** OpenAI-compatible `/v1/embeddings` client for llama.cpp (and similar) embedding servers. */
export interface ICodebaseIndexEmbeddingClient {
	embed(texts: readonly string[]): Promise<readonly (readonly number[])[] | undefined>;
}

/**
 * Posts to `{baseUrl}/v1/embeddings`. Returns `undefined` when the server is unreachable or
 * returns an error so the index can keep pure lexical search.
 */
export class HttpCodebaseIndexEmbeddingClient implements ICodebaseIndexEmbeddingClient {

	constructor(
		private readonly _baseUrl: string,
		private readonly _model: string,
		private readonly _logService: ILogService,
		private readonly _fetch: typeof globalThis.fetch = globalThis.fetch,
		private readonly _apiKey?: string,
	) { }

	async embed(texts: readonly string[]): Promise<readonly (readonly number[])[] | undefined> {
		if (texts.length === 0) {
			return [];
		}
		const url = `${this._baseUrl.replace(/\/$/, '')}/v1/embeddings`;
		try {
			const headers: Record<string, string> = { 'content-type': 'application/json' };
			if (this._apiKey) {
				headers.authorization = `Bearer ${this._apiKey}`;
			}
			const response = await this._fetch(url, {
				method: 'POST',
				headers,
				body: JSON.stringify({ model: this._model, input: texts }),
			});
			if (!response.ok) {
				this._logService.warn(`[CodebaseIndex] Embeddings ${response.status} from ${url}`);
				return undefined;
			}
			const json = await response.json() as { data?: ReadonlyArray<{ embedding?: readonly number[]; index?: number }> };
			const rows = json.data ?? [];
			if (rows.length !== texts.length) {
				this._logService.warn(`[CodebaseIndex] Embeddings returned ${rows.length} vectors for ${texts.length} texts`);
				return undefined;
			}
			const ordered = [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
			const vectors = ordered.map(row => row.embedding);
			if (vectors.some(vector => !vector?.length)) {
				return undefined;
			}
			return vectors as readonly (readonly number[])[];
		} catch (error) {
			this._logService.warn('[CodebaseIndex] Embeddings request failed', error);
			return undefined;
		}
	}
}
