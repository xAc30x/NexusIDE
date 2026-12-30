/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { URI } from '../../../../base/common/uri.js';
import { AIResult } from '../../../../platform/ai/common/ai.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';

export interface IInlineEditHostRequest {
	readonly resource: URI;
	readonly languageId: string;
	readonly prompt: string;
}

/**
 * Runs Ctrl/Cmd+K through the Agent Host one-shot inline edit RPC only
 * (ADR 0003: one engine — no Claude CLI / IAIService fallback).
 */
export async function requestInlineEdit(
	agentHost: IAgentHostService,
	request: IInlineEditHostRequest,
	token: CancellationToken,
): Promise<AIResult<string>> {
	if (!agentHost.requestInlineEdit) {
		return { ok: false, error: 'Inline edit requires the Agent Host. Start NexusIDE with Agent Host enabled and try again.' };
	}
	const result = await agentHost.requestInlineEdit({
		resource: request.resource.toString(),
		languageId: request.languageId,
		prompt: request.prompt,
	}, token);
	if (token.isCancellationRequested) {
		return { ok: false, error: 'Cancelled.' };
	}
	if (result.error && !result.text) {
		return { ok: false, error: result.error };
	}
	if (result.text) {
		return { ok: true, value: result.text };
	}
	return { ok: false, error: 'Empty reply.' };
}
