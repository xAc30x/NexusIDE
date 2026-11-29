/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Database } from '@vscode/sqlite3';
import { Sequencer } from '../../../../base/common/async.js';
import { dbAll, dbClose, dbExec, dbOpen, dbRun, runMigrations, type ISessionDatabaseMigration } from '../sessionDatabase.js';
import type { ICodebaseIndexFileResult, ICodebaseIndexStoredFile } from './codebaseIndexProtocol.js';

/** What the store knows about a file, enough to tell whether it changed without reading it. */
export interface ICodebaseIndexStoredFileInfo extends ICodebaseIndexStoredFile {
	readonly mtime: number;
	readonly size: number;
	readonly hash: string;
}

const migrations: readonly ISessionDatabaseMigration[] = [{
	version: 1,
	sql: `CREATE TABLE files (
		folder TEXT NOT NULL,
		path TEXT NOT NULL,
		mtime INTEGER NOT NULL,
		size INTEGER NOT NULL,
		hash TEXT NOT NULL,
		chunks TEXT NOT NULL,
		PRIMARY KEY (folder, path)
	)`,
}];

/**
 * The on-disk copy of the codebase index: each file's modification time, size, content hash and chunks, keyed by
 * folder. Comparing a file's time and size with its row tells the host which files changed while it was not running,
 * so a restart reads only those. Statements are serialized because `@vscode/sqlite3` runs them in parallel.
 */
export class CodebaseIndexStore {

	private _database: Promise<Database> | undefined;
	/** Reads and writes run in order, so a read never misses a write that was queued before it. */
	private readonly _queue = new Sequencer();

	constructor(private readonly _path: string) { }

	getFiles(folderKey: string): Promise<ICodebaseIndexStoredFileInfo[]> {
		return this._queue.queue(async () => (await dbAll(await this._open(), 'SELECT path, mtime, size, hash, chunks FROM files WHERE folder = ?', [folderKey])).map(row => ({ relativePath: row.path as string, mtime: row.mtime as number, size: row.size as number, hash: row.hash as string, chunksJson: row.chunks as string })));
	}

	/** Stores each result; a result without chunks keeps the stored chunks and updates only the time and size. */
	updateFiles(folderKey: string, results: readonly ICodebaseIndexFileResult[]): Promise<void> {
		return this._write(async database => {
			for (const result of results) {
				if (result.chunks) {
					await dbRun(database, 'INSERT OR REPLACE INTO files (folder, path, mtime, size, hash, chunks) VALUES (?, ?, ?, ?, ?, ?)',
						[folderKey, result.relativePath, result.mtime, result.size, result.hash, JSON.stringify(result.chunks)]);
				} else {
					await dbRun(database, 'UPDATE files SET mtime = ?, size = ? WHERE folder = ? AND path = ?', [result.mtime, result.size, folderKey, result.relativePath]);
				}
			}
		});
	}

	removeFiles(folderKey: string, relativePaths: readonly string[]): Promise<void> {
		return this._write(async database => {
			for (const relativePath of relativePaths) {
				await dbRun(database, 'DELETE FROM files WHERE folder = ? AND path = ?', [folderKey, relativePath]);
			}
		});
	}

	/** Deletes everything stored for a folder, as when its trust is revoked. */
	removeFolder(folderKey: string): Promise<void> {
		return this._write(database => dbRun(database, 'DELETE FROM files WHERE folder = ?', [folderKey]));
	}

	async close(): Promise<void> {
		const database = this._database;
		this._database = undefined;
		if (database) {
			await this._queue.queue(async () => dbClose(await database));
		}
	}

	private _write(operation: (database: Database) => Promise<unknown>): Promise<void> {
		return this._queue.queue(async () => {
			const database = await this._open();
			await dbExec(database, 'BEGIN TRANSACTION');
			try {
				await operation(database);
				await dbExec(database, 'COMMIT');
			} catch (error) {
				await dbExec(database, 'ROLLBACK');
				throw error;
			}
		});
	}

	private _open(): Promise<Database> {
		return this._database ??= (async () => {
			const database = await dbOpen(this._path);
			await runMigrations(database, migrations);
			return database;
		})();
	}
}
