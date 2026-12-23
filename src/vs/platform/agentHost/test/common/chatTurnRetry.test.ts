/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { isFallbackResendRetryable, isTemporaryTurnFailure, turnHasVisibleAgentOutput } from '../../common/chatTurnRetry.js';
import { ResponsePartKind, ToolCallConfirmationReason, ToolCallStatus } from '../../common/state/sessionState.js';

suite('chatTurnRetry', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('temporary connection failures can resume', () => {
		assert.strictEqual(isTemporaryTurnFailure({ errorType: 'requestFailed', message: 'failed' }), true);
		assert.strictEqual(isTemporaryTurnFailure({ errorType: 'error_during_execution', message: 'socket hang up' }), true);
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'sendFailed',
			message: 'network',
			_meta: { chatError: { fetchError: { type: 'networkError' } } },
		}), true);
	});

	test('quota, sign-in, rate-limit, filter, and interrupted turns are not temporary', () => {
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'error_during_execution',
			message: 'quota',
			_meta: { chatError: { fetchError: { type: 'quotaExceeded' } } },
		}), false);
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'sendFailed',
			message: 'unauthorized',
			_meta: { chatError: { fetchError: { type: 'agent_unauthorized' } } },
		}), false);
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'rate_limit',
			message: 'Slow down',
			_meta: { chatError: { fetchError: { type: 'rateLimited' } } },
		}), false);
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'error_during_execution',
			message: 'filtered',
			_meta: { chatError: { fetchError: { type: 'filtered' } } },
		}), false);
		assert.strictEqual(isTemporaryTurnFailure({
			errorType: 'executionInterrupted',
			message: 'The agent was interrupted before this request finished.',
		}), false);
	});

	test('fallback resend is offered except for quota and sign-in', () => {
		assert.strictEqual(isFallbackResendRetryable({
			errorType: 'rate_limit',
			message: 'Slow down',
			_meta: { chatError: { fetchError: { type: 'rateLimited' } } },
		}), true);
		assert.strictEqual(isFallbackResendRetryable({
			errorType: 'error_during_execution',
			message: 'off topic',
			_meta: { chatError: { fetchError: { type: 'offTopic' } } },
		}), true);
		assert.strictEqual(isFallbackResendRetryable({
			errorType: 'quota',
			message: 'Quota exceeded',
			_meta: { chatError: { fetchError: { type: 'quotaExceeded' } } },
		}), false);
		assert.strictEqual(isFallbackResendRetryable({
			errorType: 'sendFailed',
			message: 'unauthorized',
			_meta: { chatError: { fetchError: { type: 'agent_unauthorized' } } },
		}), false);
	});

	test('reply text or a tool call counts as visible output', () => {
		assert.strictEqual(turnHasVisibleAgentOutput({ responseParts: [] }), false);
		assert.strictEqual(turnHasVisibleAgentOutput({
			responseParts: [{ kind: ResponsePartKind.Markdown, id: 'a', content: 'hello' }],
		}), true);
		assert.strictEqual(turnHasVisibleAgentOutput({
			responseParts: [{
				kind: ResponsePartKind.ToolCall,
				toolCall: {
					status: ToolCallStatus.Running,
					toolCallId: 't1',
					toolName: 'Read',
					displayName: 'Read',
					invocationMessage: 'Reading',
					confirmed: ToolCallConfirmationReason.NotNeeded,
				},
			}],
		}), true);
	});
});
