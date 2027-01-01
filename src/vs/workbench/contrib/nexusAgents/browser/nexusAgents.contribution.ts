/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { OPEN_AGENTS_WINDOW_COMMAND_ID } from '../../chat/common/constants.js';
import { MANAGE_TRUST_COMMAND_ID } from '../../workspace/common/workspace.js';
import { IProjectPlanService, ProjectPlanService } from './projectPlanService.js';
import { decideEditorWorkspaceOpen } from '../common/workspaceOpenDecision.js';
import { INexusAgentsUi, NexusAgentsUi } from './nexusAgentsUi.js';

registerSingleton(IProjectPlanService, ProjectPlanService, InstantiationType.Delayed);
registerSingleton(INexusAgentsUi, NexusAgentsUi, InstantiationType.Delayed);

export const RESTRICTED_AGENTS_MESSAGE = localize('nexus.agents.restricted', "This folder is in Restricted Mode, so NexusIDE will not start a Project grill or write .nexuside/workspace-board.md until you trust the workspace.");

/**
 * Editor window: an incomplete trusted folder opens the Agents window.
 * A present Project plan leaves layout alone. Restricted Mode explains why.
 */
export class EditorIncompleteWorkspaceContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusEditorIncompleteWorkspace';

	constructor(
		@IProjectPlanService private readonly projectPlanService: IProjectPlanService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@ICommandService private readonly commandService: ICommandService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
		if (this.environmentService.isSessionsWindow) {
			return;
		}
		void this.evaluate();
		this._register(this.workspaceTrustManagementService.onDidChangeTrust(() => void this.evaluate()));
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(() => void this.evaluate()));
	}

	private async evaluate(): Promise<void> {
		const presence = await this.projectPlanService.folderPlanPresence();
		const decision = decideEditorWorkspaceOpen(this.workspaceTrustManagementService.isWorkspaceTrusted(), presence);
		switch (decision.kind) {
			case 'leaveLayout':
			case 'resumeBoard':
			case 'needFolder':
				return;
			case 'explainRestricted':
				this.notificationService.notify({
					severity: Severity.Warning,
					message: RESTRICTED_AGENTS_MESSAGE,
					actions: {
						primary: [{
							id: 'nexus.agents.trust',
							label: localize('nexus.agents.trust', "Trust Workspace"),
							tooltip: '',
							class: undefined,
							enabled: true,
							run: () => this.commandService.executeCommand(MANAGE_TRUST_COMMAND_ID),
						}],
					},
				});
				return;
			case 'openAgentsAndGrill': {
				const folder = this.workspaceContextService.getWorkspace().folders[decision.folderIndex];
				if (folder) {
					await this.commandService.executeCommand(OPEN_AGENTS_WINDOW_COMMAND_ID, { folderUri: folder.uri });
				}
				return;
			}
			default: {
				const exhaustive: never = decision;
				return exhaustive;
			}
		}
	}
}

registerWorkbenchContribution2(EditorIncompleteWorkspaceContribution.ID, EditorIncompleteWorkspaceContribution, WorkbenchPhase.AfterRestored);
