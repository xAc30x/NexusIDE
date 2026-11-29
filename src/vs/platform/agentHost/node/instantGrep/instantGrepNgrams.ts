/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** How far `buildAll` looks ahead. Indexing and queries share this bound. */
const MAX_WINDOW_PAIRS = 48;

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

/**
 * Lower weight means a more common pair. The rank is fixed so the same text
 * always yields the same grams.
 */
const COMMON = 'etaoinshrdlucmfwypvbgkqjxz';

export interface ISparseNgram {
	readonly text: string;
	readonly start: number;
	readonly end: number;
}

export function pairWeight(left: number, right: number): number {
	const a = String.fromCharCode(left).toLowerCase();
	const b = String.fromCharCode(right).toLowerCase();
	const ia = COMMON.indexOf(a);
	const ib = COMMON.indexOf(b);
	const rank = (ia === -1 ? 32 : ia) + (ib === -1 ? 32 : ib);
	return rank * 257 + ((left * 131 + right) % 251);
}

/**
 * Shortest sparse n-gram starting at each character-pair index: a substring
 * whose endpoint weights are strictly greater than every interior weight.
 */
export function buildAll(text: string): ISparseNgram[] {
	if (text.length < 4) {
		return [];
	}
	const weights = new Array<number>(text.length - 1);
	for (let i = 0; i < weights.length; i++) {
		weights[i] = pairWeight(text.charCodeAt(i), text.charCodeAt(i + 1));
	}
	const grams: ISparseNgram[] = [];
	for (let left = 0; left < weights.length; left++) {
		let interiorMax = -1;
		const limit = Math.min(weights.length - 1, left + MAX_WINDOW_PAIRS);
		for (let right = left + 2; right <= limit; right++) {
			interiorMax = Math.max(interiorMax, weights[right - 1]);
			if (weights[left] > interiorMax && weights[right] > interiorMax) {
				grams.push({ text: text.slice(left, right + 2), start: left, end: right + 2 });
				break;
			}
		}
	}
	return grams;
}

/** Smallest set of {@link buildAll} grams that cover `literal`. */
export function buildCovering(literal: string): ISparseNgram[] {
	const grams = buildAll(literal);
	if (grams.length === 0) {
		return [];
	}
	const chosen: ISparseNgram[] = [];
	const seen = new Set<string>();
	let cursor = 0;
	while (cursor < literal.length) {
		let best: ISparseNgram | undefined;
		for (const gram of grams) {
			if (gram.start > cursor || gram.end <= cursor) {
				continue;
			}
			if (!best || gram.end > best.end || (gram.end === best.end && rarity(gram) > rarity(best))) {
				best = gram;
			}
		}
		if (!best) {
			let next = literal.length;
			for (const gram of grams) {
				if (gram.start > cursor && gram.start < next) {
					next = gram.start;
				}
			}
			if (next === literal.length) {
				break;
			}
			cursor = next;
			continue;
		}
		if (!seen.has(best.text)) {
			seen.add(best.text);
			chosen.push(best);
		}
		cursor = best.end;
	}
	return chosen;
}

function rarity(gram: ISparseNgram): number {
	if (gram.text.length < 2) {
		return 0;
	}
	const left = pairWeight(gram.text.charCodeAt(0), gram.text.charCodeAt(1));
	const right = pairWeight(gram.text.charCodeAt(gram.text.length - 2), gram.text.charCodeAt(gram.text.length - 1));
	return Math.min(left, right);
}

/**
 * Top-level `|` branches, each a list of literals long enough to cover.
 * `undefined` means the expression is not selective and every document is a candidate.
 */
export function literalGroups(pattern: string): readonly (readonly string[])[] | undefined {
	if (pattern.includes('(?')) {
		return undefined;
	}
	const groups = splitTopLevel(pattern).map(extractLiterals);
	if (groups.some(group => group.length === 0)) {
		return undefined;
	}
	return groups;
}

/**
 * Literal runs every match of one `|`-free branch must contain. A run only ever loses characters to stay safe: the
 * character before `?`, `*` or `{` may be absent, a group may be an alternation, and an alphanumeric escape such as
 * `\x41` or `\d` is not the text it spells.
 */
