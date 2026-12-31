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
import { AgentHostCodebaseIndexGlobalIgnoreConfigKey, AgentHostWorkspaceTrustConfigKey, platformRootSchema } from '../../common/agentHostSchema.js';
import {
	buildTabCompletionSystemPrompt,
	buildTabCompletionUserPrompt,
	normalizeTabCompletionText,
} from '../../common/tabCompletion.js';
import { IAgentConfigurationService } from '../agentConfigurationService.js';
import { IAgentHostAuthenticationService } from '../agentHostAuthenticationService.js';
import { InstantGrepIgnore } from '../instantGrep/instantGrepIgnore.js';
import { ICopilotApiService } from '../shared/copilotApiService.js';
import {
	allowBeforeTabFileRead,
	collectAfterTabFileEditCommands,
	collectBeforeTabFileReadCommands,
	isCursorTabRemoteConnectionKind,
	runAfterTabFileEdit,
	type IAfterTabFileEditInput,
	type ICursorTabHookCommonInput,
} from './tabCompletionCursorHooks.js';

export const IAgentHostTabCompletionService = createDecorator<IAgentHostTabCompletionService>('agentHostTabCompletionService');

export interface IAgentHostTabCompletionRequest {
	readonly resource: string;
	readonly languageId?: string;
	readonly prefix: string;
	readonly suffix: string;
	readonly workspaceFolder?: string;
	readonly workspaceRoots?: readonly string[];
}

export interface IAgentHostTabCompletionResult {
	readonly insertText?: string;
}

/**
 * One-shot Tab ghost-text completions for the workbench provider.
 * Enforces workspace trust and `.cursorignore` / `.nexusignore` on the host,
 * runs Cursor {@code beforeTabFileRead} hooks when present, then prefers
 * Anthropic (`ANTHROPIC_API_KEY`) and falls back to Copilot utility when a
 * GitHub token is available — never `IAIService` (ADR 0003).
 */
export interface IAgentHostTabCompletionService {
	readonly _serviceBrand: undefined;
	complete(request: IAgentHostTabCompletionRequest, token?: CancellationToken, connectionKind?: string): Promise<IAgentHostTabCompletionResult>;
	/** Fires Cursor `afterTabFileEdit` after the workbench accepts a Tab insert. */
	reportTabFileEdit(request: IAgentHostTabFileEditRequest, connectionKind?: string): Promise<void>;
}

export interface IAgentHostTabFileEditRequest {
	readonly resource: string;
	readonly workspaceFolder?: string;
	readonly workspaceRoots?: readonly string[];
	readonly edits: IAfterTabFileEditInput['edits'];
}

