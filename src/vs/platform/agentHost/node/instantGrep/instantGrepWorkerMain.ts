/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parentPort, workerData } from 'worker_threads';
import { buildInstantGrepIndex, type IInstantGrepBuildRequest, type InstantGrepBuildResult } from './instantGrepBuild.js';

/** What the worker posts back: the build result, or the error that stopped it. */
export type InstantGrepWorkerResponse =
	| { readonly kind: 'result'; readonly result: InstantGrepBuildResult }
	| { readonly kind: 'error'; readonly message: string; readonly stack?: string };

// One worker builds one index and exits, so its memory is returned as soon as the build ends.
buildInstantGrepIndex(workerData as IInstantGrepBuildRequest).then(
	result => parentPort?.postMessage({ kind: 'result', result } satisfies InstantGrepWorkerResponse),
	(error: unknown) => {
		const err = error instanceof Error ? error : new Error(String(error));
		parentPort?.postMessage({ kind: 'error', message: err.message, stack: err.stack } satisfies InstantGrepWorkerResponse);
	},
);
