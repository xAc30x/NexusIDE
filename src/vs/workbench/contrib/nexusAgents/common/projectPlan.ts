/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { joinPath } from '../../../../base/common/resources.js';

/** Workspace-relative path of the Workspace board. A folder without a board is incomplete. */
export const PROJECT_PLAN_PATH = '.nexuside/workspace-board.md';

/** Older boards lived here. Reads still accept this path; writes go to {@link PROJECT_PLAN_PATH}. */
export const LEGACY_PROJECT_PLAN_PATH = 'docs/PROJECT_PLAN.md';

export const TASK_STATES = ['Ready', 'In progress', 'Review', 'Done'] as const;
export type TaskState = typeof TASK_STATES[number];

export const MODULE_STATES = ['Locked', 'Ready', 'In Progress', 'Done'] as const;
export type ModuleState = typeof MODULE_STATES[number];

export interface IProjectTask {
	readonly id: string;
	readonly title: string;
	readonly state: TaskState;
	/** Agent thread started by Delegate, kept so Review follow-up can resume it. */
	readonly sessionResource?: string;
	/** Task branch created at Delegate. Kept if the Task is renamed. */
	readonly branch?: string;
	/** Pull request merged; Task stays in Review until the user approves Done. */
	readonly proposedDone?: boolean;
}

export interface IProjectModule {
	readonly id: string;
	readonly title: string;
	readonly goal: string;
	readonly dependsOn: readonly string[];
	readonly approvedDone: boolean;
	readonly tasks: readonly IProjectTask[];
}

export interface IProjectMilestone {
	readonly id: string;
	readonly title: string;
	readonly modules: readonly IProjectModule[];
}

export interface IProjectPlan {
	readonly purpose: string;
	readonly design: string;
	readonly skipped: boolean;
	readonly milestones: readonly IProjectMilestone[];
	/** Flattened Modules, in board order. */
	readonly modules: readonly IProjectModule[];
}

export function projectPlanUri(folder: URI): URI {
	return joinPath(folder, '.nexuside', 'workspace-board.md');
}

