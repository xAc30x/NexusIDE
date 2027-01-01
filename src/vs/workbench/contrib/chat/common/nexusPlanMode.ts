/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatMode } from './chatModes.js';

/**
 * Cursor isolates Plan Mode context from other modes: a planning transcript
 * must not share turns with Agent/Ask/Debug (or the reverse). When the session
 * already has requests, crossing the Plan boundary should start a new chat.
 */
export function needsPlanModeContextIsolation(fromModeId: string, toModeId: string, requestCount: number): boolean {
	if (requestCount <= 0 || fromModeId === toModeId) {
		return false;
	}
	const fromPlan = fromModeId === ChatMode.Plan.id;
	const toPlan = toModeId === ChatMode.Plan.id;
	return fromPlan !== toPlan;
}
