/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { DOCUMENT_BINARY, DOCUMENT_MUST_SCAN, readMetadata, writeIndex } from './instantGrepFormat.js';
import { listCommitBlobs, spawnGit, type ITreeBlob } from './instantGrepGit.js';
import { InstantGrepIgnore } from './instantGrepIgnore.js';
import { forEachGram, gramBucket } from './instantGrepNgrams.js';

/** Files larger than this are not split into grams; every grep reads them. */
export const MAX_GRAM_FILE_BYTES = 1024 * 1024;
/** How much of a file is sampled for a NUL byte, as ripgrep does. */
const BINARY_SAMPLE_BYTES = 8 * 1024;
const MIN_BUCKETS = 1 << 12;
const MAX_BUCKETS = 1 << 22;
/** Index directories kept per repository besides the one just built. Linked worktrees on other commits share them. */
const KEPT_INDEXES = 2;
/** A staging directory older than this belongs to a build that did not finish. */
const STALE_STAGING_MS = 60 * 60 * 1000;

export interface IInstantGrepBuildRequest {
	readonly repo: string;
	readonly sha: string;
	readonly cacheDir: string;
	/** Ignore-file texts in precedence order, from `readIgnoreTexts`. */
	readonly ignoreTexts: readonly string[];
	/** Digest of `ignoreTexts`, stored with the index. */
	readonly ignoreHash: string;
	/** A repository with more files, or more text, is not indexed; the direct scan answers for it. */
	readonly maxFiles: number;
	readonly maxTextBytes: number;
	/** Fixed bucket count. Tests force collisions with it; otherwise it follows the size of the repository. */
	readonly buckets?: number;
}

export type InstantGrepBuildResult =
	| { readonly kind: 'built'; readonly documents: number }
	| { readonly kind: 'tooLarge'; readonly files: number; readonly textBytes: number };

/** Builds the index of one commit into `<cacheDir>/<sha>` unless a complete one built under the same ignore rules is there. */
export async function buildInstantGrepIndex(request: IInstantGrepBuildRequest): Promise<InstantGrepBuildResult> {
	const finalDir = join(request.cacheDir, request.sha);
	const existing = await readMetadata(finalDir);
	if (existing?.ignore === request.ignoreHash) {
		return { kind: 'built', documents: existing.documents };
	}
	const ignore = InstantGrepIgnore.fromTexts(request.ignoreTexts);
	const blobs = (await listCommitBlobs(request.repo, request.sha)).filter(blob => !ignore.ignores(blob.path));
	const textBytes = blobs.reduce((total, blob) => total + (blob.size <= MAX_GRAM_FILE_BYTES ? blob.size : 0), 0);
	if (blobs.length > request.maxFiles || textBytes > request.maxTextBytes) {
		return { kind: 'tooLarge', files: blobs.length, textBytes };
	}
	const buckets = request.buckets ?? bucketCount(textBytes);

	const flags = new Uint8Array(blobs.length);
	const docEnds = new Uint32Array(blobs.length);
	const seen = new Uint32Array(buckets);
	// About one distinct gram per eight bytes of text in source code; the array grows when a repository has more.
	let pairs = new Uint32Array(Math.max(1024, Math.ceil(textBytes / 8)));
	let pairCount = 0;
	const readable = blobs.map((blob, id) => ({ blob, id })).filter(({ blob, id }) => {
		if (blob.size > MAX_GRAM_FILE_BYTES) {
			flags[id] = DOCUMENT_MUST_SCAN;
			return false;
		}
		return true;
	});
	let previousEnd = 0;
	await readBlobs(request.repo, readable.map(entry => entry.blob), (index, content) => {
		const id = readable[index].id;
		// Documents without content keep an empty range; fill every id up to this one first.
		for (let gap = previousEnd; gap < id; gap++) {
			docEnds[gap] = pairCount;
		}
		if (startsWithUtf16ByteOrderMark(content)) {
			// Ripgrep decodes UTF-16 by its byte-order mark, so every grep hands the file to it; grams would be of bytes.
			flags[id] = DOCUMENT_MUST_SCAN;
		} else if (content.subarray(0, BINARY_SAMPLE_BYTES).includes(0)) {
			flags[id] = DOCUMENT_BINARY;
		} else {
			const text = content.toString('utf8');
			const stamp = id + 1;
			forEachGram(text, (start, end) => {
				const bucket = gramBucket(text, start, end, buckets);
				if (seen[bucket] !== stamp) {
					seen[bucket] = stamp;
					if (pairCount === pairs.length) {
						const grown = new Uint32Array(Math.ceil(pairs.length * 1.5));
						grown.set(pairs);
						pairs = grown;
					}
					pairs[pairCount++] = bucket;
				}
			});
		}
		docEnds[id] = pairCount;
		previousEnd = id + 1;
	});
	for (let gap = previousEnd; gap < blobs.length; gap++) {
		docEnds[gap] = pairCount;
	}

	// Counting sort by bucket. Documents are visited in id order, so each posting list comes out ascending.
	const offsets = new Uint32Array(buckets + 1);
	for (let i = 0; i < pairCount; i++) {
		offsets[pairs[i] + 1]++;
	}
	for (let bucket = 0; bucket < buckets; bucket++) {
		offsets[bucket + 1] += offsets[bucket];
	}
	const cursor = offsets.slice(0, buckets);
	const postings = new Uint32Array(pairCount);
	let start = 0;
	for (let id = 0; id < blobs.length; id++) {
		for (let i = start; i < docEnds[id]; i++) {
			postings[cursor[pairs[i]]++] = id;
		}
		start = docEnds[id];
	}

	await fs.mkdir(request.cacheDir, { recursive: true });
	const staging = join(request.cacheDir, `${request.sha}.${generateUuid()}.building`);
	await fs.mkdir(staging);
	try {
		await writeIndex(staging, { sha: request.sha, ignore: request.ignoreHash, buckets, paths: blobs.map(blob => blob.path), flags, offsets, postings });
		if (existing) {
			// Built under other ignore rules; a reader that still holds its files keeps them until it closes.
			await fs.rm(finalDir, { recursive: true, force: true });
		}
		try {
			await fs.rename(staging, finalDir);
		} catch (error) {
			// Another process published the same commit first; its index is as good as this one.
			if ((await readMetadata(finalDir))?.ignore !== request.ignoreHash) {
				throw error;
			}
		}
	} finally {
		await fs.rm(staging, { recursive: true, force: true });
	}
	await pruneCache(request.cacheDir, request.sha);
	return { kind: 'built', documents: blobs.length };
}

