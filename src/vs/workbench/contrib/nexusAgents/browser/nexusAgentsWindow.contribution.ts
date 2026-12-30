/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/nexusAgents.css';
import './nexusAgents.contribution.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkspaceTrustManagementService, IWorkspaceTrustRequestService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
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
import { allTasksReadyOrDone, findTask, taskBranchName } from '../common/projectPlan.js';
import { setTaskState } from '../common/projectPlanEdits.js';
import { nextTaskState, syncTaskStateFromPullRequest } from '../common/taskLifecycle.js';
import { ensureTaskWorktree, isSessionStopped, lookupTaskPullRequest, resumeTaskReview, startTaskDelegate, stopTaskDelegate } from './taskDelegate.js';
import { INexusAgentsUi } from './nexusAgentsUi.js';
import { RESTRICTED_AGENTS_MESSAGE } from './nexusAgents.contribution.js';

export class AgentsWindowProjectContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusAgentsWindowProject';

	private readonly poll: RunOnceScheduler;
	private disposed = false;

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
			delegate: (moduleTitle, taskId) => this.delegate(moduleTitle, taskId),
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
		void this.evaluate();
		this._register(this.workspaceTrustManagementService.onDidChangeTrust(() => void this.evaluate()));
		this._register(this.sessionsManagementService.onDidChangeSessions(() => void this.syncPullRequests()));
		this.poll.schedule();
	}

	override dispose(): void {
		this.disposed = true;
		super.dispose();
	}

	async evaluate(): Promise<void> {
		const presence = await this.projectPlanService.folderPlanPresence();
		const decision = decideAgentsWindowOpen(this.workspaceTrustManagementService.isWorkspaceTrusted(), presence);
		const folders = this.workspaceContextService.getWorkspace().folders;
		switch (decision.kind) {
			case 'leaveLayout':
				return;
			case 'explainRestricted':
				this.notificationService.warn(RESTRICTED_AGENTS_MESSAGE);
				await this.workspaceTrustRequestService.requestWorkspaceTrust({ message: RESTRICTED_AGENTS_MESSAGE });
				return;
			case 'openAgentsAndGrill':
				this.ui.setGrillFolder(folders[decision.folderIndex]?.uri);
				this.ui.setBoardFolder(folders[decision.folderIndex]?.uri);
				this.customViewService.showCustomView(PROJECT_GRILL_VIEW_ID);
				return;
			case 'resumeBoard': {
				const planned = presence.findIndex(folder => folder.hasPlan);
				this.ui.setBoardFolder(folders[planned >= 0 ? planned : 0]?.uri);
				this.customViewService.showCustomView(TASK_BOARD_VIEW_ID);
				return;
			}
			default: {
				const exhaustive: never = decision;
				return exhaustive;
			}
		}
	}

	private async afterPlanWritten(): Promise<void> {
		const presence = await this.projectPlanService.folderPlanPresence();
		const folders = this.workspaceContextService.getWorkspace().folders;
		const current = Math.max(0, folders.findIndex(folder => folder.uri.toString() === this.ui.grillFolder?.toString()));
		const next = nextIncompleteFolderIndex(presence, current);
		if (next !== undefined) {
			this.ui.setGrillFolder(folders[next].uri);
			this.customViewService.showCustomView(PROJECT_GRILL_VIEW_ID);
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
		const folder = this.ui.boardFolder.get() ?? this.workspaceContextService.getWorkspace().folders[0]?.uri;
		if (!folder) {
			return;
		}
		const plan = await this.projectPlanService.readPlan(folder);
		if (plan && !allTasksReadyOrDone(plan)) {
			this.notificationService.warn(localize('nexus.agents.restartBlocked', "Restart Project grill only when every Task is Ready or Done."));
			return;
		}
		this.ui.setGrillFolder(folder);
		this.customViewService.showCustomView(PROJECT_GRILL_VIEW_ID);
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
		try {
			const branch = found.task.branch ?? taskBranchName(moduleTitle, found.task.title);
			const { worktree } = await ensureTaskWorktree(this.gitService, folder, branch);
			const session = await startTaskDelegate(this.sessionsManagementService, this.sessionsService, worktree, moduleTitle, found.task, plan, branch);
			await this.projectPlanService.writePlan(folder, setTaskState(plan, taskId, nextTaskState(found.task.state, { kind: 'delegate' }), session.toString(), branch));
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
				if (state !== task.state) {
					next = setTaskState(next, task.id, state);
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

registerAction2(class ShowTaskBoardAction extends Action2 {
	constructor() {
		super({
			id: 'nexus.agents.showTaskBoard',
			title: localize2('nexus.agents.showTaskBoard', "Task board: Show"),
			f1: true,
		});
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		const ui = accessor.get(INexusAgentsUi);
		if (!ui.boardFolder.get()) {
			ui.setBoardFolder(accessor.get(IWorkspaceContextService).getWorkspace().folders[0]?.uri);
		}
		accessor.get(ICustomViewService).showCustomView(TASK_BOARD_VIEW_ID);
	}
});

registerWorkbenchContribution2(AgentsWindowProjectContribution.ID, AgentsWindowProjectContribution, WorkbenchPhase.AfterRestored);
