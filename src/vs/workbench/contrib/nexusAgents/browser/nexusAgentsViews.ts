/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { autorun, constObservable, IObservable } from '../../../../base/common/observable.js';
import { localize } from '../../../../nls.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { AbstractCustomView } from '../../sessions/browser/customView.js';
import { IProjectPlanService, RestrictedPlanWriteError } from './projectPlanService.js';
import { boardDraftPrompt, IGrillAnswer, PROJECT_GRILL_QUESTIONS, projectPlanFromGrillAnswers } from '../common/projectGrill.js';
import { BOARD_COLUMNS, BoardColumn, IProjectPlan, IProjectTask, moduleStatus, nextReadyModule, parseProjectPlan, skippedProjectPlan, taskBoardColumn } from '../common/projectPlan.js';
import { addModule, addTask, removeTask, renameModule, renameTask, reorderModules, reorderTasks } from '../common/projectPlanEdits.js';
import { canApproveTaskDone, canDelegate } from '../common/taskLifecycle.js';
import { INexusAgentsUi } from './nexusAgentsUi.js';

export const PROJECT_GRILL_VIEW_ID = 'nexus.agents.projectGrill';
export const TASK_BOARD_VIEW_ID = 'nexus.agents.taskBoard';

export class ProjectGrillView extends AbstractCustomView {

	readonly title: IObservable<string> = constObservable(localize('nexus.projectGrill.title', "Project grill"));
	override readonly description = constObservable(localize('nexus.projectGrill.description', "Interview for this folder's Project plan. This does not start coding."));

	private readonly answers = new Map<string, IGrillAnswer>();
	private index = 0;
	private container: HTMLElement | undefined;
	private draft: IProjectPlan | undefined;
	private drafting = false;

	constructor(
		@IProjectPlanService private readonly projectPlanService: IProjectPlanService,
		@INexusAgentsUi private readonly ui: INexusAgentsUi,
		@INotificationService private readonly notificationService: INotificationService,
		@IAgentHostService private readonly agentHostService: IAgentHostService,
	) {
		super();
	}

	render(container: HTMLElement): void {
		this.container = container;
		this.answers.clear();
		this.index = 0;
		this.draft = undefined;
		this.drafting = false;
		this.draw();
	}

	layout(_width: number, _height: number): void { }

	private draw(): void {
		if (!this.container) {
			return;
		}
		clearNode(this.container);
		const root = append(this.container, $('.nexus-agents-view'));
		if (this.drafting) {
			append(root, $('p', undefined, localize('nexus.projectGrill.drafting', "Drafting the Workspace board…")));
			return;
		}
		if (this.draft) {
			this.drawDraft(root, this.draft);
			return;
		}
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
			? localize('nexus.projectGrill.draft', "Draft Workspace board")
			: localize('nexus.projectGrill.next', "Next");
		const next = append(actions, $('button.nexus-board-button', { type: 'button' }, nextLabel)) as HTMLButtonElement;
		next.onclick = () => {
			if (this.index < PROJECT_GRILL_QUESTIONS.length - 1) {
				this.index++;
				this.draw();
				return;
			}
			void this.draftBoard(projectPlanFromGrillAnswers([...this.answers.values()]));
		};
	}

	private drawDraft(root: HTMLElement, plan: IProjectPlan): void {
		append(root, $('h3', undefined, localize('nexus.projectGrill.review', "Review the drafted Workspace board")));
		append(root, $('p', undefined, plan.purpose || localize('nexus.projectGrill.noPurpose', "No purpose recorded yet.")));
		for (const milestone of plan.milestones) {
			append(root, $('h3', undefined, milestone.title));
			for (const module of milestone.modules) {
				append(root, $('p', undefined, module.title));
				for (const task of module.tasks) {
					append(root, $('p.nexus-board-task-state', undefined, task.title));
				}
			}
		}
		const actions = append(root, $('.nexus-grill-actions'));
		const approve = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.projectGrill.approve', "Approve board"))) as HTMLButtonElement;
		approve.onclick = () => void this.finish(plan);
		const back = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.projectGrill.back', "Back"))) as HTMLButtonElement;
		back.onclick = () => {
			this.draft = undefined;
			this.draw();
		};
	}

