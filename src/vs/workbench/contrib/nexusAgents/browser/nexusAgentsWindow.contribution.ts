/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/nexusAgents.css';
import './nexusAgents.contribution.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { basename } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkspaceTrustManagementService, IWorkspaceTrustRequestService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IFileDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ICustomViewService } from '../../sessions/browser/customView.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { IGitService } from '../../git/common/gitService.js';
import { ISessionsManagementService } from '../../sessions/common/sessionsManagement.js';
import { ISessionsService } from '../../sessions/browser/sessionsService.js';
import { IWorkbenchGitHubService } from '../../../services/github/common/githubService.js';
import { IProjectPlanService, RestrictedPlanWriteError } from './projectPlanService.js';
import { decideAgentsWindowOpen, nextIncompleteFolderIndex } from '../common/workspaceOpenDecision.js';
import { PROJECT_GRILL_VIEW_ID, ProjectGrillView, TASK_BOARD_VIEW_ID, TaskBoardView } from './nexusAgentsViews.js';
import { NEW_PROJECT_VIEW_ID, NewProjectView } from './newProjectView.js';
import { activeModule, allTasksReadyOrDone, findModule, findTask, moduleStatus, taskBranchName } from '../common/projectPlan.js';
import { approveModuleDone, approveTaskDone, setTaskState } from '../common/projectPlanEdits.js';
import { nextTaskState, proposedDoneFromPullRequest, syncTaskStateFromPullRequest } from '../common/taskLifecycle.js';
import { ensureTaskWorktree, isSessionStopped, lookupTaskPullRequest, resumeTaskReview, startModuleDelegate, startProjectGrill, startTaskDelegate, stopTaskDelegate } from './taskDelegate.js';
import { INexusAgentsUi } from './nexusAgentsUi.js';
import { RESTRICTED_AGENTS_MESSAGE } from './nexusAgents.contribution.js';

