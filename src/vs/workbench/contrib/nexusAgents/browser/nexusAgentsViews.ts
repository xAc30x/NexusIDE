/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { constObservable, IObservable } from '../../../../base/common/observable.js';
import { localize } from '../../../../nls.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { AbstractCustomView } from '../../sessions/browser/customView.js';
import { IProjectPlanService, RestrictedPlanWriteError } from './projectPlanService.js';
import { IGrillAnswer, PROJECT_GRILL_QUESTIONS, projectPlanFromGrillAnswers } from '../common/projectGrill.js';
import { IProjectPlan, skippedProjectPlan } from '../common/projectPlan.js';
import { addModule, addTask, removeTask, renameModule, renameTask, reorderModules, reorderTasks } from '../common/projectPlanEdits.js';
import { canDelegate } from '../common/taskLifecycle.js';
import { INexusAgentsUi } from './nexusAgentsUi.js';

export const PROJECT_GRILL_VIEW_ID = 'nexus.agents.projectGrill';
export const TASK_BOARD_VIEW_ID = 'nexus.agents.taskBoard';

export class ProjectGrillView extends AbstractCustomView {

	readonly title: IObservable<string> = constObservable(localize('nexus.projectGrill.title', "Project grill"));
	override readonly description = constObservable(localize('nexus.projectGrill.description', "Interview for this folder's Project plan. This does not start coding."));

	private readonly answers = new Map<string, IGrillAnswer>();
	private index = 0;
	private container: HTMLElement | undefined;

	constructor(
		@IProjectPlanService private readonly projectPlanService: IProjectPlanService,
		@INexusAgentsUi private readonly ui: INexusAgentsUi,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
	}

	render(container: HTMLElement): void {
		this.container = container;
		this.answers.clear();
		this.index = 0;
		this.draw();
	}

	layout(_width: number, _height: number): void { }

	private draw(): void {
		if (!this.container) {
			return;
		}
		clearNode(this.container);
		const root = append(this.container, $('.nexus-agents-view'));
		const question = PROJECT_GRILL_QUESTIONS[this.index];
		append(root, $('p', undefined, localize('nexus.projectGrill.step', "Question {0} of {1}", this.index + 1, PROJECT_GRILL_QUESTIONS.length)));
		append(root, $('h3', undefined, question.prompt));
		const current = this.answers.get(question.id) ?? { questionId: question.id, text: '' };
		const choices = append(root, $('.nexus-grill-choices'));
		for (const choice of question.choices) {
			const button = append(choices, $('button.nexus-grill-choice', { type: 'button' }, choice.label)) as HTMLButtonElement;
			if (current.choiceId === choice.id) {
				button.classList.add('selected');
			}
			button.onclick = () => {
				this.answers.set(question.id, { questionId: question.id, choiceId: choice.id, text: current.text });
				this.draw();
			};
		}
		if (question.allowFreeText) {
			const text = append(root, $('textarea.nexus-grill-text')) as HTMLTextAreaElement;
			text.value = current.text;
			text.placeholder = localize('nexus.projectGrill.freeText', "Add detail in your own words");
			text.oninput = () => {
				const latest = this.answers.get(question.id) ?? { questionId: question.id, text: '' };
				this.answers.set(question.id, { ...latest, text: text.value });
			};
		}
		const actions = append(root, $('.nexus-grill-actions'));
		const skip = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.projectGrill.skip', "Skip"))) as HTMLButtonElement;
		skip.onclick = () => void this.finish(skippedProjectPlan());
		if (this.index > 0) {
			const back = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.projectGrill.back', "Back"))) as HTMLButtonElement;
			back.onclick = () => {
				this.index--;
				this.draw();
			};
		}
		const nextLabel = this.index === PROJECT_GRILL_QUESTIONS.length - 1
			? localize('nexus.projectGrill.write', "Write Project plan")
			: localize('nexus.projectGrill.next', "Next");
		const next = append(actions, $('button.nexus-board-button', { type: 'button' }, nextLabel)) as HTMLButtonElement;
		next.onclick = () => {
			if (this.index < PROJECT_GRILL_QUESTIONS.length - 1) {
				this.index++;
				this.draw();
				return;
			}
			void this.finish(projectPlanFromGrillAnswers([...this.answers.values()]));
		};
	}

	private async finish(plan: IProjectPlan): Promise<void> {
		const folder = this.ui.grillFolder;
		if (!folder) {
			return;
		}
		try {
			await this.projectPlanService.writePlan(folder, plan);
			await this.ui.onPlanWritten();
		} catch (error) {
			this.notificationService.error(error instanceof RestrictedPlanWriteError ? error.message : (error instanceof Error ? error.message : String(error)));
		}
	}
}

export class TaskBoardView extends AbstractCustomView {

	readonly title: IObservable<string> = constObservable(localize('nexus.taskBoard.title', "Task board"));
	override readonly description = constObservable(localize('nexus.taskBoard.description', "Editable view of the Project plan."));

