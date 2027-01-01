/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../instantiation/common/instantiation.js';
import { ILogService } from '../../../log/common/log.js';
import { GITHUB_COPILOT_PROTECTED_RESOURCE } from '../../common/agent.js';
import { isAgentHostWorkspaceTrusted } from '../../common/agentHostWorkspaceTrust.js';
import { AgentHostWorkspaceTrustConfigKey, platformRootSchema } from '../../common/agentHostSchema.js';
import { AgentHostOneShotKind, buildInlineEditUserPrompt, systemPromptForOneShot } from '../../common/inlineEdit.js';
import { IAgentConfigurationService } from '../agentConfigurationService.js';
import { IAgentHostAuthenticationService } from '../agentHostAuthenticationService.js';
import { ICopilotApiService } from '../shared/copilotApiService.js';

export const IAgentHostInlineEditService = createDecorator<IAgentHostInlineEditService>('agentHostInlineEditService');

export interface IAgentHostInlineEditRequest {
	readonly resource: string;
	readonly languageId?: string;
	readonly prompt: string;
	readonly kind?: AgentHostOneShotKind;
}

export interface IAgentHostInlineEditResult {
	readonly text?: string;
	readonly error?: string;
}

/**
 * One-shot Ctrl+K inline edit on the Agent Host. Prefers Anthropic
 * (`ANTHROPIC_API_KEY`), then Copilot utility — never {@link IAIService} (ADR 0003).
 */
export interface IAgentHostInlineEditService {
	readonly _serviceBrand: undefined;
	edit(request: IAgentHostInlineEditRequest, token?: CancellationToken): Promise<IAgentHostInlineEditResult>;
}

export class AgentHostInlineEditService implements IAgentHostInlineEditService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IAgentConfigurationService private readonly _configurationService: IAgentConfigurationService,
		@IAgentHostAuthenticationService private readonly _authenticationService: IAgentHostAuthenticationService,
		@ICopilotApiService private readonly _copilotApiService: ICopilotApiService,
		@ILogService private readonly _logService: ILogService,
		private readonly _fetch: typeof globalThis.fetch = globalThis.fetch,
		private readonly _env: NodeJS.ProcessEnv = process.env,
	) { }

	async edit(request: IAgentHostInlineEditRequest, token: CancellationToken = CancellationToken.None): Promise<IAgentHostInlineEditResult> {
		if (token.isCancellationRequested) {
			return { error: 'Cancelled.' };
		}
		let resource: URI;
		try {
			resource = URI.parse(request.resource);
		} catch {
			return { error: 'Invalid file.' };
		}
		const trust = this._configurationService.getRootValue(platformRootSchema, AgentHostWorkspaceTrustConfigKey);
		if (!isAgentHostWorkspaceTrusted(resource, trust)) {
			return { error: request.kind === 'completion'
				? 'Tab is turned off in Restricted Mode. Trust this folder to use it.'
				: request.kind === 'boardDraft'
					? 'Board draft is turned off in Restricted Mode. Trust this folder to use it.'
					: 'Inline edit is turned off in Restricted Mode. Trust this folder to use it.' };
		}

		const system = systemPromptForOneShot(request.kind, request.languageId);
		const user = buildInlineEditUserPrompt(request.prompt);

		const anthropicKey = this._env.ANTHROPIC_API_KEY?.trim();
		if (anthropicKey) {
			try {
				const text = await this._completeWithAnthropic(anthropicKey, system, user, token);
				return text ? { text } : { error: 'Claude returned an empty reply.' };
			} catch (err) {
				this._logService.warn('[InlineEdit] Anthropic edit failed', err);
				return { error: err instanceof Error ? err.message : 'Claude could not finish the reply.' };
			}
		}

		const githubToken = this._authenticationService.getAuthToken({
			resource: GITHUB_COPILOT_PROTECTED_RESOURCE.resource,
			scopes: GITHUB_COPILOT_PROTECTED_RESOURCE.scopes_supported,
		});
		if (githubToken) {
			const lifetime = new DisposableStore();
			try {
				const text = await this._copilotApiService.utilityChatCompletion(githubToken, {
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user },
					],
					maxTokens: 4096,
					telemetry: { source: 'title' },
				}, {
					signal: token === CancellationToken.None ? undefined : CancellationToken.toAbortSignal(token, lifetime),
				});
				return text ? { text } : { error: 'Copilot returned an empty reply.' };
			} catch (err) {
				this._logService.warn('[InlineEdit] Copilot utility edit failed', err);
				return { error: err instanceof Error ? err.message : 'Copilot could not finish the reply.' };
			} finally {
				lifetime.dispose();
			}
		}

		return { error: 'No model is available for inline edit. Set ANTHROPIC_API_KEY or sign in to GitHub Copilot.' };
	}

	private async _completeWithAnthropic(apiKey: string, system: string, user: string, token: CancellationToken): Promise<string> {
		const lifetime = new DisposableStore();
		try {
			const response = await this._fetch('https://api.anthropic.com/v1/messages', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'x-api-key': apiKey,
					'anthropic-version': '2023-06-01',
				},
				body: JSON.stringify({
					model: this._env.ANTHROPIC_MODEL?.trim() || 'claude-haiku-4-5-20251001',
					max_tokens: 4096,
					system,
					messages: [{ role: 'user', content: user }],
				}),
				signal: token === CancellationToken.None ? undefined : CancellationToken.toAbortSignal(token, lifetime),
			});
			if (!response.ok) {
				const body = await response.text().catch(() => '');
				throw new Error(`Anthropic ${response.status}: ${body.slice(0, 200)}`);
			}
			const json = await response.json() as { content?: ReadonlyArray<{ type?: string; text?: string }> };
			return (json.content ?? []).filter(part => part.type === 'text' && part.text).map(part => part.text!).join('');
		} finally {
			lifetime.dispose();
		}
	}
}
