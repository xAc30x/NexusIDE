/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addModule, addTask } from './projectPlanEdits.js';
import { IProjectPlan, withMilestones } from './projectPlan.js';

export interface IGrillChoice {
	readonly id: string;
	readonly label: string;
}

export interface IGrillQuestion {
	readonly id: string;
	readonly prompt: string;
	readonly choices: readonly IGrillChoice[];
	readonly allowFreeText: boolean;
}

export interface IGrillAnswer {
	readonly questionId: string;
	readonly choiceId?: string;
	readonly text: string;
}

/** Project grill interviews purpose, use, design, architecture, then Modules and Tasks. It does not start coding. */
export const PROJECT_GRILL_QUESTIONS: readonly IGrillQuestion[] = [
	{
		id: 'purpose',
		prompt: 'What is this project for?',
		choices: [
			{ id: 'tool', label: 'A tool I use myself' },
			{ id: 'product', label: 'A product other people will use' },
			{ id: 'library', label: 'A library other code will import' },
			{ id: 'learn', label: 'A project for learning' },
		],
		allowFreeText: true,
	},
	{
		id: 'use',
		prompt: 'Who uses it, and what do they do with it?',
		choices: [
			{ id: 'solo', label: 'Just me, on this computer' },
			{ id: 'team', label: 'A small team' },
			{ id: 'public', label: 'Anyone who finds it' },
		],
		allowFreeText: true,
	},
	{
		id: 'design',
		prompt: 'What should it feel like to use?',
		choices: [
			{ id: 'simple', label: 'Simple and quiet' },
			{ id: 'guided', label: 'Guided, with clear next steps' },
			{ id: 'dense', label: 'Dense, with everything visible' },
		],
		allowFreeText: true,
	},
	{
		id: 'architecture',
		prompt: 'How should the parts fit together?',
		choices: [
			{ id: 'one', label: 'One program with a few screens' },
			{ id: 'client-server', label: 'A client and a server' },
			{ id: 'unsure', label: 'Not sure yet — keep the first Modules small' },
		],
		allowFreeText: true,
	},
	{
		id: 'modules',
		prompt: 'Name the first Modules, then the Tasks in each. One Module per line, Tasks after a colon. Example: Chat: send a message, show a reply',
		choices: [
			{ id: 'starter', label: 'Start with one Module named Core and one Task named First slice' },
		],
		allowFreeText: true,
	},
];

function answerText(answer: IGrillAnswer | undefined, question: IGrillQuestion): string {
	if (!answer) {
		return '';
	}
	const choice = question.choices.find(candidate => candidate.id === answer.choiceId);
	const extra = answer.text.trim();
	if (choice && extra) {
		return `${choice.label}. ${extra}`;
	}
	return extra || choice?.label || '';
}

function parseModulesAnswer(text: string): { title: string; tasks: string[] }[] {
	const lines = text.split(/\n+/).map(line => line.trim()).filter(Boolean);
	if (lines.length === 0) {
		return [{ title: 'Core', tasks: ['First slice'] }];
	}
	return lines.map(line => {
		const colon = line.indexOf(':');
		if (colon < 0) {
			return { title: line, tasks: ['First slice'] };
		}
		const title = line.slice(0, colon).trim() || 'Core';
		const tasks = line.slice(colon + 1).split(',').map(task => task.trim()).filter(Boolean);
		return { title, tasks: tasks.length > 0 ? tasks : ['First slice'] };
	});
}

export function projectPlanFromGrillAnswers(answers: readonly IGrillAnswer[]): IProjectPlan {
	const byId = new Map(answers.map(answer => [answer.questionId, answer]));
	const purposeQ = PROJECT_GRILL_QUESTIONS[0];
	const useQ = PROJECT_GRILL_QUESTIONS[1];
	const designQ = PROJECT_GRILL_QUESTIONS[2];
	const architectureQ = PROJECT_GRILL_QUESTIONS[3];
	const modulesQ = PROJECT_GRILL_QUESTIONS[4];
	const purpose = [answerText(byId.get('purpose'), purposeQ), answerText(byId.get('use'), useQ)].filter(Boolean).join('\n\n');
	const design = [answerText(byId.get('design'), designQ), answerText(byId.get('architecture'), architectureQ)].filter(Boolean).join('\n\n');
	const modulesAnswer = byId.get('modules');
	const moduleLines = modulesAnswer?.choiceId === 'starter' && !modulesAnswer.text.trim()
		? [{ title: 'Core', tasks: ['First slice'] }]
		: parseModulesAnswer(answerText(modulesAnswer, modulesQ));
	let plan: IProjectPlan = withMilestones({ purpose, design, skipped: false, milestones: [{ id: 'v1', title: 'v1', modules: [] }] });
	for (const module of moduleLines) {
		plan = addModule(plan, module.title);
		const created = plan.modules[plan.modules.length - 1];
		for (const task of module.tasks) {
			plan = addTask(plan, created.id, task);
		}
	}
	return plan;
}