export class AgentsWindowProjectContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusAgentsWindowProject';

	private readonly poll: RunOnceScheduler;
	private disposed = false;
	private pendingNewProject: ((folder: URI | undefined) => void) | undefined;

	constructor(
		@IProjectPlanService private readonly projectPlanService: IProjectPlanService,
		@INexusAgentsUi private readonly ui: INexusAgentsUi,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IWorkspaceTrustRequestService private readonly workspaceTrustRequestService: IWorkspaceTrustRequestService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
		@ICustomViewService private readonly customViewService: ICustomViewService,
		@INotificationService private readonly notificationService: INotificationService,
		@IGitService private readonly gitService: IGitService,
		@ISessionsManagementService private readonly sessionsManagementService: ISessionsManagementService,
		@ISessionsService private readonly sessionsService: ISessionsService,
		@IWorkbenchGitHubService private readonly githubService: IWorkbenchGitHubService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
	) {
		super();
		this.poll = this._register(new RunOnceScheduler(() => void this.syncPullRequests().finally(() => {
			if (!this.disposed) {
				this.poll.schedule();
			}
		}), 15000));
		if (!environmentService.isSessionsWindow) {
			return;
		}
		this.ui.bind({
			onPlanWritten: () => this.afterPlanWritten(),
			openFolder: () => this.openFolder(),
			showBoard: () => this.evaluate(),
			startNewProject: () => this.startNewProject(),
			completeNewProject: folder => this.completeNewProject(folder),
			delegate: (moduleTitle, taskId) => this.delegate(moduleTitle, taskId),
			delegateModule: moduleId => this.delegateModule(moduleId),
			approveTaskDone: taskId => this.approveTask(taskId),
			approveModuleDone: moduleId => this.approveModule(moduleId),
			stop: taskId => this.stop(taskId),
			reviewFollowUp: (moduleTitle, taskId) => this.reviewFollowUp(moduleTitle, taskId),
			restartGrill: () => this.restartGrill(),
		});
		this._register(this.customViewService.registerCustomView({
			id: PROJECT_GRILL_VIEW_ID,
			ctor: new SyncDescriptor(ProjectGrillView),
		}));
		this._register(this.customViewService.registerCustomView({
			id: TASK_BOARD_VIEW_ID,
			ctor: new SyncDescriptor(TaskBoardView),
		}));
		this._register(this.customViewService.registerCustomView({
			id: NEW_PROJECT_VIEW_ID,
			ctor: new SyncDescriptor(NewProjectView),
		}));
		void this.evaluate();
		this._register(this.workspaceTrustManagementService.onDidChangeTrust(() => void this.evaluate()));
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(() => void this.evaluate()));
		this._register(this.sessionsManagementService.onDidChangeSessions(() => void this.syncPullRequests()));
		this.poll.schedule();
	}

	override dispose(): void {
		this.disposed = true;
		super.dispose();
	}

	async evaluate(): Promise<void> {
		const folders = await this.boardFolders();
		const presence = [];
		for (const folder of folders) {
			presence.push({ hasPlan: await this.projectPlanService.hasPlan(folder) });
		}
		const trusted = folders[0]
			? (await this.workspaceTrustManagementService.getUriTrustInfo(folders[0])).trusted
			: this.workspaceTrustManagementService.isWorkspaceTrusted();
		const decision = decideAgentsWindowOpen(trusted, presence);
		switch (decision.kind) {
			case 'leaveLayout':
				return;
			case 'needFolder':
				this.ui.setBoardFolder(undefined);
				this.customViewService.showCustomView(TASK_BOARD_VIEW_ID);
				return;
			case 'explainRestricted':
				this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
				await this.workspaceTrustRequestService.requestWorkspaceTrust({ message: RESTRICTED_AGENTS_MESSAGE });
				return;
			case 'openAgentsAndGrill':
				this.ui.setGrillFolder(folders[decision.folderIndex]);
				this.ui.setBoardFolder(folders[decision.folderIndex]);
				this.customViewService.showCustomView(PROJECT_GRILL_VIEW_ID);
				return;
			case 'resumeBoard': {
				const planned = presence.findIndex(folder => folder.hasPlan);
				this.ui.setBoardFolder(folders[planned >= 0 ? planned : 0]);
				this.customViewService.showCustomView(TASK_BOARD_VIEW_ID);
				return;
			}
			default: {
				const exhaustive: never = decision;
				return exhaustive;
			}
		}
	}

	private async boardFolders(): Promise<URI[]> {
		const workspaceFolders = this.workspaceContextService.getWorkspace().folders.map(folder => folder.uri);
		if (workspaceFolders.length > 0) {
			return workspaceFolders;
		}
		const boardFolder = this.ui.boardFolder.get();
		return boardFolder ? [boardFolder] : [];
	}

	private async openFolder(): Promise<void> {
		const picked = await this.fileDialogService.showOpenDialog({
			canSelectFiles: false,
			canSelectFolders: true,
			canSelectMany: false,
			title: localize('nexus.agents.openFolder', "Open App Folder"),
		});
		const folder = picked?.[0];
		if (!folder) {
			return;
		}
		this.ui.setBoardFolder(folder);
		this.ui.setGrillFolder(folder);
		const trusted = (await this.workspaceTrustManagementService.getUriTrustInfo(folder)).trusted;
		if (!trusted) {
			this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
			await this.workspaceTrustRequestService.requestResourcesTrust({ uri: folder, message: RESTRICTED_AGENTS_MESSAGE });
			return;
		}
		await this.evaluate();
	}

	private async afterPlanWritten(): Promise<void> {
		const presence = await this.projectPlanService.folderPlanPresence();
		const folders = this.workspaceContextService.getWorkspace().folders;
		const current = Math.max(0, folders.findIndex(folder => folder.uri.toString() === this.ui.grillFolder?.toString()));
		const next = nextIncompleteFolderIndex(presence, current);
		if (next !== undefined) {
			this.ui.setBoardFolder(folders[next].uri);
			this.customViewService.showCustomView(TASK_BOARD_VIEW_ID);
			return;
		}
		this.ui.setBoardFolder(this.ui.grillFolder ?? folders[0]?.uri);
		this.customViewService.showCustomView(TASK_BOARD_VIEW_ID);
	}

	async restartGrill(): Promise<void> {
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
			return;
		}
		const folder = this.ui.boardFolder.get() ?? (await this.boardFolders())[0];
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (plan && !allTasksReadyOrDone(plan)) {
			this.notificationService.warn(localize('nexus.agents.restartBlocked', "Restart Project grill only when every Task is Ready or Done."));
			return;
		}
		this.ui.setGrillFolder(folder);
		this.ui.setBoardFolder(folder);
		try {
			await startProjectGrill(this.sessionsManagementService, this.sessionsService, folder, basename(folder), '');
			this.customViewService.hideCustomView();
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private startNewProject(): Promise<URI | undefined> {
		return new Promise(resolve => {
			this.pendingNewProject = resolve;
			this.customViewService.showCustomView(NEW_PROJECT_VIEW_ID);
		});
	}

	private async completeNewProject(folder: URI | undefined): Promise<void> {
		if (folder) {
			this.ui.setBoardFolder(folder);
			this.ui.setGrillFolder(folder);
		}
		this.customViewService.hideCustomView();
		this.pendingNewProject?.(folder);
		this.pendingNewProject = undefined;
	}

	private async delegate(moduleTitle: string, taskId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (!plan) {
			return;
		}
		const found = findTask(plan, taskId);
		if (!found || found.task.state !== 'Ready') {
			return;
		}
		if (moduleStatus(plan, found.module) === 'Locked') {
			this.notificationService.warn(localize('nexus.agents.moduleLocked', "This Module is Locked until its dependencies are Done."));
			return;
		}
		const current = activeModule(plan);
		if (current && current.id !== found.module.id) {
			this.notificationService.warn(localize('nexus.agents.oneModule', "Only one Module can run at a time. Finish {0} first.", current.title));
			return;
		}
		try {
			const branch = found.task.branch ?? taskBranchName(moduleTitle, found.task.title);
			const { worktree } = await ensureTaskWorktree(this.gitService, folder, branch);
			const session = await startTaskDelegate(this.sessionsManagementService, this.sessionsService, worktree, moduleTitle, found.task, plan, branch);
			await this.projectPlanService.writePlan(folder, setTaskState(plan, taskId, nextTaskState(found.task.state, { kind: 'delegate' }), session.toString(), branch));
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async delegateModule(moduleId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		const module = plan ? findModule(plan, moduleId) : undefined;
		if (!plan || !module) {
			return;
		}
		if (moduleStatus(plan, module) !== 'Ready') {
			this.notificationService.warn(localize('nexus.agents.moduleNotReady', "Delegate a Module only when it is Ready."));
			return;
		}
		const current = activeModule(plan);
		if (current && current.id !== module.id) {
			this.notificationService.warn(localize('nexus.agents.oneModule', "Only one Module can run at a time. Finish {0} first.", current.title));
			return;
		}
		const firstReady = module.tasks.find(task => task.state === 'Ready');
		if (!firstReady) {
			this.notificationService.warn(localize('nexus.agents.noReadyTask', "This Module has no Ready Task to start."));
			return;
		}
		try {
			const branch = firstReady.branch ?? taskBranchName(module.title, firstReady.title);
			const { worktree } = await ensureTaskWorktree(this.gitService, folder, branch);
			const session = await startModuleDelegate(this.sessionsManagementService, this.sessionsService, worktree, module.title, plan, branch);
			await this.projectPlanService.writePlan(folder, setTaskState(plan, firstReady.id, nextTaskState(firstReady.state, { kind: 'delegate' }), session.toString(), branch));
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async approveTask(taskId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (!plan) {
			return;
		}
		try {
			await this.projectPlanService.writePlan(folder, approveTaskDone(plan, taskId));
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async approveModule(moduleId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (!plan) {
			return;
		}
		try {
			await this.projectPlanService.writePlan(folder, approveModuleDone(plan, moduleId));
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async stop(taskId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		const found = plan ? findTask(plan, taskId) : undefined;
		if (!plan || !found || found.task.state !== 'In progress') {
			return;
		}
		await stopTaskDelegate(this.sessionsManagementService, found.task);
		await this.projectPlanService.writePlan(folder, setTaskState(plan, taskId, nextTaskState(found.task.state, { kind: 'stopped' })));
	}

	private async reviewFollowUp(moduleTitle: string, taskId: string): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		const found = plan ? findTask(plan, taskId) : undefined;
		if (!found) {
			return;
		}
		try {
			await resumeTaskReview(this.sessionsManagementService, this.sessionsService, found.task, moduleTitle);
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async syncPullRequests(): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder || !this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (!plan) {
			return;
		}
		let next = plan;
		let changed = false;
		for (const module of plan.modules) {
			for (const task of module.tasks) {
				if (task.state !== 'In progress' && task.state !== 'Review') {
					continue;
				}
				let pull;
				try {
					pull = await lookupTaskPullRequest(this.githubService, this.gitService, folder, module.title, task.title, task.branch);
				} catch {
					pull = undefined;
				}
				const session = task.sessionResource ? this.sessionsManagementService.getSession(URI.parse(task.sessionResource)) : undefined;
				const stopped = !!session && isSessionStopped(session.status.get()) && task.state === 'In progress' && !pull;
				const state = syncTaskStateFromPullRequest(task.state, pull, stopped);
				const proposedDone = proposedDoneFromPullRequest(pull) || task.proposedDone;
				if (state !== task.state || !!proposedDone !== !!task.proposedDone) {
					next = setTaskState(next, task.id, state, undefined, undefined, proposedDone);
					changed = true;
				}
			}
		}
		if (changed) {
			try {
				await this.projectPlanService.writePlan(folder, next);
			} catch (error) {
				if (!(error instanceof RestrictedPlanWriteError)) {
					throw error;
				}
			}
		}
	}
}

registerAction2(class RestartProjectGrillAction extends Action2 {
	constructor() {
		super({
			id: 'nexus.agents.restartProjectGrill',
			title: localize2('nexus.agents.restartProjectGrill', "Project grill: Restart"),
			f1: true,
		});
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(INexusAgentsUi).restartGrill();
	}
});

registerAction2(class NewProjectAction extends Action2 {
	constructor() {
		super({
			id: 'nexus.agents.newProject',
			title: localize2('nexus.agents.newProject', "New Project"),
			f1: true,
		});
	}
	async run(accessor: ServicesAccessor): Promise<URI | undefined> {
		return accessor.get(INexusAgentsUi).startNewProject();
	}
});

registerAction2(class ShowTaskBoardAction extends Action2 {
	constructor() {
		super({
			id: 'nexus.agents.showTaskBoard',
			title: localize2('nexus.agents.showTaskBoard', "Workspace board: Show"),
			f1: true,
		});
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(INexusAgentsUi).showBoard();
	}
});

registerWorkbenchContribution2(AgentsWindowProjectContribution.ID, AgentsWindowProjectContribution, WorkbenchPhase.AfterRestored);