	private async draftBoard(seed: IProjectPlan): Promise<void> {
		const folder = this.ui.grillFolder;
		if (!folder) {
			return;
		}
		this.drafting = true;
		this.draw();
		let plan = seed;
		try {
			const result = await this.agentHostService.requestInlineEdit?.({
				resource: folder.toString(),
				prompt: boardDraftPrompt(seed, folder.fsPath),
				kind: 'boardDraft',
			}, CancellationToken.None);
			if (result?.text) {
				const markdown = result.text.includes('# Workspace board') ? result.text.slice(result.text.indexOf('# Workspace board')) : result.text;
				const parsed = parseProjectPlan(markdown);
				if (parsed.modules.length > 0) {
					plan = { ...parsed, purpose: parsed.purpose || seed.purpose, design: parsed.design || seed.design };
				}
			}
		} catch (error) {
			this.notificationService.warn(error instanceof Error ? error.message : String(error));
		}
		this.drafting = false;
		this.draft = plan;
		this.draw();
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

	readonly title: IObservable<string> = constObservable(localize('nexus.taskBoard.title', "Workspace board"));
	override readonly description = constObservable(localize('nexus.taskBoard.description', "What is done, in progress, and still needed for the open app."));
	override readonly maxWidth = Number.MAX_SAFE_INTEGER;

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
		this._register(autorun(reader => {
			this.ui.boardFolder.read(reader);
			void this.reload();
		}));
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
		const root = append(this.container, $('.nexus-agents-view.nexus-board'));
		const folder = this.ui.boardFolder.get();
		if (!folder) {
			append(root, $('p', undefined, localize('nexus.taskBoard.needFolder', "Start a new project with + beside the workspace name, or open an existing folder.")));
			const create = append(root, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.newProject', "New Project"))) as HTMLButtonElement;
			create.onclick = () => void this.ui.startNewProject();
			const open = append(root, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.openFolder', "Open App Folder"))) as HTMLButtonElement;
			open.onclick = () => void this.ui.openFolder();
			return;
		}
		if (!this.plan) {
			append(root, $('p', undefined, localize('nexus.taskBoard.noPlan', "No Workspace board yet. Finish the Project grill in chat, or start a new project with + beside the workspace name.")));
			const create = append(root, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.newProject', "New Project"))) as HTMLButtonElement;
			create.onclick = () => void this.ui.startNewProject();
			return;
		}
		append(root, $('p', undefined, this.plan.purpose || localize('nexus.taskBoard.skipped', "No purpose recorded yet.")));
		const next = nextReadyModule(this.plan);
		if (next) {
			append(root, $('p.nexus-board-next', undefined, localize('nexus.taskBoard.next', "Next Ready Module: {0}", next.title)));
		}
		const toolbar = append(root, $('.nexus-board-toolbar'));
		const addModuleBtn = append(toolbar, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.addModule', "Add Module"))) as HTMLButtonElement;
		addModuleBtn.onclick = () => void this.askName(localize('nexus.taskBoard.moduleName', "Module name")).then(title => {
			if (title && this.plan) {
				void this.save(addModule(this.plan, title));
			}
		});
		const restart = append(toolbar, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.restart', "Restart Project grill"))) as HTMLButtonElement;
		restart.onclick = () => void this.ui.restartGrill();
		const open = append(toolbar, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.changeFolder', "Open App Folder"))) as HTMLButtonElement;
		open.onclick = () => void this.ui.openFolder();

		if (this.plan.modules.length === 0) {
			append(root, $('p', undefined, localize('nexus.taskBoard.empty', "This board has no Modules yet. Add a Module, or restart the Project grill.")));
		}

		this.plan.milestones.forEach(milestone => {
			append(root, $('h2', undefined, milestone.title));
			milestone.modules.forEach(module => {
				const moduleIndex = this.plan!.modules.findIndex(candidate => candidate.id === module.id);
				const status = moduleStatus(this.plan!, module);
				const card = append(root, $('.nexus-board-module'));
				append(card, $('h3', undefined, `${module.title} · ${status}`));
				if (module.goal) {
					append(card, $('p.nexus-board-goal', undefined, module.goal));
				}
				const moduleActions = append(card, $('.nexus-board-row-actions'));
				if (status === 'Ready') {
					const delegateModule = append(moduleActions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.delegateModule', "Delegate Module"))) as HTMLButtonElement;
					delegateModule.onclick = () => void this.ui.delegateModule(module.id);
				}
				if (module.tasks.length > 0 && module.tasks.every(task => task.state === 'Done') && !module.approvedDone) {
					const approveModule = append(moduleActions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.approveModule', "Approve Module Done"))) as HTMLButtonElement;
					approveModule.onclick = () => void this.ui.approveModuleDone(module.id);
				}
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
				const columns = append(card, $('.nexus-board-columns'));
				for (const column of BOARD_COLUMNS) {
					this.drawColumn(columns, module.title, module.id, status, module.tasks.filter(task => taskBoardColumn(task.state) === column), column);
				}
			});
		});
	}

	private drawColumn(parent: HTMLElement, moduleTitle: string, moduleId: string, status: ReturnType<typeof moduleStatus>, tasks: readonly IProjectTask[], column: BoardColumn): void {
		const pane = append(parent, $(`.nexus-board-column.nexus-board-column-${column}`));
		append(pane, $('h4', undefined, this.columnTitle(column)));
		if (tasks.length === 0) {
			append(pane, $('p.nexus-board-empty-column', undefined, localize('nexus.taskBoard.emptyColumn', "None")));
			return;
		}
		tasks.forEach(task => {
			const taskIndex = this.plan?.modules.find(candidate => candidate.id === moduleId)?.tasks.findIndex(candidate => candidate.id === task.id) ?? -1;
			const row = append(pane, $('.nexus-board-task'));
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
				up.onclick = () => this.plan && void this.save(reorderTasks(this.plan, moduleId, task.id, taskIndex - 1));
			}
			if (canDelegate(task.state) && status !== 'Locked') {
				const delegate = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.delegate', "Delegate"))) as HTMLButtonElement;
				delegate.onclick = () => void this.ui.delegate(moduleTitle, task.id);
				const remove = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.remove', "Remove"))) as HTMLButtonElement;
				remove.onclick = () => this.plan && void this.save(removeTask(this.plan, task.id));
			}
			if (canApproveTaskDone(task.state, task.proposedDone)) {
				const approve = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.approveTask', "Approve Done"))) as HTMLButtonElement;
				approve.onclick = () => void this.ui.approveTaskDone(task.id);
			}
			if (task.state === 'In progress') {
				const stop = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.stop', "Stop"))) as HTMLButtonElement;
				stop.onclick = () => void this.ui.stop(task.id);
			}
			if (task.state === 'Review') {
				const follow = append(actions, $('button.nexus-board-button', { type: 'button' }, localize('nexus.taskBoard.followUp', "Review follow-up"))) as HTMLButtonElement;
				follow.onclick = () => void this.ui.reviewFollowUp(moduleTitle, task.id);
			}
		});
	}

	private columnTitle(column: BoardColumn): string {
		switch (column) {
			case 'stillNeeded':
				return localize('nexus.taskBoard.stillNeeded', "Still needed");
			case 'inProgress':
				return localize('nexus.taskBoard.inProgress', "In progress");
			case 'done':
				return localize('nexus.taskBoard.done', "Done");
			default: {
				const exhaustive: never = column;
				return exhaustive;
			}
		}
	}
}
