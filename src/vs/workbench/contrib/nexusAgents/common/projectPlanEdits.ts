/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { collectTaskIds, createTaskId, findTask, IProjectModule, IProjectPlan, IProjectTask, slugify } from './projectPlan.js';

export class ProjectPlanEditError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ProjectPlanEditError';
	}
}

function replaceModule(plan: IProjectPlan, moduleId: string, next: IProjectModule): IProjectPlan {
	return { ...plan, skipped: false, modules: plan.modules.map(module => module.id === moduleId ? next : module) };
}

function replaceTask(plan: IProjectPlan, taskId: string, next: IProjectTask): IProjectPlan {
	const found = findTask(plan, taskId);
	if (!found) {
		throw new ProjectPlanEditError(`Unknown Task: ${taskId}`);
	}
	return replaceModule(plan, found.module.id, {
		...found.module,
		tasks: found.module.tasks.map(task => task.id === taskId ? next : task),
	});
}

export function addModule(plan: IProjectPlan, title: string): IProjectPlan {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new ProjectPlanEditError('A Module needs a name.');
	}
	const ids = new Set(plan.modules.map(module => module.id));
	let id = slugify(trimmed);
	let n = 2;
	while (ids.has(id)) {
		id = `${slugify(trimmed)}-${n++}`;
	}
	return { ...plan, skipped: false, modules: [...plan.modules, { id, title: trimmed, tasks: [] }] };
}

export function renameModule(plan: IProjectPlan, moduleId: string, title: string): IProjectPlan {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new ProjectPlanEditError('A Module needs a name.');
	}
	const module = plan.modules.find(candidate => candidate.id === moduleId);
	if (!module) {
		throw new ProjectPlanEditError(`Unknown Module: ${moduleId}`);
	}
	return replaceModule(plan, moduleId, { ...module, title: trimmed });
}

export function reorderModules(plan: IProjectPlan, moduleId: string, toIndex: number): IProjectPlan {
	const from = plan.modules.findIndex(module => module.id === moduleId);
	if (from < 0) {
		throw new ProjectPlanEditError(`Unknown Module: ${moduleId}`);
	}
	const modules = [...plan.modules];
	const [moved] = modules.splice(from, 1);
	const index = Math.max(0, Math.min(toIndex, modules.length));
	modules.splice(index, 0, moved);
	return { ...plan, modules };
}

export function addTask(plan: IProjectPlan, moduleId: string, title: string): IProjectPlan {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new ProjectPlanEditError('A Task needs a name.');
	}
	const module = plan.modules.find(candidate => candidate.id === moduleId);
	if (!module) {
		throw new ProjectPlanEditError(`Unknown Module: ${moduleId}`);
	}
	const task: IProjectTask = {
		id: createTaskId(module.title, trimmed, collectTaskIds(plan)),
		title: trimmed,
		state: 'Ready',
	};
	return replaceModule(plan, moduleId, { ...module, tasks: [...module.tasks, task] });
}

export function renameTask(plan: IProjectPlan, taskId: string, title: string): IProjectPlan {
	const trimmed = title.trim();
	if (!trimmed) {
		throw new ProjectPlanEditError('A Task needs a name.');
	}
	const found = findTask(plan, taskId);
	if (!found) {
		throw new ProjectPlanEditError(`Unknown Task: ${taskId}`);
	}
	return replaceTask(plan, taskId, { ...found.task, title: trimmed });
}

export function reorderTasks(plan: IProjectPlan, moduleId: string, taskId: string, toIndex: number): IProjectPlan {
	const module = plan.modules.find(candidate => candidate.id === moduleId);
	if (!module) {
		throw new ProjectPlanEditError(`Unknown Module: ${moduleId}`);
	}
	const from = module.tasks.findIndex(task => task.id === taskId);
	if (from < 0) {
		throw new ProjectPlanEditError(`Unknown Task: ${taskId}`);
	}
	const tasks = [...module.tasks];
	const [moved] = tasks.splice(from, 1);
	const index = Math.max(0, Math.min(toIndex, tasks.length));
	tasks.splice(index, 0, moved);
	return replaceModule(plan, moduleId, { ...module, tasks });
}

/** Remove is allowed only while the Task is Ready. */
export function removeTask(plan: IProjectPlan, taskId: string): IProjectPlan {
	const found = findTask(plan, taskId);
	if (!found) {
		throw new ProjectPlanEditError(`Unknown Task: ${taskId}`);
	}
	if (found.task.state !== 'Ready') {
		throw new ProjectPlanEditError('Only a Ready Task can be removed.');
	}
	return replaceModule(plan, found.module.id, {
		...found.module,
		tasks: found.module.tasks.filter(task => task.id !== taskId),
	});
}

export function setTaskState(plan: IProjectPlan, taskId: string, state: IProjectTask['state'], sessionResource?: string, branch?: string): IProjectPlan {
	const found = findTask(plan, taskId);
	if (!found) {
		throw new ProjectPlanEditError(`Unknown Task: ${taskId}`);
	}
	return replaceTask(plan, taskId, {
		...found.task,
		state,
		sessionResource: sessionResource ?? found.task.sessionResource,
		branch: branch ?? found.task.branch,
	});
}
