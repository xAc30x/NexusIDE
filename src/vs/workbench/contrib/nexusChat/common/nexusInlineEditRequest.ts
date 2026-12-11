/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { AIResult, IAIService } from '../../../../platform/ai/common/ai.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';

/**
 * Legacy Claude CLI provider id. Kept for the IAIService fallback path until
 * that stack is removed (ADR 0003: Ctrl+K runs on the Agent Host first).
 */
export const INLINE_EDIT_PROVIDER_ID = 'claude-cli';

/** Longest wait between stream reads when no event arrives. */
const READ_FALLBACK_MS = 500;

export interface IInlineEditHostRequest {
	readonly resource: URI;
	readonly languageId: string;
	readonly prompt: string;
}

/**
 * Prefers the Agent Host one-shot inline edit RPC. Falls back to Claude CLI
 * through {@link IAIService} only when the host does not advertise the capability.
 */
export async function requestInlineEdit(
	agentHost: IAgentHostService,
	aiService: IAIService,
	request: IInlineEditHostRequest,
	token: CancellationToken,
): Promise<AIResult<string>> {
	if (agentHost.requestInlineEdit) {
		const result = await agentHost.requestInlineEdit({
			resource: request.resource.toString(),
			languageId: request.languageId,
			prompt: request.prompt,
		}, token);
		if (token.isCancellationRequested) {
			return { ok: false, error: 'Cancelled.' };
		}
		if (result.error && !result.text) {
			// Host missing capability → fall through to Claude CLI.
			if (result.error.includes('does not support inline edit')) {
				return requestInlineEditViaAIService(aiService, request.prompt, token);
			}
			return { ok: false, error: result.error };
		}
		if (result.text) {
			return { ok: true, value: result.text };
		}
		return { ok: false, error: 'Empty reply.' };
	}
	return requestInlineEditViaAIService(aiService, request.prompt, token);
}

/**
 * Sends one inline edit request in `edit` mode and returns the whole reply
 * text once the run ends. Cancelling the token cancels the run and returns
 * at once.
 */
export async function requestInlineEditViaAIService(aiService: IAIService, prompt: string, token: CancellationToken): Promise<AIResult<string>> {
	const providers = await aiService.listProviders();
	if (!providers.ok) {
		return providers;
	}
	const claude = providers.value.find(provider => provider.id === INLINE_EDIT_PROVIDER_ID);
	if (!claude?.available) {
		return { ok: false, error: 'Claude is not available. Check that the claude program is installed and signed in, then try again.' };
	}
	if (token.isCancellationRequested) {
		return { ok: false, error: 'Cancelled.' };
	}

	const threadId = `nexus-inline-edit-${generateUuid()}`;
	const started = await aiService.sendMessage({ threadId, providerId: INLINE_EDIT_PROVIDER_ID, mode: 'edit', prompt });
	if (!started.ok) {
		return started;
	}
	const { streamId } = started.value;

	const store = new DisposableStore();
	let wake: (() => void) | undefined;
	store.add(aiService.onDidStreamDelta(delta => {
		if (delta.streamId === streamId) {
			wake?.();
		}
	}));
	store.add(token.onCancellationRequested(() => wake?.()));

	try {
		let text = '';
		let cursor = 0;
		while (true) {
			if (token.isCancellationRequested) {
				void aiService.cancelRun(threadId);
				return { ok: false, error: 'Cancelled.' };
			}
			const read = await aiService.readStream(streamId, cursor);
			if (!read.ok) {
				return read;
			}
			const { chunks, nextCursor, truncated } = read.value;
			if (truncated || (chunks.length > 0 && chunks[0].cursor !== cursor)) {
				return { ok: false, error: 'Part of the reply was lost. Try again.' };
			}
			for (const chunk of chunks) {
				if (chunk.kind === 'text') {
					text += chunk.text;
				} else if (chunk.kind === 'end') {
					if (chunk.reason === 'completed') {
						return { ok: true, value: text };
					}
					if (chunk.reason === 'cancelled') {
						return { ok: false, error: 'Cancelled.' };
					}
					return { ok: false, error: chunk.error ?? 'Claude could not finish the reply.' };
				}
			}
			cursor = nextCursor;
			if (chunks.length === 0) {
				await new Promise<void>(resolve => {
					const timer = setTimeout(done, READ_FALLBACK_MS);
					function done() {
						clearTimeout(timer);
						wake = undefined;
						resolve();
					}
					wake = done;
				});
			}
		}
	} finally {
		store.dispose();
	}
}