/** Whether `content` starts with the UTF-16 little- or big-endian byte-order mark. */
function startsWithUtf16ByteOrderMark(content: Buffer): boolean {
	return content.length >= 2 && ((content[0] === 0xFF && content[1] === 0xFE) || (content[0] === 0xFE && content[1] === 0xFF));
}

/** About one bucket per 64 bytes of text, as a power of two between 4K and 4M buckets. */
function bucketCount(textBytes: number): number {
	let buckets = MIN_BUCKETS;
	while (buckets < MAX_BUCKETS && buckets * 64 < textBytes) {
		buckets *= 2;
	}
	return buckets;
}

/**
 * Streams the content of `blobs` through one `git cat-file --batch` process and calls `onBlob` with each in order.
 * A blob git reports missing is skipped.
 */
function readBlobs(repo: string, blobs: readonly ITreeBlob[], onBlob: (index: number, content: Buffer) => void): Promise<void> {
	if (blobs.length === 0) {
		return Promise.resolve();
	}
	return new Promise((resolve, reject) => {
		const child = spawnGit(repo, ['cat-file', '--batch']);
		let pending: Buffer = Buffer.alloc(0);
		let index = 0;
		let failed = false;
		const fail = (error: Error) => {
			if (!failed) {
				failed = true;
				child.kill();
				reject(error);
			}
		};
		child.stdout.on('data', (chunk: Buffer) => {
			pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
			try {
				while (index < blobs.length) {
					const newline = pending.indexOf(0x0a);
					if (newline === -1) {
						return;
					}
					const header = pending.subarray(0, newline).toString('utf8');
					if (header.endsWith(' missing')) {
						pending = pending.subarray(newline + 1);
						index++;
						continue;
					}
					const size = Number(header.slice(header.lastIndexOf(' ') + 1));
					if (!Number.isFinite(size)) {
						throw new Error(`Unexpected git cat-file header: ${header}`);
					}
					if (pending.length < newline + 1 + size + 1) {
						return;
					}
					onBlob(index++, pending.subarray(newline + 1, newline + 1 + size));
					pending = pending.subarray(newline + 1 + size + 1);
				}
			} catch (error) {
				fail(error instanceof Error ? error : new Error(String(error)));
			}
		});
		child.stdin.on('error', () => { /* reported through close */ });
		child.on('error', fail);
		child.on('close', code => {
			if (failed) {
				return;
			}
			if (index < blobs.length) {
				fail(new Error(`git cat-file exited with ${code} after ${index} of ${blobs.length} files`));
			} else {
				resolve();
			}
		});
		child.stdin.end(blobs.map(blob => blob.oid).join('\n') + '\n');
	});
}

/** Removes indexes beyond the newest {@link KEPT_INDEXES}, staging directories of builds that did not finish, and older formats. */
async function pruneCache(cacheDir: string, keep: string): Promise<void> {
	let names: string[];
	try {
		names = await fs.readdir(cacheDir);
	} catch {
		return;
	}
	const indexes: { name: string; mtime: number }[] = [];
	for (const name of names) {
		const path = join(cacheDir, name);
		try {
			const stat = await fs.stat(path);
			if (name.endsWith('.building')) {
				if (Date.now() - stat.mtimeMs > STALE_STAGING_MS) {
					await fs.rm(path, { recursive: true, force: true });
				}
			} else if (name === 'build.lock') {
				// Left by an earlier format that locked builds with a file.
				await fs.rm(path, { force: true });
			} else if (/^[0-9a-f]{40}$/.test(name) && name !== keep) {
				if (await readMetadata(path)) {
					indexes.push({ name, mtime: stat.mtimeMs });
				} else {
					await fs.rm(path, { recursive: true, force: true });
				}
			}
		} catch {
			// Another process removed it first.
		}
	}
	indexes.sort((a, b) => b.mtime - a.mtime);
	for (const { name } of indexes.slice(KEPT_INDEXES)) {
		await fs.rm(join(cacheDir, name), { recursive: true, force: true }).catch(() => undefined);
	}
}
