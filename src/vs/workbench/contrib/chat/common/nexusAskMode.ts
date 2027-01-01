/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatMode } from './chatModes.js';

/**
 * Cursor isolates Ask Mode context from other modes: a read-only Ask transcript
 * must not share turns with Agent/Plan/Debug (or the reverse). When the session
 * already has requests, crossing the Ask boundary should start a new chat.
 */
export function needsAskModeContextIsolation(fromModeId: string, toModeId: string, requestCount: number): boolean {
	if (requestCount <= 0 || fromModeId === toModeId) {
		return false;
	}
	const fromAsk = fromModeId === ChatMode.Ask.id;
	const toAsk = toModeId === ChatMode.Ask.id;
	return fromAsk !== toAsk;
}