	private container: HTMLElement | undefined;
	private plan: IProjectPlan | undefined;

	constructor(
		@IProjectPlanService private readonly projectPlanService: IProjectPlanService,
		@INexusAgentsUi private readonly ui: INexusAgentsUi,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
		this._register(this.projectPlanService.onDidChangePlan(() => void this.reload()));
	}

	render(container: HTMLElement): void {
		this.container = container;
		void this.reload();
	}

	layout(_width: number, _height: number): void { }

	async reload(): Promise<void> {
		const folder = this.ui.boardFolder.get();
		this.plan = folder ? await this.projectPlanService.readPlan(folder) : undefined;
		this.draw();
	}

	private async save(plan: IProjectPlan): Promise<void> {
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			return;
		}
		try {
			await this.projectPlanService.writePlan(folder, plan);
			this.plan = plan;
			this.draw();
		} catch (error) {
			this.notificationService.error(error instanceof Error ? error.message : String(error));
		}
	}

	private async askName(prompt: string, value?: string): Promise<string | undefined> {
		return this.quickInputService.input({ prompt, value });
	}

	private draw(): void {
		if (!this.container) {
			return;
		}
		clearNode(this.container);
		const root = append(this.container, $('.nexus-agents-view'));
		if (!this.plan) {
			append(root, $('p', undefined, localize('nexus.taskBoard.noPlan', "This folder has no Project plan yet.")));
			return;
		}
		append(root, $('p', undefined, this.plan.purpose || localize('nexus.taskBoard.skipped', "No purpose recorded yet.")));
		const toolbar = append(root, $('.nexus-board-toolbar'));
		const addModuleBtn = append(toolbar, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.addModule', "Add Module"))) as HTMLButtonElement;
		addModuleBtn.onclick = () => void this.askName(localize('nexus.taskBoard.moduleName', "Module name")).then(title => {
			if (title && this.plan) {
				void this.save(addModule(this.plan, title));
			}
		});
		const restart = append(toolbar, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.restart', "Restart Project grill"))) as HTMLButtonElement;
		restart.onclick = () => void this.ui.restartGrill();

		this.plan.modules.forEach((module, moduleIndex) => {
			const card = append(root, $('.nexus-board-module'));
			append(card, $('h3', undefined, module.title));
			const moduleActions = append(card, $('.nexus-board-row-actions'));
			const renameMod = append(moduleActions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.rename', "Rename"))) as HTMLButtonElement;
			renameMod.onclick = () => void this.askName(localize('nexus.taskBoard.moduleName', "Module name"), module.title).then(title => {
				if (title && this.plan) {
					void this.save(renameModule(this.plan, module.id, title));
				}
			});
			if (moduleIndex > 0) {
				const up = append(moduleActions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.up', "Move up"))) as HTMLButtonElement;
				up.onclick = () => this.plan && void this.save(reorderModules(this.plan, module.id, moduleIndex - 1));
			}
			const addTaskBtn = append(moduleActions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.addTask', "Add Task"))) as HTMLButtonElement;
			addTaskBtn.onclick = () => void this.askName(localize('nexus.taskBoard.taskName', "Task name")).then(title => {
				if (title && this.plan) {
					void this.save(addTask(this.plan, module.id, title));
				}
			});
			module.tasks.forEach((task, taskIndex) => {
				const row = append(card, $('.nexus-board-task'));
				const left = append(row, $('div'));
				append(left, $('div', undefined, task.title));
				append(left, $('div.nexus-board-task-state', undefined, task.state));
				const actions = append(row, $('.nexus-board-row-actions'));
				const rename = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.rename', "Rename"))) as HTMLButtonElement;
				rename.onclick = () => void this.askName(localize('nexus.taskBoard.taskName', "Task name"), task.title).then(title => {
					if (title && this.plan) {
						void this.save(renameTask(this.plan, task.id, title));
					}
				});
				if (taskIndex > 0) {
					const up = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.up', "Move up"))) as HTMLButtonElement;
					up.onclick = () => this.plan && void this.save(reorderTasks(this.plan, module.id, task.id, taskIndex - 1));
				}
				if (canDelegate(task.state)) {
					const delegate = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.delegate', "Delegate"))) as HTMLButtonElement;
					delegate.onclick = () => void this.ui.delegate(module.title, task.id);
					const remove = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.remove', "Remove"))) as HTMLButtonElement;
					remove.onclick = () => this.plan && void this.save(removeTask(this.plan, task.id));
				}
				if (task.state === 'In progress') {
					const stop = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.stop', "Stop"))) as HTMLButtonElement;
					stop.onclick = () => void this.ui.stop(task.id);
				}
				if (task.state === 'Review') {
					const follow = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.followUp', "Review follow-up"))) as HTMLButtonElement;
					follow.onclick = () => void this.ui.reviewFollowUp(module.title, task.id);
				}
			});
		});
	}
}