/** Folder name for a new project. Rejects empty names and characters Windows cannot store. */
export function newProjectFolderName(name: string): string {
	const trimmed = name.trim();
	if (!trimmed || /[\\/:*?"<>|]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
		throw new Error('A project needs a folder name without \\ / : * ? " < > |');
	}
	return trimmed;
}

export function newProjectGrillPrompt(name: string, brief: string): string {
	return [
		`You are starting a brand new project named "${name}" in an empty folder.`,
		'Grill the user, one question at a time, about what this project will be and the roadmap to build it.',
		'Do not ask again for something they already answered. Do not write code yet.',
		'When they confirm the roadmap, write the Milestones, Modules, and Tasks in the chat and stop. The user approves the Workspace board before it is saved.',
		'',
		'What they already said:',
		brief.trim() || '(nothing yet)',
	].join('\n');
}

export function existingAppBoardPrompt(folderPath: string): string {
	return [
		'Draft a Workspace board for the app that already exists in this folder.',
		'Do not edit files and do not write code.',
		'Show what is already done, what is in progress, and what is still needed.',
		'Use Milestones, then Modules, then Tasks.',
		'',
		'Open folder:',
		folderPath,
	].join('\n');
}

export function boardDraftPrompt(plan: IProjectPlan, folderPath?: string): string {
	return [
		'Draft a Workspace board for this app. Do not edit files and do not write code.',
		'Read the open app from the purpose, design, and starter board. Cover what is already done, what is in progress, and what is still needed.',
		'Use Milestones, then Modules, then Tasks. The first Module is Ready. Later Modules stay Locked until the previous Module is Done.',
		'',
		'Open folder:',
		folderPath || '(unknown)',
		'',
		'Project purpose:',
		plan.purpose || '(none recorded)',
		'',
		'Project design:',
		plan.design || '(none recorded)',
		'',
		'Starter board:',
		plan.modules.map(module => `${module.title}: ${module.tasks.map(task => task.title).join(', ')}`).join('\n') || '(none)',
	].join('\n');
}

export function taskGrillPrompt(moduleTitle: string, taskTitle: string, branch: string, plan: IProjectPlan): string {
	return [
		`You are starting a Task grill for the Task "${taskTitle}" in Module "${moduleTitle}".`,
		'Do not edit files and do not write code yet.',
		'Interview the user with choice cards and free text: approach, files to touch, and what done looks like.',
		'After the user confirms the approach, implement only that Task.',
		`Work only on the Task branch \`${branch}\`. Never merge to main. Never push to main.`,
		'When the work is ready for review, open a pull request and stop. The user merges after review.',
		'',
		'Project purpose:',
		plan.purpose || '(none recorded)',
		'',
		'Project design:',
		plan.design || '(none recorded)',
	].join('\n');
}

export function moduleGrillPrompt(moduleTitle: string, plan: IProjectPlan): string {
	const module = plan.modules.find(candidate => candidate.title === moduleTitle);
	const tasks = module?.tasks.map(task => `- ${task.title} [${task.state}]`).join('\n') || '- (no Tasks yet)';
	return [
		`You are starting a Module grill for the Module "${moduleTitle}".`,
		'Do not edit files and do not write code yet.',
		'Interview the user with choice cards and free text: approach, Task order, and what Module Done looks like.',
		'After the user confirms the approach, implement the Ready Tasks in this Module only.',
		'Never merge to main. Never push to main.',
		'When a Task is ready for review, open a pull request and stop. The user approves Done after review.',
		'',
		'Module Tasks:',
		tasks,
		'',
		'Project purpose:',
		plan.purpose || '(none recorded)',
		'',
		'Project design:',
		plan.design || '(none recorded)',
	].join('\n');
}

export function taskReviewFollowUpPrompt(taskTitle: string, branch: string): string {
	return [
		`Continue the Task "${taskTitle}" on the same Task branch \`${branch}\`.`,
		'Address the review. Do not start a new branch. Never merge to main.',
		'When the follow-up is ready, update the open pull request and stop.',
	].join('\n');
}