export function legacyProjectPlanUri(folder: URI): URI {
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

export function flattenModules(milestones: readonly IProjectMilestone[]): IProjectModule[] {
	return milestones.flatMap(milestone => [...milestone.modules]);
}

export function withMilestones(plan: Omit<IProjectPlan, 'modules'> & { modules?: readonly IProjectModule[] }): IProjectPlan {
	return { ...plan, modules: flattenModules(plan.milestones) };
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

export function findModule(plan: IProjectPlan, moduleId: string): IProjectModule | undefined {
	return plan.modules.find(module => module.id === moduleId);
}

export function moduleIsDone(module: IProjectModule): boolean {
	return module.approvedDone && module.tasks.every(task => task.state === 'Done');
}

export function moduleStatus(plan: IProjectPlan, module: IProjectModule): ModuleState {
	if (moduleIsDone(module)) {
		return 'Done';
	}
	const blocked = module.dependsOn.some(id => {
		const dependency = findModule(plan, id);
		return !dependency || !moduleIsDone(dependency);
	});
	if (blocked) {
		return 'Locked';
	}
	if (module.tasks.some(task => task.state === 'In progress' || task.state === 'Review')) {
		return 'In Progress';
	}
	return 'Ready';
}

export function activeModule(plan: IProjectPlan): IProjectModule | undefined {
	return plan.modules.find(module => moduleStatus(plan, module) === 'In Progress');
}

export function nextReadyModule(plan: IProjectPlan): IProjectModule | undefined {
	return plan.modules.find(module => moduleStatus(plan, module) === 'Ready');
}

export const BOARD_COLUMNS = ['stillNeeded', 'inProgress', 'done'] as const;
export type BoardColumn = typeof BOARD_COLUMNS[number];

/** Still needed is Ready. In progress covers running work and Review. Done is user-approved. */
export function taskBoardColumn(state: TaskState): BoardColumn {
	switch (state) {
		case 'Ready':
			return 'stillNeeded';
		case 'In progress':
		case 'Review':
			return 'inProgress';
		case 'Done':
			return 'done';
		default: {
			const exhaustive: never = state;
			return exhaustive;
		}
	}
}

export function skippedProjectPlan(): IProjectPlan {
	return withMilestones({
		purpose: '',
		design: '',
		skipped: true,
		milestones: [],
	});
}

export function defaultDependsOn(modules: readonly IProjectModule[], index: number): string[] {
	return index > 0 ? [modules[index - 1].id] : [];
}

const TASK_LINE = /^- \[(Ready|In progress|Review|Done)\] (.+?)(?: \{#([^}]+)\})?(?: \{session:([^}]+)\})?(?: \{branch:([^}]+)\})?(?: \{proposedDone\})?$/;
const MODULE_HEADING = /^#### (.+)$/;
const LEGACY_MODULE_HEADING = /^### (.+)$/;
const MILESTONE_HEADING = /^### (.+)$/;

function parseModuleMeta(raw: string): { title: string; id?: string; dependsOn: string[]; approvedDone: boolean; goal: string } {
	const approvedDone = / \{approvedDone\}/.test(raw);
	const dependsMatch = / \{depends:([^}]*)\}/.exec(raw);
	const idMatch = / \{#([^}]+)\}/.exec(raw);
	const goalMatch = / \{goal:([^}]*)\}/.exec(raw);
	const title = raw
		.replace(/ \{#([^}]+)\}/, '')
		.replace(/ \{depends:([^}]*)\}/, '')
		.replace(/ \{approvedDone\}/, '')
		.replace(/ \{goal:([^}]*)\}/, '')
		.trim();
	return {
		title,
		id: idMatch?.[1],
		dependsOn: dependsMatch?.[1] ? dependsMatch[1].split(',').map(part => part.trim()).filter(Boolean) : [],
		approvedDone,
		goal: goalMatch?.[1] ?? '',
	};
}

/**
 * Reads a Workspace board written by {@link serializeProjectPlan}. Also reads the
 * older `# Project plan` format that stored Modules without Milestones.
 */
export function parseProjectPlan(markdown: string): IProjectPlan {
	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	let skipped = false;
	const milestones: { id: string; title: string; modules: IProjectModule[] }[] = [];
	let section: 'none' | 'purpose' | 'design' | 'milestones' | 'legacyModules' = 'none';
	let currentMilestone: { id: string; title: string; modules: IProjectModule[] } | undefined;
	let current: { id: string; title: string; goal: string; dependsOn: string[]; approvedDone: boolean; tasks: IProjectTask[] } | undefined;
	const purposeLines: string[] = [];
	const designLines: string[] = [];
	const legacyModules: IProjectModule[] = [];

	const flushModule = () => {
		if (!current) {
			return;
		}
		const module: IProjectModule = {
			id: current.id,
			title: current.title,
			goal: current.goal,
			dependsOn: current.dependsOn,
			approvedDone: current.approvedDone,
			tasks: current.tasks,
		};
		if (section === 'legacyModules') {
			legacyModules.push(module);
		} else if (currentMilestone) {
			currentMilestone.modules.push(module);
		}
		current = undefined;
	};

	const flushMilestone = () => {
		flushModule();
		if (currentMilestone) {
			milestones.push(currentMilestone);
			currentMilestone = undefined;
		}
	};

	const ensureLegacyMilestone = () => {
		if (!currentMilestone) {
			currentMilestone = { id: 'v1', title: 'v1', modules: [] };
		}
	};

	for (const raw of lines) {
		const line = raw.trimEnd();
		if (line === '# Project plan' || line === '# Workspace board') {
			continue;
		}
		if (line.startsWith('Skipped Project grill')) {
			skipped = true;
			continue;
		}
		if (line === '## Purpose') {
			flushMilestone();
			section = 'purpose';
			continue;
		}
		if (line === '## Design') {
			flushMilestone();
			section = 'design';
			continue;
		}
		if (line === '## Milestones') {
			flushMilestone();
			section = 'milestones';
			continue;
		}
		if (line === '## Modules') {
			flushMilestone();
			section = 'legacyModules';
			ensureLegacyMilestone();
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
		if (section === 'milestones') {
			const milestoneMatch = MILESTONE_HEADING.exec(line);
			if (milestoneMatch && !line.startsWith('####')) {
				flushMilestone();
				const meta = parseModuleMeta(milestoneMatch[1]);
				currentMilestone = { id: meta.id ?? slugify(meta.title), title: meta.title, modules: [] };
				continue;
			}
		}
		if (section === 'milestones' || section === 'legacyModules') {
			const moduleMatch = (section === 'legacyModules' ? LEGACY_MODULE_HEADING : MODULE_HEADING).exec(line);
			if (moduleMatch) {
				flushModule();
				ensureLegacyMilestone();
				const meta = parseModuleMeta(moduleMatch[1]);
				current = {
					id: meta.id ?? slugify(meta.title),
					title: meta.title,
					goal: meta.goal,
					dependsOn: meta.dependsOn,
					approvedDone: meta.approvedDone,
					tasks: [],
				};
				continue;
			}
			const taskMatch = TASK_LINE.exec(line);
			if (taskMatch && current) {
				const title = taskMatch[2].trim();
				const draftModules = section === 'legacyModules' ? legacyModules : (currentMilestone?.modules ?? []);
				current.tasks.push({
					id: taskMatch[3] ?? createTaskId(current.title, title, collectTaskIds(withMilestones({
						purpose: '',
						design: '',
						skipped: false,
						milestones: [{ id: 'tmp', title: 'tmp', modules: [...draftModules, { ...current, tasks: current.tasks }] }],
					}))),
					title,
					state: taskMatch[1] as TaskState,
					sessionResource: taskMatch[4],
					branch: taskMatch[5],
					proposedDone: / \{proposedDone\}$/.test(line) || undefined,
				});
			}
		}
	}
	flushMilestone();
	if (legacyModules.length > 0) {
		milestones.push({
			id: 'v1',
			title: 'v1',
			modules: legacyModules.map((module, index) => ({
				...module,
				dependsOn: module.dependsOn.length > 0 ? module.dependsOn : defaultDependsOn(legacyModules, index),
			})),
		});
	}
	const purpose = purposeLines.join('\n').trim();
	const design = designLines.join('\n').trim();
	if (skipped && milestones.every(milestone => milestone.modules.length === 0) && !purpose && !design) {
		return skippedProjectPlan();
	}
	return withMilestones({ purpose, design, skipped, milestones });
}

export function serializeProjectPlan(plan: IProjectPlan): string {
	if (plan.skipped && plan.modules.length === 0 && !plan.purpose && !plan.design) {
		return [
			'# Workspace board',
			'',
			'Skipped Project grill. This folder has no Modules yet. Run **Project grill: Restart** to start the interview.',
			'',
		].join('\n');
	}
	const lines: string[] = ['# Workspace board', ''];
	if (plan.skipped) {
		lines.push('Skipped Project grill. Run **Project grill: Restart** to start the interview.', '');
	}
	lines.push('## Purpose', '', plan.purpose.trim(), '', '## Design', '', plan.design.trim(), '', '## Milestones', '');
	for (const milestone of plan.milestones) {
		lines.push(`### ${milestone.title} {#${milestone.id}}`, '');
		for (const module of milestone.modules) {
			const depends = module.dependsOn.length > 0 ? ` {depends:${module.dependsOn.join(',')}}` : '';
			const goal = module.goal ? ` {goal:${module.goal}}` : '';
			const approved = module.approvedDone ? ' {approvedDone}' : '';
			lines.push(`#### ${module.title} {#${module.id}}${depends}${goal}${approved}`, '');
			for (const task of module.tasks) {
				const session = task.sessionResource ? ` {session:${task.sessionResource}}` : '';
				const branch = task.branch ? ` {branch:${task.branch}}` : '';
				const proposed = task.proposedDone ? ' {proposedDone}' : '';
				lines.push(`- [${task.state}] ${task.title} {#${task.id}}${session}${branch}${proposed}`);
			}
			lines.push('');
		}
	}
	return lines.join('\n');
}