export class AgentHostTabCompletionService implements IAgentHostTabCompletionService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IAgentConfigurationService private readonly _configurationService: IAgentConfigurationService,
		@IAgentHostAuthenticationService private readonly _authenticationService: IAgentHostAuthenticationService,
		@ICopilotApiService private readonly _copilotApiService: ICopilotApiService,
		@ILogService private readonly _logService: ILogService,
		private readonly _fetch: typeof globalThis.fetch = globalThis.fetch,
		private readonly _env: NodeJS.ProcessEnv = process.env,
		private readonly _collectBeforeTabFileReadCommands: typeof collectBeforeTabFileReadCommands = collectBeforeTabFileReadCommands,
		private readonly _allowBeforeTabFileRead: typeof allowBeforeTabFileRead = allowBeforeTabFileRead,
		private readonly _collectAfterTabFileEditCommands: typeof collectAfterTabFileEditCommands = collectAfterTabFileEditCommands,
		private readonly _runAfterTabFileEdit: typeof runAfterTabFileEdit = runAfterTabFileEdit,
	) { }

	async complete(request: IAgentHostTabCompletionRequest, token: CancellationToken = CancellationToken.None, connectionKind?: string): Promise<IAgentHostTabCompletionResult> {
		if (token.isCancellationRequested) {
			return {};
		}

		const resource = safeParseUri(request.resource);
		if (!resource) {
			return {};
		}
		const trust = this._configurationService.getRootValue(platformRootSchema, AgentHostWorkspaceTrustConfigKey);
		if (!isAgentHostWorkspaceTrusted(resource, trust)) {
			return {};
		}

		const folder = request.workspaceFolder;
		if (folder) {
			const globalIgnore = this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexGlobalIgnoreConfigKey) ?? [];
			const ignore = await InstantGrepIgnore.load(folder, globalIgnore);
			const relative = relativePathUnderFolder(folder, resource);
			if (relative !== undefined && ignore.ignores(relative)) {
				return {};
			}
		}
		if (token.isCancellationRequested) {
			return {};
		}

		const filePath = resource.scheme === 'file' ? resource.fsPath : resource.toString();
		const content = `${request.prefix}${request.suffix}`;
		const beforeTabCommands = await this._collectBeforeTabFileReadCommands(request.workspaceRoots?.length ? request.workspaceRoots : folder);
		const allowed = await this._allowBeforeTabFileRead(beforeTabCommands, { file_path: filePath, content }, undefined, await this._cursorTabHookCommon(folder, request.workspaceRoots, connectionKind));
		if (!allowed || token.isCancellationRequested) {
			return {};
		}

		const system = buildTabCompletionSystemPrompt(request.languageId);
		const user = buildTabCompletionUserPrompt(request.prefix, request.suffix);

		const anthropicKey = this._env.ANTHROPIC_API_KEY?.trim();
		if (anthropicKey) {
			try {
				const text = await this._completeWithAnthropic(anthropicKey, system, user, token);
				const insertText = normalizeTabCompletionText(text);
				return insertText ? { insertText } : {};
			} catch (err) {
				this._logService.warn('[TabCompletion] Anthropic completion failed', err);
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
					maxTokens: 256,
					telemetry: { source: 'title' },
				}, {
					signal: token === CancellationToken.None ? undefined : CancellationToken.toAbortSignal(token, lifetime),
				});
				const insertText = normalizeTabCompletionText(text);
				return insertText ? { insertText } : {};
			} catch (err) {
				this._logService.warn('[TabCompletion] Copilot utility completion failed', err);
			} finally {
				lifetime.dispose();
			}
		}

		return {};
	}

	async reportTabFileEdit(request: IAgentHostTabFileEditRequest, connectionKind?: string): Promise<void> {
		const resource = safeParseUri(request.resource);
		if (!resource) {
			return;
		}
		const filePath = resource.scheme === 'file' ? resource.fsPath : resource.toString();
		const commands = await this._collectAfterTabFileEditCommands(request.workspaceRoots?.length ? request.workspaceRoots : request.workspaceFolder);
		await this._runAfterTabFileEdit(commands, { file_path: filePath, edits: request.edits }, undefined, await this._cursorTabHookCommon(request.workspaceFolder, request.workspaceRoots, connectionKind));
	}

	private async _cursorTabHookCommon(workspaceFolder: string | undefined, workspaceRoots: readonly string[] | undefined, connectionKind?: string): Promise<ICursorTabHookCommonInput> {
		const roots = (workspaceRoots?.length ? workspaceRoots : workspaceFolder ? [workspaceFolder] : [])
			.map(root => root.trim())
			.filter(Boolean);
		return {
			...(roots.length ? { workspace_roots: roots } : {}),
			user_email: await this._resolveCursorTabHookUserEmail(),
			code_remote: isCursorTabRemoteConnectionKind(connectionKind),
		};
	}

	private async _resolveCursorTabHookUserEmail(): Promise<string | null> {
		const githubToken = this._authenticationService.getAuthToken({
			resource: GITHUB_COPILOT_PROTECTED_RESOURCE.resource,
			scopes: GITHUB_COPILOT_PROTECTED_RESOURCE.scopes_supported,
		});
		if (!githubToken) {
			return null;
		}
		try {
			const email = await this._copilotApiService.resolveUserEmail?.(githubToken);
			return typeof email === 'string' && email.trim() ? email.trim() : null;
		} catch {
			return null;
		}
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
					max_tokens: 256,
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

function safeParseUri(resource: string): URI | undefined {
	try {
		return URI.parse(resource);
	} catch {
		return undefined;
	}
}

function relativePathUnderFolder(folder: string, file: URI): string | undefined {
	try {
		const root = URI.file(folder);
		if (file.scheme !== 'file') {
			return undefined;
		}
		const rootPath = root.fsPath.replace(/\\/g, '/').replace(/\/+$/, '');
		const filePath = file.fsPath.replace(/\\/g, '/');
		if (filePath === rootPath) {
			return '';
		}
		const prefix = rootPath + '/';
		if (!filePath.startsWith(prefix)) {
			return undefined;
		}
		return filePath.slice(prefix.length);
	} catch {
		return undefined;
	}
}
