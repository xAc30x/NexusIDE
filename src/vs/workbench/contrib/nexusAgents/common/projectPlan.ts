/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { joinPath } from '../../../../base/common/resources.js';

/** Workspace-relative path of the Project plan. A folder without this file is incomplete. */
export const PROJECT_PLAN_PATH = 'docs/PROJECT_PLAN.md';

export const TASK_STATES = ['Ready', 'In progress', 'Review', 'Done'] as const;
export type TaskState = typeof TASK_STATES[number];

export interface IProjectTask {
	readonly id: string;
	readonly title: string;
	readonly state: TaskState;
	/** Agent thread started by Delegate, kept so Review follow-up can resume it. */
	readonly sessionResource?: string;
	/** Task branch created at Delegate. Kept if the Task is renamed. */
	readonly branch?: string;
}

export interface IProjectModule {
	readonly id: string;
	readonly title: string;
	readonly tasks: readonly IProjectTask[];
}

export interface IProjectPlan {
	readonly purpose: string;
	readonly design: string;
	readonly skipped: boolean;
	readonly modules: readonly IProjectModule[];
}

export function projectPlanUri(folder: URI): URI {
	return joinPath(folder, 'docs', 'PROJECT_PLAN.md');
}

export function isTaskState(value: string): value is TaskState {
	return (TASK_STATES as readonly string[]).includes(value);
}

export function slugify(value: string): string {
	const slug = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug || 'item';
}

export function taskBranchName(moduleTitle: string, taskTitle: string): string {
	return `task/${slugify(moduleTitle)}/${slugify(taskTitle)}`;
}

export function createTaskId(moduleTitle: string, taskTitle: string, existing: ReadonlySet<string>): string {
	const base = `${slugify(moduleTitle)}/${slugify(taskTitle)}`;
	if (!existing.has(base)) {
		return base;
	}
	let n = 2;
	while (existing.has(`${base}-${n}`)) {
		n++;
	}
	return `${base}-${n}`;
}

export function collectTaskIds(plan: IProjectPlan): Set<string> {
	const ids = new Set<string>();
	for (const module of plan.modules) {
		for (const task of module.tasks) {
			ids.add(task.id);
		}
	}
	return ids;
}

export function allTasksReadyOrDone(plan: IProjectPlan): boolean {
	return plan.modules.every(module => module.tasks.every(task => task.state === 'Ready' || task.state === 'Done'));
}

export function findTask(plan: IProjectPlan, taskId: string): { module: IProjectModule; task: IProjectTask } | undefined {
	for (const module of plan.modules) {
		const task = module.tasks.find(candidate => candidate.id === taskId);
		if (task) {
			return { module, task };
		}
	}
	return undefined;
}

export function skippedProjectPlan(): IProjectPlan {
	return {
		purpose: '',
		design: '',
		skipped: true,
		modules: [],
	};
}

const TASK_LINE = /^- \[(Ready|In progress|Review|Done)\] (.+?)(?: \{#([^}]+)\})?(?: \{session:([^}]+)\})?(?: \{branch:([^}]+)\})?$/;
const MODULE_HEADING = /^### (.+)$/;

/**
 * Reads a Project plan written by {@link serializeProjectPlan}. Unknown lines in
 * Purpose and Design are kept as body text. A Skip stub is a plan with no Modules.
 */
export function parseProjectPlan(markdown: string): IProjectPlan {
	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	let purpose = '';
	let design = '';
	let skipped = false;
	const modules: IProjectModule[] = [];
	let section: 'none' | 'purpose' | 'design' | 'modules' = 'none';
	let current: { id: string; title: string; tasks: IProjectTask[] } | undefined;
	const purposeLines: string[] = [];
	const designLines: string[] = [];

	const flushModule = () => {
		if (current) {
			modules.push({ id: current.id, title: current.title, tasks: current.tasks });
			current = undefined;
		}
	};

	for (const raw of lines) {
		const line = raw.trimEnd();
		if (line === '# Project plan') {
			continue;
		}
		if (line.startsWith('Skipped Project grill')) {
			skipped = true;
			continue;
		}
		if (line === '## Purpose') {
			flushModule();
			section = 'purpose';
			continue;
		}
		if (line === '## Design') {
			flushModule();
			section = 'design';
			continue;
		}
		if (line === '## Modules') {
			flushModule();
			section = 'modules';
			continue;
		}
		if (section === 'purpose') {
			purposeLines.push(raw);
			continue;
		}
		if (section === 'design') {
			designLines.push(raw);
			continue;
		}
		if (section === 'modules') {
			const moduleMatch = MODULE_HEADING.exec(line);
			if (moduleMatch) {
				flushModule();
				const title = moduleMatch[1].replace(/ \{#([^}]+)\}$/, '');
				const idMatch = / \{#([^}]+)\}$/.exec(moduleMatch[1]);
				current = { id: idMatch?.[1] ?? slugify(title), title, tasks: [] };
				continue;
			}
			const taskMatch = TASK_LINE.exec(line);
			if (taskMatch && current) {
				const title = taskMatch[2].trim();
				current.tasks.push({
					id: taskMatch[3] ?? createTaskId(current.title, title, collectTaskIds({ purpose: '', design: '', skipped: false, modules: [...modules, current] })),
					title,
					state: taskMatch[1] as TaskState,
					sessionResource: taskMatch[4],
					branch: taskMatch[5],
				});
			}
		}
	}
	flushModule();
	purpose = purposeLines.join('\n').trim();
	design = designLines.join('\n').trim();
	if (skipped && modules.length === 0 && !purpose && !design) {
		return skippedProjectPlan();
	}
	return { purpose, design, skipped, modules };
}

export function serializeProjectPlan(plan: IProjectPlan): string {
	if (plan.skipped && plan.modules.length === 0 && !plan.purpose && !plan.design) {
		return [
			'# Project plan',
			'',
			'Skipped Project grill. This folder has no Modules yet. Run **Project grill: Restart** to start the interview.',
			'',
		].join('\n');
	}
	const lines: string[] = ['# Project plan', ''];
	if (plan.skipped) {
		lines.push('Skipped Project grill. Run **Project grill: Restart** to start the interview.', '');
	}
	lines.push('## Purpose', '', plan.purpose.trim(), '', '## Design', '', plan.design.trim(), '', '## Modules', '');
	for (const module of plan.modules) {
		lines.push(`### ${module.title} {#${module.id}}`, '');
		for (const task of module.tasks) {
			const session = task.sessionResource ? ` {session:${task.sessionResource}}` : '';
			const branch = task.branch ? ` {branch:${task.branch}}` : '';
			lines.push(`- [${task.state}] ${task.title} {#${task.id}}${session}${branch}`);
		}
		lines.push('');
	}
	return lines.join('\n');
}