function extractLiterals(pattern: string): string[] {
	const literals: string[] = [];
	let current = '';
	const flush = () => {
		if (current.length >= 4) {
			literals.push(current);
		}
		current = '';
	};
	for (let i = 0; i < pattern.length; i++) {
		const char = pattern[i];
		if (char === '\\') {
			const next = pattern[i + 1];
			i++;
			if (next === undefined || /[A-Za-z0-9]/.test(next)) {
				flush();
				i = skipEscapeBody(pattern, i);
			} else {
				current += next;
			}
			continue;
		}
		if (char === '[') {
			flush();
			i = skipClass(pattern, i);
			continue;
		}
		if (char === '(') {
			flush();
			i = skipGroup(pattern, i);
			continue;
		}
		if (char === '?' || char === '*' || char === '{') {
			current = current.slice(0, -1);
			flush();
			if (char === '{') {
				const close = pattern.indexOf('}', i + 1);
				i = close === -1 ? pattern.length : close;
			}
			continue;
		}
		if ('.)^$+}|'.includes(char)) {
			flush();
			continue;
		}
		current += char;
	}
	flush();
	return literals;
}

/** Index of the last character of the escape whose letter is at `letter`, such as the `1` of `\x41` or the `}` of `\p{L}`. */
function skipEscapeBody(pattern: string, letter: number): number {
	const kind = pattern[letter];
	if ((kind === 'x' || kind === 'u' || kind === 'p' || kind === 'P' || kind === 'k') && pattern[letter + 1] === '{') {
		const close = pattern.indexOf('}', letter + 2);
		return close === -1 ? pattern.length : close;
	}
	if (kind === 'k' && pattern[letter + 1] === '<') {
		const close = pattern.indexOf('>', letter + 2);
		return close === -1 ? pattern.length : close;
	}
	if (kind === 'x') {
		return letter + 2;
	}
	if (kind === 'u') {
		return letter + 4;
	}
	if (kind === 'c') {
		return letter + 1;
	}
	return letter;
}

/** Index of the `]` that closes the class opening at `open`, honoring escapes and a leading `]` or `^]`. */
function skipClass(pattern: string, open: number): number {
	let i = open + 1;
	if (pattern[i] === '^') {
		i++;
	}
	if (pattern[i] === ']') {
		i++;
	}
	for (; i < pattern.length; i++) {
		if (pattern[i] === '\\') {
			i++;
		} else if (pattern[i] === ']') {
			return i;
		}
	}
	return pattern.length;
}

/** Index of the `)` that closes the group opening at `open`, honoring escapes and classes. */
function skipGroup(pattern: string, open: number): number {
	let depth = 0;
	for (let i = open; i < pattern.length; i++) {
		const char = pattern[i];
		if (char === '\\') {
			i++;
		} else if (char === '[') {
			i = skipClass(pattern, i);
		} else if (char === '(') {
			depth++;
		} else if (char === ')' && --depth === 0) {
			return i;
		}
	}
	return pattern.length;
}

function splitTopLevel(pattern: string): string[] {
	const parts: string[] = [];
	let current = '';
	let depth = 0;
	let klass = false;
	for (let i = 0; i < pattern.length; i++) {
		const char = pattern[i];
		if (char === '\\') {
			current += char + (pattern[i + 1] ?? '');
			i++;
			continue;
		}
		if (klass) {
			current += char;
			if (char === ']') {
				klass = false;
			}
			continue;
		}
		if (char === '[') {
			klass = true;
			current += char;
			continue;
		}
		if (char === '(') {
			depth++;
		} else if (char === ')') {
			depth = Math.max(0, depth - 1);
		}
		if (char === '|' && depth === 0) {
			parts.push(current);
			current = '';
			continue;
		}
		current += char;
	}
	parts.push(current);
	return parts;
}

export function fnv1a64(text: string): bigint {
	let hash = FNV_OFFSET;
	const bytes = Buffer.from(text, 'utf8');
	for (const byte of bytes) {
		hash ^= BigInt(byte);
		hash = (hash * FNV_PRIME) & FNV_MASK;
	}
	return hash;
}
