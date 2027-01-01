/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { activeModule, moduleStatus, nextReadyModule, parseProjectPlan, serializeProjectPlan, skippedProjectPlan, taskBoardColumn, taskBranchName } from '../../common/projectPlan.js';
import { addModule, addTask, approveModuleDone, approveTaskDone, ProjectPlanEditError, removeTask, renameTask, reorderTasks, setTaskState } from '../../common/projectPlanEdits.js';
import { newProjectFolderName, projectPlanFromGrillAnswers } from '../../common/projectGrill.js';
import { canApproveTaskDone, canRestartProjectGrill, nextTaskState, syncTaskStateFromPullRequest } from '../../common/taskLifecycle.js';
import { decideAgentsWindowOpen, decideEditorWorkspaceOpen, nextIncompleteFolderIndex } from '../../common/workspaceOpenDecision.js';

suite('NexusAgents Project plan', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('round-trips purpose, design, Modules and Tasks', () => {
		const plan = projectPlanFromGrillAnswers([
			{ questionId: 'purpose', choiceId: 'tool', text: 'Track chores' },
			{ questionId: 'use', choiceId: 'solo', text: '' },
			{ questionId: 'design', choiceId: 'simple', text: '' },
			{ questionId: 'architecture', choiceId: 'one', text: '' },
			{ questionId: 'modules', text: 'Board: add a card, move a card' },
		]);
		const parsed = parseProjectPlan(serializeProjectPlan(plan));
		assert.deepStrictEqual({
			purpose: parsed.purpose,
			modules: parsed.modules.map(module => ({ title: module.title, tasks: module.tasks.map(task => task.title) })),
			branch: taskBranchName('Board', 'add a card'),
		}, {
			purpose: 'A tool I use myself. Track chores\n\nJust me, on this computer',
			modules: [{ title: 'Board', tasks: ['add a card', 'move a card'] }],
			branch: 'task/board/add-a-card',
		});
	});

	test('Skip writes a stub plan with no Modules', () => {
		assert.deepStrictEqual(parseProjectPlan(serializeProjectPlan(skippedProjectPlan())), skippedProjectPlan());
	});

	test('board edits sync into the plan and remove only Ready Tasks', () => {
		let plan = addModule(skippedProjectPlan(), 'Core');
		plan = addTask(plan, plan.modules[0].id, 'First');
		plan = addTask(plan, plan.modules[0].id, 'Second');
		plan = renameTask(plan, plan.modules[0].tasks[0].id, 'Start');
		plan = reorderTasks(plan, plan.modules[0].id, plan.modules[0].tasks[1].id, 0);
		assert.deepStrictEqual(plan.modules[0].tasks.map(task => task.title), ['Second', 'Start']);
		plan = { ...plan, modules: [{ ...plan.modules[0], tasks: plan.modules[0].tasks.map((task, i) => i === 0 ? { ...task, state: 'In progress' as const } : task) }] };
		assert.throws(() => removeTask(plan, plan.modules[0].tasks[0].id), ProjectPlanEditError);
		plan = removeTask(plan, plan.modules[0].tasks[1].id);
		assert.deepStrictEqual(plan.modules[0].tasks.map(task => task.title), ['Second']);
	});

	test('Task states follow Delegate, Review, merge, Stop and unmerged close', () => {
		assert.strictEqual(nextTaskState('Ready', { kind: 'delegate' }), 'In progress');
		assert.strictEqual(nextTaskState('In progress', { kind: 'pullRequestOpened' }), 'Review');
		assert.strictEqual(nextTaskState('Review', { kind: 'pullRequestMerged' }), 'Review');
		assert.strictEqual(nextTaskState('Review', { kind: 'approveDone' }), 'Done');
		assert.strictEqual(nextTaskState('In progress', { kind: 'stopped' }), 'Ready');
		assert.strictEqual(nextTaskState('Review', { kind: 'pullRequestClosedUnmerged' }), 'Ready');
		assert.strictEqual(canRestartProjectGrill(['Ready', 'Done']), true);
		assert.strictEqual(canRestartProjectGrill(['Ready', 'Review']), false);
	});

	test('existing folders do not start a Project grill; a missing folder asks for one; Restricted Mode explains', () => {
		assert.deepStrictEqual(decideEditorWorkspaceOpen(true, [{ hasPlan: false }]), { kind: 'leaveLayout' });
		assert.deepStrictEqual(decideEditorWorkspaceOpen(true, [{ hasPlan: true }]), { kind: 'leaveLayout' });
		assert.deepStrictEqual(decideEditorWorkspaceOpen(false, [{ hasPlan: false }]), { kind: 'explainRestricted' });
		assert.deepStrictEqual(decideAgentsWindowOpen(true, [{ hasPlan: true }]), { kind: 'resumeBoard' });
		assert.deepStrictEqual(decideAgentsWindowOpen(true, []), { kind: 'needFolder' });
		assert.deepStrictEqual(decideAgentsWindowOpen(true, [{ hasPlan: false }]), { kind: 'resumeBoard' });
		assert.strictEqual(nextIncompleteFolderIndex([{ hasPlan: true }, { hasPlan: false }], 0), 1);
	});

	test('a new project folder name keeps the words and rejects path characters', () => {
		assert.strictEqual(newProjectFolderName('  Sealed Note  '), 'Sealed Note');
		assert.throws(() => newProjectFolderName('notes/app'));
	});

	test('Tasks land in Still needed, In progress, or Done', () => {
		assert.strictEqual(taskBoardColumn('Ready'), 'stillNeeded');
		assert.strictEqual(taskBoardColumn('In progress'), 'inProgress');
		assert.strictEqual(taskBoardColumn('Review'), 'inProgress');
		assert.strictEqual(taskBoardColumn('Done'), 'done');
	});

	test('Delegate stores the Task branch so a later rename does not change Review lookup', () => {
		let plan = addModule(skippedProjectPlan(), 'Board');
		plan = addTask(plan, plan.modules[0].id, 'Add a card');
		const taskId = plan.modules[0].tasks[0].id;
		plan = setTaskState(plan, taskId, 'In progress', 'session:one', taskBranchName('Board', 'Add a card'));
		plan = renameTask(plan, taskId, 'Create a card');
		const parsed = parseProjectPlan(serializeProjectPlan(plan));
		assert.deepStrictEqual({
			title: parsed.modules[0].tasks[0].title,
			branch: parsed.modules[0].tasks[0].branch,
			session: parsed.modules[0].tasks[0].sessionResource,
		}, {
			title: 'Create a card',
			branch: 'task/board/add-a-card',
			session: 'session:one',
		});
	});

	test('legacy Project plan files still parse into a v1 Milestone', () => {
		const parsed = parseProjectPlan([
			'# Project plan',
			'',
			'## Purpose',
			'',
			'Track chores',
			'',
			'## Design',
			'',
			'Simple',
			'',
			'## Modules',
			'',
			'### Board {#board}',
			'',
			'- [Ready] Add a card {#board/add-a-card}',
			'',
		].join('\n'));
		assert.strictEqual(parsed.milestones[0].title, 'v1');
		assert.strictEqual(parsed.modules[0].title, 'Board');
		assert.strictEqual(parsed.modules[0].tasks[0].title, 'Add a card');
	});

	test('open, merged, and unmerged pull requests move Review and Done; Stop returns Ready', () => {
		assert.strictEqual(syncTaskStateFromPullRequest('In progress', { state: 'open', merged: false }, false), 'Review');
		assert.strictEqual(syncTaskStateFromPullRequest('Review', { state: 'closed', merged: true }, false), 'Review');
		assert.strictEqual(syncTaskStateFromPullRequest('Review', { state: 'closed', merged: false }, false), 'Ready');
		assert.strictEqual(syncTaskStateFromPullRequest('In progress', undefined, true), 'Ready');
	});

	test('later Modules stay Locked, the next Ready Module is first unlocked, and Done needs approval', () => {
		let plan = addModule(skippedProjectPlan(), 'Core');
		plan = addTask(plan, plan.modules[0].id, 'First');
		plan = addModule(plan, 'Board');
		plan = addTask(plan, plan.modules[1].id, 'Card');
		assert.strictEqual(moduleStatus(plan, plan.modules[0]), 'Ready');
		assert.strictEqual(moduleStatus(plan, plan.modules[1]), 'Locked');
		assert.strictEqual(nextReadyModule(plan)?.title, 'Core');
		plan = setTaskState(plan, plan.modules[0].tasks[0].id, 'Review', undefined, undefined, true);
		assert.strictEqual(moduleStatus(plan, plan.modules[0]), 'In Progress');
		assert.strictEqual(activeModule(plan)?.title, 'Core');
		assert.strictEqual(canApproveTaskDone('Review', true), true);
		let reviewOnly = addModule(skippedProjectPlan(), 'Solo');
		reviewOnly = addTask(reviewOnly, reviewOnly.modules[0].id, 'Work');
		reviewOnly = setTaskState(reviewOnly, reviewOnly.modules[0].tasks[0].id, 'Review');
		assert.throws(() => approveTaskDone(reviewOnly, reviewOnly.modules[0].tasks[0].id), ProjectPlanEditError);
		plan = approveTaskDone(plan, plan.modules[0].tasks[0].id);
		assert.strictEqual(plan.modules[0].tasks[0].state, 'Done');
		plan = approveModuleDone(plan, plan.modules[0].id);
		assert.strictEqual(moduleStatus(plan, plan.modules[0]), 'Done');
		assert.strictEqual(moduleStatus(plan, plan.modules[1]), 'Ready');
		assert.strictEqual(nextReadyModule(plan)?.title, 'Board');
	});
});
