/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { constObservable, IObservable } from '../../../../base/common/observable.js';
import { basename, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IFileDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IWorkspaceEditingService } from '../../../services/workspaces/common/workspaceEditing.js';
import { AbstractCustomView } from '../../sessions/browser/customView.js';
import { ISessionsManagementService } from '../../sessions/common/sessionsManagement.js';
import { ISessionsService } from '../../sessions/browser/sessionsService.js';
import { newProjectFolderName } from '../common/projectGrill.js';
import { INexusAgentsUi } from './nexusAgentsUi.js';
import { startProjectGrill } from './taskDelegate.js';

export const NEW_PROJECT_VIEW_ID = 'nexus.agents.newProject';

/** Popup for a project that does not exist yet: name the folder, say what it will be, then the agent grills the roadmap. */
export class NewProjectView extends AbstractCustomView {

	readonly title: IObservable<string> = constObservable(localize('nexus.newProject.title', "New project"));
	override readonly description = constObservable(localize('nexus.newProject.description', "Create a folder and repository. The agent then grills the roadmap."));

	private container: HTMLElement | undefined;
	private name = '';
	private brief = '';
	private parent: URI | undefined;
	private creating = false;

	constructor(
		@INexusAgentsUi private readonly ui: INexusAgentsUi,
		@IFileService private readonly fileService: IFileService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IWorkspaceEditingService private readonly workspaceEditingService: IWorkspaceEditingService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@ICommandService private readonly commandService: ICommandService,
		@ISessionsManagementService private readonly sessionsManagementService: ISessionsManagementService,
		@ISessionsService private readonly sessionsService: ISessionsService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
	}

	render(container: HTMLElement): void {
		this.container = container;
		this.name = '';
		this.brief = '';
		this.parent = undefined;
		this.creating = false;
		void this.fileDialogService.defaultFolderPath().then(folder => {
			this.parent = folder;
			this.draw();
		});
		this.draw();
	}

	layout(_width: number, _height: number): void { }

	private draw(): void {
		if (!this.container) {
			return;
		}
		clearNode(this.container);
		const root = append(this.container, $('.nexus-agents-view'));
		if (this.creating) {
			append(root, $('p', undefined, localize('nexus.newProject.creating', "Creating the folder and starting the Project grill…")));
			return;
		}
		append(root, $('h3', undefined, localize('nexus.newProject.nameLabel', "Project name")));
		const name = append(root, $('input.nexus-grill-text', { type: 'text' })) as HTMLInputElement;
		name.value = this.name;
		name.placeholder = localize('nexus.newProject.namePlaceholder', "Folder name");
		name.oninput = () => { this.name = name.value; };
		append(root, $('h3', undefined, localize('nexus.newProject.briefLabel', "What will this project be?")));
		const brief = append(root, $('textarea.nexus-grill-text')) as HTMLTextAreaElement;
		brief.value = this.brief;
		brief.placeholder = localize('nexus.newProject.briefPlaceholder', "One answer is enough. The agent will ask what is still missing.");
		brief.oninput = () => { this.brief = brief.value; };
		append(root, $('p', undefined, localize('nexus.newProject.parent', "Folder: {0}", this.parent ? this.parent.fsPath : localize('nexus.newProject.noParent', "Choose a parent folder"))));
		const actions = append(root, $('.nexus-grill-actions'));
		const choose = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.newProject.choose', "Choose Parent Folder"))) as HTMLButtonElement;
		choose.onclick = () => void this.chooseParent();
		const create = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.newProject.create', "Create Project"))) as HTMLButtonElement;
		create.onclick = () => void this.create();
		const cancel = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.newProject.cancel', "Cancel"))) as HTMLButtonElement;
		cancel.onclick = () => void this.ui.completeNewProject(undefined);
	}

	private async chooseParent(): Promise<void> {
		const picked = await this.fileDialogService.showOpenDialog({
			canSelectFiles: false,
			canSelectFolders: true,
			canSelectMany: false,
			title: localize('nexus.newProject.chooseTitle', "Choose Parent Folder"),
			defaultUri: this.parent,
		});
		if (picked?.[0]) {
			this.parent = picked[0];
			this.draw();
		}
	}

	private async create(): Promise<void> {
		let folderName: string;
		try {
			folderName = newProjectFolderName(this.name);
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
			return;
		}
		if (!this.parent) {
			this.notificationService.error(localize('nexus.newProject.needParent', "Choose the folder that will hold this project."));
			return;
		}
		const folder = joinPath(this.parent, folderName);
		if (await this.fileService.exists(folder)) {
			this.notificationService.error(localize('nexus.newProject.exists', "{0} already exists.", basename(folder)));
			return;
		}
		this.creating = true;
		this.draw();
		try {
			await this.fileService.createFolder(folder);
			await this.workspaceTrustManagementService.setUrisTrust([folder], true);
			const current = this.workspaceContextService.getWorkspace().folders;
			if (!current.some(candidate => candidate.uri.toString() === folder.toString())) {
				await this.workspaceEditingService.updateFolders(0, current.length, [{ uri: folder }]);
			}
			try {
				await this.commandService.executeCommand('git.init', true);
			} catch (error) {
				this.notificationService.warn(error instanceof Error ? error.message : String(error));
			}
			await startProjectGrill(this.sessionsManagementService, this.sessionsService, folder, folderName, this.brief);
			await this.ui.completeNewProject(folder);
		} catch (error) {
			this.creating = false;
			this.notificationService.error(error instanceof Error ? error.message : String(error));
			this.draw();
		}
	}
}
