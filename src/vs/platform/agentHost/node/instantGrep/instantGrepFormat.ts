/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { endianness } from 'os';
import { join } from '../../../../base/common/path.js';

/** Nexus postings format. A different version is rebuilt, never read. */
export const INSTANT_GREP_VERSION = 6;

/** The document is larger than the gram limit, or UTF-16 text that ripgrep decodes, so every grep reads it. */
export const DOCUMENT_MUST_SCAN = 1;
/** The document holds a NUL byte. Glob lists it; grep skips it like ripgrep does. */
export const DOCUMENT_BINARY = 2;

const INDEX_FILE = 'index.bin';
const POSTINGS_FILE = 'postings.bin';
const PATHS_FILE = 'paths.json';
const METADATA_FILE = 'metadata.json';

export interface IInstantGrepMetadata {
	readonly version: number;
	readonly git_revision: string;
	readonly buckets: number;
	readonly documents: number;
	/** Digest of the ignore rules the index was built under. */
	readonly ignore: string;
}

/**
 * One indexed commit. `offsets` has `buckets + 1` entries, and the document ids of bucket `b` are
 * `postings[offsets[b], offsets[b + 1])`, ascending.
 */
export interface IInstantGrepIndexData {
	readonly sha: string;
	readonly ignore: string;
	readonly buckets: number;
	readonly paths: readonly string[];
	readonly flags: Uint8Array;
	readonly offsets: Uint32Array;
	readonly postings: Uint32Array;
}

/** The bytes of `values` in little-endian order: the array's own memory where the platform is little-endian. */
function littleEndian(values: Uint32Array): Buffer {
	if (endianness() === 'LE') {
		return Buffer.from(values.buffer, values.byteOffset, values.byteLength);
	}
	const buffer = Buffer.allocUnsafe(values.length * 4);
	for (let i = 0; i < values.length; i++) {
		buffer.writeUInt32LE(values[i], i * 4);
	}
	return buffer;
}

/** Writes an index into `dir`, which must exist. The metadata is written last, so a directory without it is incomplete. */
export async function writeIndex(dir: string, data: IInstantGrepIndexData): Promise<void> {
	await fs.writeFile(join(dir, INDEX_FILE), littleEndian(data.offsets));
	await fs.writeFile(join(dir, POSTINGS_FILE), littleEndian(data.postings));
	await fs.writeFile(join(dir, PATHS_FILE), JSON.stringify({ paths: data.paths, flags: Array.from(data.flags) }));
	const metadata: IInstantGrepMetadata = { version: INSTANT_GREP_VERSION, git_revision: data.sha, buckets: data.buckets, documents: data.paths.length, ignore: data.ignore };
	await fs.writeFile(join(dir, METADATA_FILE), JSON.stringify(metadata));
}

/** The metadata of a complete index of the current version, or `undefined`. */
export async function readMetadata(dir: string): Promise<IInstantGrepMetadata | undefined> {
	try {
		const parsed = JSON.parse(await fs.readFile(join(dir, METADATA_FILE), 'utf8')) as Partial<IInstantGrepMetadata>;
		if (parsed.version !== INSTANT_GREP_VERSION || typeof parsed.git_revision !== 'string' || typeof parsed.buckets !== 'number' || typeof parsed.documents !== 'number' || typeof parsed.ignore !== 'string') {
			return undefined;
		}
		return parsed as IInstantGrepMetadata;
	} catch {
		return undefined;
	}
}

/**
 * Reads one index directory. The path table is held in memory; bucket offsets and posting lists are read from disk on
 * each lookup, so a large index costs little memory in the Agent Host.
 */
export class InstantGrepIndexReader {

	private readonly _ids = new Map<string, number>();

	private constructor(
		readonly dir: string,
		readonly sha: string,
		readonly buckets: number,
		readonly paths: readonly string[],
		readonly flags: readonly number[],
		private readonly _index: fs.FileHandle,
		private readonly _postings: fs.FileHandle,
	) {
		paths.forEach((path, id) => this._ids.set(path, id));
	}

	/** Opens the index in `dir`, or resolves `undefined` when it is missing, incomplete or of another version. */
	static async open(dir: string): Promise<InstantGrepIndexReader | undefined> {
		const metadata = await readMetadata(dir);
		if (!metadata) {
			return undefined;
		}
		let index: fs.FileHandle | undefined;
		let postings: fs.FileHandle | undefined;
		try {
			const table = JSON.parse(await fs.readFile(join(dir, PATHS_FILE), 'utf8')) as { paths?: unknown; flags?: unknown };
			const paths = Array.isArray(table.paths) ? table.paths.filter((path): path is string => typeof path === 'string') : [];
			const flags = Array.isArray(table.flags) ? table.flags.map(flag => typeof flag === 'number' ? flag : 0) : [];
			index = await fs.open(join(dir, INDEX_FILE), 'r');
			postings = await fs.open(join(dir, POSTINGS_FILE), 'r');
			if (paths.length !== metadata.documents || flags.length !== paths.length || (await index.stat()).size !== (metadata.buckets + 1) * 4) {
				throw new Error('Instant Grep index is incomplete');
			}
			return new InstantGrepIndexReader(dir, metadata.git_revision, metadata.buckets, paths, flags, index, postings);
		} catch {
			await index?.close().catch(() => undefined);
			await postings?.close().catch(() => undefined);
			return undefined;
		}
	}

	/** The document id of `path`, or `undefined` when the commit does not hold it. */
	id(path: string): number | undefined {
		return this._ids.get(path);
	}

	/** The ascending ids of the documents that hold a gram in `bucket`. */
	async lookup(bucket: number): Promise<Uint32Array> {
		const range = Buffer.alloc(8);
		const { bytesRead } = await this._index.read(range, 0, 8, bucket * 4);
		if (bytesRead !== 8) {
			return new Uint32Array(0);
		}
		const start = range.readUInt32LE(0);
		const count = range.readUInt32LE(4) - start;
		if (count <= 0) {
			return new Uint32Array(0);
		}
		const body = Buffer.alloc(count * 4);
		const read = await this._postings.read(body, 0, body.length, start * 4);
		const ids = new Uint32Array(Math.floor(read.bytesRead / 4));
		for (let i = 0; i < ids.length; i++) {
			ids[i] = body.readUInt32LE(i * 4);
		}
		return ids;
	}

	async dispose(): Promise<void> {
		await Promise.all([this._index.close().catch(() => undefined), this._postings.close().catch(() => undefined)]);
	}
}
