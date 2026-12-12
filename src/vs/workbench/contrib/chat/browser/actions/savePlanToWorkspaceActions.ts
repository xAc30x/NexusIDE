/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { CURSOR_PLANS_SOURCE_FOLDER, isInWorkspacePlansFolder, savePlanToWorkspace } from '../../common/cursorPlans.js';
import { CHAT_CATEGORY } from './chatActions.js';

export const SAVE_PLAN_TO_WORKSPACE_COMMAND_ID = 'workbench.action.chat.savePlanToWorkspace';

class SavePlanToWorkspaceAction extends Action2 {
	constructor() {
		super({
			id: SAVE_PLAN_TO_WORKSPACE_COMMAND_ID,
			title: localize2('chat.savePlanToWorkspace.title', "Save Plan to Workspace"),
			f1: true,
			category: CHAT_CATEGORY,
			precondition: ChatContextKeys.enabled,
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled,
			},
		});
	}

	override async run(accessor: ServicesAccessor, planUri?: URI): Promise<URI | undefined> {
		const fileService = accessor.get(IFileService);
		const workspaceService = accessor.get(IWorkspaceContextService);
		const openerService = accessor.get(IOpenerService);
		const notificationService = accessor.get(INotificationService);

		if (!planUri) {
			return undefined;
		}

		const folder = workspaceService.getWorkspace().folders[0];
		if (!folder) {
			notificationService.notify({
				severity: Severity.Warning,
				message: localize('chat.savePlanToWorkspace.noFolder', "Open a folder to save the plan to the workspace."),
			});
			return undefined;
		}

		if (isInWorkspacePlansFolder(planUri)) {
			await openerService.open(planUri);
			return planUri;
		}

		try {
			const saved = await savePlanToWorkspace(fileService, planUri, folder.uri, CURSOR_PLANS_SOURCE_FOLDER);
			await openerService.open(saved);
			return saved;
		} catch (error) {
			notificationService.error(localize('chat.savePlanToWorkspace.failed', "Failed to save plan to workspace."));
			throw error;
		}
	}
}

export function registerSavePlanToWorkspaceActions(): DisposableStore {
	const store = new DisposableStore();
	store.add(registerAction2(SavePlanToWorkspaceAction));
	return store;
}
