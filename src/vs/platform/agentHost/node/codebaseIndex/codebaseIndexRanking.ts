/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ICodebaseIndexHit } from './codebaseIndexProtocol.js';

/** Splits a query or symbol into lowercase words, breaking camelCase, snake_case and kebab-case. */
export function splitIdentifierWords(value: string): string[] {
	return value
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(word => word.length > 1);
}

/**
 * How much a chunk's TF-IDF score is multiplied by because of its symbol name. TF-IDF scores a chunk by the words in
 * its text, so a function named after the query ranks no higher than a chunk that merely mentions those words.
 *
 * @param symbol The chunk's declared name, or `undefined` for a line-window chunk.
 * @param queryWords The query split by {@link splitIdentifierWords}.
 * @returns A multiplier of at least 1.
 */
export function getSymbolBoost(symbol: string | undefined, queryWords: readonly string[]): number {
	if (!symbol || queryWords.length === 0) {
		return 1;
	}
	const symbolWords = splitIdentifierWords(symbol);
	const matchedQueryWords = queryWords.filter(word => symbolWords.includes(word)).length;
	const matchedSymbolWords = symbolWords.filter(word => queryWords.includes(word)).length;
	if (matchedQueryWords === queryWords.length && matchedSymbolWords === symbolWords.length) {
		// The symbol is named exactly what was asked for, such as `parseConfig` for "parse config".
		return 3;
	}
	// Reward covering the query and being made of it, so `register` beats `SessionRegistry` for "register session":
	// both cover half the query, but only `register` is nothing else.
	const coverage = matchedQueryWords / queryWords.length;
	const precision = symbolWords.length ? matchedSymbolWords / symbolWords.length : 0;
	return 1 + 2 * coverage * precision;
}

/**
 * Orders scored chunks for an agent: boosts symbol matches, drops a chunk that lies inside a better-ranked chunk of the
 * same file (a method inside its class), and keeps the best `limit`.
 */
export function rankCodebaseIndexHits(hits: readonly ICodebaseIndexHit[], query: string, limit: number): ICodebaseIndexHit[] {
	const queryWords = splitIdentifierWords(query);
	const boosted = hits
		.map(hit => ({ ...hit, score: hit.score * getSymbolBoost(hit.symbol, queryWords) }))
		.sort((a, b) => b.score - a.score);
	const ranked: ICodebaseIndexHit[] = [];
	for (const hit of boosted) {
		if (ranked.length >= limit) {
			break;
		}
		const overlaps = ranked.some(other => other.relativePath === hit.relativePath
			&& ((hit.startLine >= other.startLine && hit.endLine <= other.endLine) || (other.startLine >= hit.startLine && other.endLine <= hit.endLine)));
		if (!overlaps) {
			ranked.push(hit);
		}
	}
	return ranked;
}
