/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';

/**
 * Fires Cursor {@code workspaceOpen} after the workbench restores a trusted
 * workspace, and again when workspace folders change. The Agent Host owns
 * hook discovery and execution.
 */
export class NexusWorkspaceOpenHooksContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusWorkspaceOpenHooks';

	constructor(
		@IAgentHostService private readonly _agentHostService: IAgentHostService,
		@IWorkspaceContextService private readonly _workspaceContextService: IWorkspaceContextService,
		@IWorkspaceTrustManagementService private readonly _workspaceTrustService: IWorkspaceTrustManagementService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();
		this._register(this._workspaceContextService.onDidChangeWorkspaceFolders(() => {
			void this._fireWhenReady();
		}));
		void this._fireWhenReady();
	}

	private async _fireWhenReady(): Promise<void> {
		if (!this._workspaceTrustService.isWorkspaceTrusted()) {
			return;
		}
		const workspaceRoots = this._currentFileRoots();

		if (!workspaceRoots.length || !this._agentHostService.notifyWorkspaceOpen) {
			return;
		}
		try {
			await this._notify(workspaceRoots);
		} catch {
			try {
				await this._waitForHostStart();
				await this._notify(workspaceRoots);
			} catch (err) {
				this._logService.warn('[WorkspaceOpen] Failed to notify the Agent Host', err);
			}
		}
	}

	private _currentFileRoots(): string[] {
		return this._workspaceContextService.getWorkspace().folders
			.filter(folder => folder.uri.scheme === Schemas.file)
			.map(folder => folder.uri.fsPath);
	}

	private async _notify(workspaceRoots: readonly string[]): Promise<void> {
		await this._agentHostService.notifyWorkspaceOpen?.({ workspaceRoots });
	}

	private _waitForHostStart(): Promise<void> {
		if (this._agentHostService.connectionAvailable?.get()) {
			return Promise.resolve();
		}
		return new Promise(resolve => {
			const disposable = this._agentHostService.onAgentHostStart(() => {
				disposable.dispose();
				resolve();
			});
			this._register(disposable);
		});
	}
}

registerWorkbenchContribution2(NexusWorkspaceOpenHooksContribution.ID, NexusWorkspaceOpenHooksContribution, WorkbenchPhase.AfterRestored);
