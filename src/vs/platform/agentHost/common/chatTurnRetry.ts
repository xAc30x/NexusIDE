/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readForwardedChatErrorFetchType } from './meta/errorMeta.js';
import { ResponsePartKind, type ErrorInfo, type Turn } from './state/sessionState.js';

/** Automatic resume waits, in order, after a temporary failure. */
export const AUTOMATIC_TURN_RESUME_DELAYS_MS = [2000, 4000] as const;

const NON_TEMPORARY_FETCH_TYPES = new Set([
	'quotaExceeded',
	'rateLimited',
	'canceled',
	'filtered',
	'filteredRetry',
	'promptFiltered',
	'offTopic',
	'agent_unauthorized',
	'badRequest',
	'notFound',
	'extensionBlocked',
]);

const TEMPORARY_FETCH_TYPES = new Set([
	'networkError',
	'failed',
	'unknown',
	'agent_failed_dependency',
]);

const TEMPORARY_ERROR_TYPES = new Set([
	'error_during_execution',
	'requestFailed',
	'sendFailed',
	'network',
	'query',
	'failed',
	'timeout',
]);

const TEMPORARY_MESSAGE_PATTERN = /timeout|timed out|stall|econnreset|econnrefused|socket hang up|network|disconnected|connection reset|stream ended/i;

/**
 * True when a turn failed for a temporary reason that can be resumed:
 * dropped connection, stall, timeout, or a generic provider failure.
 * Quota, sign-in, rate-limit, filter, cancel, and off-topic failures are not temporary.
 */
export function isTemporaryTurnFailure(error: ErrorInfo): boolean {
	const fetchType = readForwardedChatErrorFetchType(error);
	if (fetchType && NON_TEMPORARY_FETCH_TYPES.has(fetchType)) {
		return false;
	}
	if (error.errorType === 'executionInterrupted' || error.errorType === 'policyResolutionFailed') {
		return false;
	}
	if (fetchType && TEMPORARY_FETCH_TYPES.has(fetchType)) {
		return true;
	}
	if (TEMPORARY_ERROR_TYPES.has(error.errorType)) {
		return true;
	}
	return TEMPORARY_MESSAGE_PATTERN.test(error.message);
}

/** True when the user can resend the same message after this failure. */
export function isFallbackResendRetryable(error: ErrorInfo): boolean {
	const fetchType = readForwardedChatErrorFetchType(error);
	if (fetchType === 'quotaExceeded' || fetchType === 'agent_unauthorized') {
		return false;
	}
	if (error.errorType === 'quota' || error.errorType === 'quotaExceeded') {
		return false;
	}
	return true;
}

/** True when automatic resume should stop because the turn already produced reply text or a tool call. */
export function turnHasVisibleAgentOutput(turn: Pick<Turn, 'responseParts'> | undefined): boolean {
	if (!turn) {
		return false;
	}
	return turn.responseParts.some(part => {
		if (part.kind === ResponsePartKind.Markdown) {
			return part.content.trim().length > 0;
		}
		return part.kind === ResponsePartKind.ToolCall;
	});
}
