/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TaskState } from './projectPlan.js';

export type TaskLifecycleEvent =
	| { readonly kind: 'delegate' }
	| { readonly kind: 'pullRequestOpened' }
	| { readonly kind: 'pullRequestMerged' }
	| { readonly kind: 'approveDone' }
	| { readonly kind: 'stopped' }
	| { readonly kind: 'pullRequestClosedUnmerged' };

/**
 * Ready → In progress → Review (open PR) → Review with proposed Done (merged) → Done (user approves).
 * Stop or unmerged close returns the Task to Ready. The Task branch stays.
 */
export function nextTaskState(current: TaskState, event: TaskLifecycleEvent): TaskState {
	switch (event.kind) {
		case 'delegate':
			return current === 'Ready' ? 'In progress' : current;
		case 'pullRequestOpened':
			return current === 'In progress' || current === 'Review' ? 'Review' : current;
		case 'pullRequestMerged':
			return current === 'Review' || current === 'In progress' ? 'Review' : current;
		case 'approveDone':
			return current === 'Review' ? 'Done' : current;
		case 'stopped':
		case 'pullRequestClosedUnmerged':
			return current === 'Done' ? 'Done' : 'Ready';
		default: {
			const exhaustive: never = event;
			return exhaustive;
		}
	}
}

export function canDelegate(state: TaskState): boolean {
	return state === 'Ready';
}

export function canApproveTaskDone(state: TaskState, proposedDone?: boolean): boolean {
	return state === 'Review' && !!proposedDone;
}

export function canRestartProjectGrill(states: readonly TaskState[]): boolean {
	return states.every(state => state === 'Ready' || state === 'Done');
}

export interface ITaskPullRequestSnapshot {
	readonly state: 'open' | 'closed';
	readonly merged: boolean;
}

export function syncTaskStateFromPullRequest(current: TaskState, pull: ITaskPullRequestSnapshot | undefined, sessionStopped: boolean): TaskState {
	if (pull?.merged) {
		return nextTaskState(current, { kind: 'pullRequestMerged' });
	}
	if (pull?.state === 'open') {
		return nextTaskState(current, { kind: 'pullRequestOpened' });
	}
	if (pull?.state === 'closed' && !pull.merged) {
		return nextTaskState(current, { kind: 'pullRequestClosedUnmerged' });
	}
	if (sessionStopped && current === 'In progress') {
		return nextTaskState(current, { kind: 'stopped' });
	}
	return current;
}

export function proposedDoneFromPullRequest(pull: ITaskPullRequestSnapshot | undefined): boolean {
	return !!pull?.merged;
}
