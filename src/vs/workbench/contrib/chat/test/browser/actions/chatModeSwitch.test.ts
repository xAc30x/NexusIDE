/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DeferredPromise } from '../../../../../../base/common/async.js';
import { constObservable } from '../../../../../../base/common/observable.js';
import { upcastPartial } from '../../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { IConfirmationResult, IDialogService } from '../../../../../../platform/dialogs/common/dialogs.js';
import { TestInstantiationService } from '../../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { handleModeSwitch } from '../../../browser/actions/chatActions.js';
import { ChatMode } from '../../../common/chatModes.js';
import { ChatModeKind } from '../../../common/constants.js';
import { IChatEditingSession } from '../../../common/editing/chatEditingService.js';
import { IChatModel } from '../../../common/model/chatModel.js';

suite('handleModeSwitch', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('a switch that starts while a Debug confirmation is open is refused, and the open one decides', async () => {
		const answers: DeferredPromise<IConfirmationResult>[] = [];
		const instantiationService = store.add(new TestInstantiationService());
		instantiationService.stub(IDialogService, upcastPartial<IDialogService>({
			confirm: () => {
				const answer = new DeferredPromise<IConfirmationResult>();
				answers.push(answer);
				return answer.p;
			},
		}));
		const model = upcastPartial<IChatModel>({
			editingSession: upcastPartial<IChatEditingSession>({ entries: constObservable([]) }),
		});
		const switchPlanToDebug = () => instantiationService.invokeFunction(handleModeSwitch, ChatModeKind.Agent, ChatModeKind.Agent, 1, model, ChatMode.Plan.id, ChatMode.Debug.id);

		const first = switchPlanToDebug();
		const overlapping = await switchPlanToDebug();
		const dialogsWhileOpen = answers.length;
		answers[0].complete({ confirmed: true });
		const firstResult = await first;
		const later = switchPlanToDebug();
		const dialogsAfterAnswer = answers.length;
		answers[1].complete({ confirmed: false });

		assert.deepStrictEqual({
			overlapping,
			dialogsWhileOpen,
			firstResult,
			dialogsAfterAnswer,
			laterResult: await later,
		}, {
			overlapping: false,
			dialogsWhileOpen: 1,
			firstResult: { needToClearSession: true },
			dialogsAfterAnswer: 2,
			laterResult: false,
		});
	});

	test('switching Plan and Agent with history asks to start a new chat', async () => {
		const instantiationService = store.add(new TestInstantiationService());
		let confirms = 0;
		instantiationService.stub(IDialogService, upcastPartial<IDialogService>({
			confirm: async () => {
				confirms++;
				return { confirmed: true };
			},
		}));
		const model = upcastPartial<IChatModel>({
			editingSession: upcastPartial<IChatEditingSession>({ entries: constObservable([]) }),
		});

		const planToAgent = await instantiationService.invokeFunction(handleModeSwitch, ChatModeKind.Agent, ChatModeKind.Agent, 2, model, ChatMode.Plan.id, ChatMode.Agent.id);
		const emptyPlanToAgent = await instantiationService.invokeFunction(handleModeSwitch, ChatModeKind.Agent, ChatModeKind.Agent, 0, model, ChatMode.Plan.id, ChatMode.Agent.id);

		assert.deepStrictEqual({
			planToAgent,
			emptyPlanToAgent,
			confirms,
		}, {
			planToAgent: { needToClearSession: true },
			emptyPlanToAgent: { needToClearSession: false },
			confirms: 1,
		});
	});

	test('switching Ask and Agent with history asks to start a new chat', async () => {
		const instantiationService = store.add(new TestInstantiationService());
		let confirms = 0;
		instantiationService.stub(IDialogService, upcastPartial<IDialogService>({
			confirm: async () => {
				confirms++;
				return { confirmed: true };
			},
		}));
		const model = upcastPartial<IChatModel>({
			editingSession: upcastPartial<IChatEditingSession>({ entries: constObservable([]) }),
		});

		const askToAgent = await instantiationService.invokeFunction(handleModeSwitch, ChatModeKind.Ask, ChatModeKind.Agent, 2, model, ChatMode.Ask.id, ChatMode.Agent.id);
		const emptyAskToAgent = await instantiationService.invokeFunction(handleModeSwitch, ChatModeKind.Ask, ChatModeKind.Agent, 0, model, ChatMode.Ask.id, ChatMode.Agent.id);

		assert.deepStrictEqual({
			askToAgent,
			emptyAskToAgent,
			confirms,
		}, {
			askToAgent: { needToClearSession: true },
			emptyAskToAgent: { needToClearSession: false },
			confirms: 1,
		});
	});
});
