/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parentPort, workerData } from 'worker_threads';
import { CodebaseIndexEngine } from './codebaseIndexEngine.js';
import type { ICodebaseIndexFileRequest, ICodebaseIndexStoredFile, ICodebaseIndexWorkerData, ICodebaseIndexWorkerRequest, ICodebaseIndexWorkerResponse } from './codebaseIndexProtocol.js';
import { createCodebaseIndexParser } from './codebaseIndexTreeSitter.js';

// Tree-sitter failing to load leaves chunking by lines, so the index still works without grammars.
const engine = createCodebaseIndexParser((workerData as ICodebaseIndexWorkerData).treeSitterRoot).then(parser => new CodebaseIndexEngine(parser), () => new CodebaseIndexEngine(undefined));

/** Runs one request. The arguments come from the host's typed {@link ICodebaseIndexWorkerApi} calls. */
function dispatch(instance: CodebaseIndexEngine, { fn, args }: ICodebaseIndexWorkerRequest): unknown {
	const folderKey = args[0] as string;
	switch (fn) {
		case 'load': return instance.load(folderKey, args[1] as ICodebaseIndexStoredFile[]);
		case 'index': return instance.index(folderKey, args[1] as ICodebaseIndexFileRequest[], args[2] as number);
		case 'remove': return instance.remove(folderKey, args[1] as string[]);
		case 'search': return instance.search(folderKey, args[1] as string, args[2] as number, args[3] as string | undefined);
		case 'drop': return instance.drop(folderKey);
	}
}

// Requests run one at a time, in order, so a search never sees a half-applied batch.
let queue: Promise<void> = Promise.resolve();

parentPort?.on('message', (request: ICodebaseIndexWorkerRequest) => {
	queue = queue.then(async () => {
		let response: ICodebaseIndexWorkerResponse;
		try {
			response = { id: request.id, res: await dispatch(await engine, request) };
		} catch (error) {
			const err = error instanceof Error ? error : new Error(String(error));
			response = { id: request.id, err: { message: err.message, stack: err.stack } };
		}
		parentPort?.postMessage(response);
	});
});
