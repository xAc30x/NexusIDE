/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ICodebaseIndexHit } from './codebaseIndexProtocol.js';

/** Default mix when both lexical and embedding scores exist for a chunk. */
export const CODEBASE_INDEX_LEXICAL_WEIGHT = 0.4;
export const CODEBASE_INDEX_EMBEDDING_WEIGHT = 0.6;

/** Cosine similarity of two equal-length vectors, or 0 when either is empty or lengths differ. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
	if (a.length === 0 || a.length !== b.length) {
		return 0;
	}
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		normA += a[i] * a[i];
		normB += b[i] * b[i];
	}
	if (normA === 0 || normB === 0) {
		return 0;
	}
	return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Merges TF-IDF hits with embedding hits for the same chunk key. Scores are scaled so the best
 * hit in each set is 1, then combined with {@link CODEBASE_INDEX_LEXICAL_WEIGHT} /
 * {@link CODEBASE_INDEX_EMBEDDING_WEIGHT}. Lexical-only or embedding-only hits keep that side's
 * scaled score. When `embedding` is empty, returns `lexical` unchanged.
 */
export function mixLexicalAndEmbeddingHits(
	lexical: readonly ICodebaseIndexHit[],
	embedding: readonly ICodebaseIndexHit[],
	lexicalWeight = CODEBASE_INDEX_LEXICAL_WEIGHT,
	embeddingWeight = CODEBASE_INDEX_EMBEDDING_WEIGHT,
): ICodebaseIndexHit[] {
	if (embedding.length === 0) {
		return [...lexical];
	}
	const lexicalScale = maxScore(lexical);
	const embeddingScale = maxScore(embedding);
	const byKey = new Map<string, { hit: ICodebaseIndexHit; lexical: number; embedding: number }>();
	for (const hit of lexical) {
		byKey.set(hitKey(hit), { hit, lexical: lexicalScale ? hit.score / lexicalScale : 0, embedding: 0 });
	}
	for (const hit of embedding) {
		const key = hitKey(hit);
		const scaled = embeddingScale ? Math.max(0, hit.score) / embeddingScale : 0;
		const existing = byKey.get(key);
		if (existing) {
			existing.embedding = scaled;
		} else {
			byKey.set(key, { hit, lexical: 0, embedding: scaled });
		}
	}
	return [...byKey.values()].map(({ hit, lexical: lex, embedding: emb }) => ({
		...hit,
		score: lexicalWeight * lex + embeddingWeight * emb,
	}));
}

function hitKey(hit: ICodebaseIndexHit): string {
	return `${hit.relativePath}\0${hit.startLine}\0${hit.endLine}`;
}

function maxScore(hits: readonly ICodebaseIndexHit[]): number {
	let max = 0;
	for (const hit of hits) {
		if (hit.score > max) {
			max = hit.score;
		}
	}
	return max;
}
