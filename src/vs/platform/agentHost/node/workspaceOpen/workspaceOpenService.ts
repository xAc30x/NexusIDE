/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../instantiation/common/instantiation.js';
import { ILogService } from '../../../log/common/log.js';
import { GITHUB_COPILOT_PROTECTED_RESOURCE } from '../../common/agent.js';
import { isAgentHostWorkspaceTrusted } from '../../common/agentHostWorkspaceTrust.js';
import { AgentHostWorkspaceTrustConfigKey, platformRootSchema } from '../../common/agentHostSchema.js';
import { IAgentConfigurationService } from '../agentConfigurationService.js';
import { IAgentHostAuthenticationService } from '../agentHostAuthenticationService.js';
import { ICopilotApiService } from '../shared/copilotApiService.js';
import {
	collectCursorWorkspaceOpenHookCommands,
	isCursorWorkspaceOpenRemoteConnectionKind,
	runCursorWorkspaceOpenHooks,
} from './workspaceOpenCursorHooks.js';

export const IAgentHostWorkspaceOpenService = createDecorator<IAgentHostWorkspaceOpenService>('agentHostWorkspaceOpenService');

export interface IAgentHostWorkspaceOpenRequest {
	readonly workspaceRoots: readonly string[];
}

/**
 * Fires Cursor {@code workspaceOpen} when the IDE opens a trusted workspace
 * and when the workspace folder set changes. Independent of Copilot SessionHooks.
 */
export interface IAgentHostWorkspaceOpenService {
	readonly _serviceBrand: undefined;
	notifyWorkspaceOpen(request: IAgentHostWorkspaceOpenRequest, connectionKind?: string): Promise<void>;
	/** Absolute plugin directories returned by the latest workspaceOpen fire. */
	getWorkspaceOpenPluginPaths(): readonly string[];
	/** Resolves after any in-flight workspaceOpen fire finishes. */
	whenWorkspaceOpenSettled(): Promise<void>;
	/** Fires after workspaceOpen stores a new pluginPaths result. */
	readonly onDidChangePluginPaths: Event<void>;
}

export class AgentHostWorkspaceOpenService extends Disposable implements IAgentHostWorkspaceOpenService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangePluginPaths = this._register(new Emitter<void>());
	readonly onDidChangePluginPaths = this._onDidChangePluginPaths.event;

	private _lastFiredKey: string | undefined;
	private _queue: Promise<void> = Promise.resolve();
	private _pluginPaths: readonly string[] = [];

	constructor(
		@IAgentConfigurationService private readonly _configurationService: IAgentConfigurationService,
		@IAgentHostAuthenticationService private readonly _authenticationService: IAgentHostAuthenticationService,
		@ICopilotApiService private readonly _copilotApiService: ICopilotApiService,
		@ILogService private readonly _logService: ILogService,
		private readonly _collectCommands: typeof collectCursorWorkspaceOpenHookCommands = collectCursorWorkspaceOpenHookCommands,
		private readonly _runHooks: typeof runCursorWorkspaceOpenHooks = runCursorWorkspaceOpenHooks,
	) {
		super();
	}

	notifyWorkspaceOpen(request: IAgentHostWorkspaceOpenRequest, connectionKind?: string): Promise<void> {
		const run = this._queue.then(() => this._notifyWorkspaceOpen(request, connectionKind));
		this._queue = run.catch(() => { });
		return run;
	}

	getWorkspaceOpenPluginPaths(): readonly string[] {
		return this._pluginPaths;
	}

	whenWorkspaceOpenSettled(): Promise<void> {
		return this._queue;
	}

	private async _notifyWorkspaceOpen(request: IAgentHostWorkspaceOpenRequest, connectionKind?: string): Promise<void> {
		const roots = request.workspaceRoots.map(root => root.trim()).filter(Boolean);
		if (!roots.length) {
			return;
		}
		const trust = this._configurationService.getRootValue(platformRootSchema, AgentHostWorkspaceTrustConfigKey);
		if (!roots.every(root => isAgentHostWorkspaceTrusted(URI.file(root), trust))) {
			return;
		}
		const key = roots.join('\0');
		if (this._lastFiredKey === key) {
			return;
		}
		this._lastFiredKey = key;
		try {
			const commands = await this._collectCommands(roots);
			const pluginPaths = await this._runHooks(commands, {
				workspace_roots: roots,
				user_email: await this._resolveUserEmail(),
				code_remote: isCursorWorkspaceOpenRemoteConnectionKind(connectionKind),
			});
			this._pluginPaths = await existingPluginDirectories(pluginPaths);
			this._onDidChangePluginPaths.fire();
		} catch (err) {
			this._lastFiredKey = undefined;
			this._logService.warn('[WorkspaceOpen] Cursor workspaceOpen hooks failed', err);
		}
	}

	private async _resolveUserEmail(): Promise<string | null> {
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
}

async function existingPluginDirectories(paths: readonly string[]): Promise<readonly string[]> {
	const directories: string[] = [];
	for (const path of paths) {
		try {
			if ((await fs.stat(path)).isDirectory()) {
				directories.push(path);
			}
		} catch {
			// Missing plugin paths are ignored.
		}
	}
	return directories;
}
