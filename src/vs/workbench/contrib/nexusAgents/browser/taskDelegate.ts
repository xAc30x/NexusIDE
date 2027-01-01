/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { basename, dirname, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { LOCAL_AGENT_HOST_PROVIDER_ID } from '../../../../platform/agentHost/common/agentHostConnectionsService.js';
import { getGitHubRepositoryId } from '../../../../platform/github/common/githubUrls.js';
import { IGitService } from '../../git/common/gitService.js';
import { ISessionsManagementService } from '../../sessions/common/sessionsManagement.js';
import { ISessionsService } from '../../sessions/browser/sessionsService.js';
import { IWorkbenchGitHubService } from '../../../services/github/common/githubService.js';
import { IProjectPlan, IProjectTask, taskBranchName } from '../common/projectPlan.js';
import { moduleGrillPrompt, newProjectGrillPrompt, taskGrillPrompt, taskReviewFollowUpPrompt } from '../common/projectGrill.js';
import { ITaskPullRequestSnapshot } from '../common/taskLifecycle.js';
import { SessionStatus } from '../../../services/sessions/common/session.js';

export type { ITaskPullRequestSnapshot };

export function taskWorktreeUri(folder: URI, branch: string): URI {
	return joinPath(dirname(folder), `${basename(folder)}.worktrees`, branch.replace(/\//g, '-'));
}

export async function ensureTaskWorktree(gitService: IGitService, folder: URI, branch: string): Promise<{ branch: string; worktree: URI }> {
	const repository = await gitService.openRepository(folder);
	if (!repository) {
		throw new Error('This folder is not a Git repository, so a Task branch cannot be created.');
	}
	const worktree = taskWorktreeUri(folder, branch);
	const existing = await gitService.openRepository(worktree);
	if (existing?.state.get().HEAD?.name === branch) {
		return { branch, worktree: existing.rootUri };
	}
	try {
		return { branch, worktree: await repository.createWorktree(branch, worktree) };
	} catch (error) {
		const reused = await gitService.openRepository(worktree);
		if (reused) {
			return { branch, worktree: reused.rootUri };
		}
		throw error;
	}
}

export async function startProjectGrill(
	sessionsManagementService: ISessionsManagementService,
	sessionsService: ISessionsService,
	folder: URI,
	name: string,
	brief: string,
): Promise<URI> {
	const types = sessionsManagementService.getSessionTypesForFolder(folder);
	const claude = types.find(type => type.providerId === LOCAL_AGENT_HOST_PROVIDER_ID && (type.sessionType.id === 'claude' || type.sessionType.chatSessionType === 'agent-host-claude'));
	const session = await sessionsManagementService.createAndSendNewChatRequest(folder, {
		query: newProjectGrillPrompt(name, brief),
		title: `${name}: Project grill`,
	}, {
		providerId: claude?.providerId ?? LOCAL_AGENT_HOST_PROVIDER_ID,
		sessionTypeId: claude?.sessionType.id ?? 'claude',
		isolationMode: 'workspace',
	}, CancellationToken.None);
	if (!session) {
		throw new Error('The local Agent Host did not start a Project grill.');
	}
	await sessionsService.openSession(session.resource);
	return session.resource;
}

export async function startTaskDelegate(
	sessionsManagementService: ISessionsManagementService,
	sessionsService: ISessionsService,
	worktree: URI,
	moduleTitle: string,
	task: IProjectTask,
	plan: IProjectPlan,
	branch: string,
): Promise<URI> {
	const types = sessionsManagementService.getSessionTypesForFolder(worktree);
	const claude = types.find(type => type.providerId === LOCAL_AGENT_HOST_PROVIDER_ID && (type.sessionType.id === 'claude' || type.sessionType.chatSessionType === 'agent-host-claude'));
	const session = await sessionsManagementService.createAndSendNewChatRequest(worktree, {
		query: taskGrillPrompt(moduleTitle, task.title, branch, plan),
		title: `${moduleTitle}: ${task.title}`,
	}, {
		providerId: claude?.providerId ?? LOCAL_AGENT_HOST_PROVIDER_ID,
		sessionTypeId: claude?.sessionType.id ?? 'claude',
		isolationMode: 'workspace',
	}, CancellationToken.None);
	if (!session) {
		throw new Error('The local Agent Host did not start a Task grill.');
	}
	await sessionsService.openSession(session.resource);
	return session.resource;
}

export async function startModuleDelegate(
	sessionsManagementService: ISessionsManagementService,
	sessionsService: ISessionsService,
	worktree: URI,
	moduleTitle: string,
	plan: IProjectPlan,
	branch: string,
): Promise<URI> {
	const types = sessionsManagementService.getSessionTypesForFolder(worktree);
	const claude = types.find(type => type.providerId === LOCAL_AGENT_HOST_PROVIDER_ID && (type.sessionType.id === 'claude' || type.sessionType.chatSessionType === 'agent-host-claude'));
	const session = await sessionsManagementService.createAndSendNewChatRequest(worktree, {
		query: moduleGrillPrompt(moduleTitle, plan),
		title: moduleTitle,
	}, {
		providerId: claude?.providerId ?? LOCAL_AGENT_HOST_PROVIDER_ID,
		sessionTypeId: claude?.sessionType.id ?? 'claude',
		isolationMode: 'workspace',
	}, CancellationToken.None);
	if (!session) {
		throw new Error('The local Agent Host did not start a Module grill.');
	}
	await sessionsService.openSession(session.resource);
	return session.resource;
}

export async function resumeTaskReview(
	sessionsManagementService: ISessionsManagementService,
	sessionsService: ISessionsService,
	task: IProjectTask,
	moduleTitle: string,
): Promise<void> {
	if (!task.sessionResource) {
		throw new Error('This Task has no agent thread to resume.');
	}
	const resource = URI.parse(task.sessionResource);
	const session = sessionsManagementService.getSession(resource);
	if (!session) {
		throw new Error('The Task agent thread is no longer available.');
	}
	await sessionsService.openSession(session.resource);
	await sessionsManagementService.sendRequest(session, session.mainChat.get(), {
		query: taskReviewFollowUpPrompt(task.title, task.branch ?? taskBranchName(moduleTitle, task.title)),
	});
}

export async function stopTaskDelegate(sessionsManagementService: ISessionsManagementService, task: IProjectTask): Promise<void> {
	if (!task.sessionResource) {
		return;
	}
	const session = sessionsManagementService.getSession(URI.parse(task.sessionResource));
	if (session) {
		await sessionsManagementService.cancelCurrentRequest(session);
	}
}

export async function lookupTaskPullRequest(
	githubService: IWorkbenchGitHubService,
	gitService: IGitService,
	folder: URI,
	moduleTitle: string,
	taskTitle: string,
	branch = taskBranchName(moduleTitle, taskTitle),
): Promise<ITaskPullRequestSnapshot | undefined> {
	const repository = await gitService.openRepository(folder);
	const remote = repository?.state.get().remotes.find(candidate => candidate.fetchUrl)?.fetchUrl;
	const id = remote ? getGitHubRepositoryId(remote) : undefined;
	if (!id) {
		return undefined;
	}
	const [owner, repo] = id.split('/');
	const client = await githubService.acquireDefaultAccountApiClient(CancellationToken.None);
	const pulls = await client.pullRequests.list({ owner, repo }, CancellationToken.None, {
		query: { head: `${owner}:${branch}`, state: 'all', per_page: 5 },
	});
	const match = pulls.find(pr => pr.head.ref === branch) ?? pulls[0];
	if (!match) {
		return undefined;
	}
	return { state: match.state, merged: !!match.merged_at };
}

export function isSessionStopped(status: SessionStatus): boolean {
	return status === SessionStatus.Completed || status === SessionStatus.Error;
}

