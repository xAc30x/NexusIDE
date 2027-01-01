/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ChatMode } from '../../common/chatModes.js';
import { needsPlanModeContextIsolation } from '../../common/nexusPlanMode.js';

suite('nexusPlanMode', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Plan Mode context isolation crosses the Plan boundary only when the session has turns', () => {
		assert.deepStrictEqual({
			emptyAgentToPlan: needsPlanModeContextIsolation(ChatMode.Agent.id, ChatMode.Plan.id, 0),
			agentToPlan: needsPlanModeContextIsolation(ChatMode.Agent.id, ChatMode.Plan.id, 2),
			planToAgent: needsPlanModeContextIsolation(ChatMode.Plan.id, ChatMode.Agent.id, 1),
			planToAsk: needsPlanModeContextIsolation(ChatMode.Plan.id, ChatMode.Ask.id, 3),
			planToDebug: needsPlanModeContextIsolation(ChatMode.Plan.id, ChatMode.Debug.id, 4),
			agentToDebug: needsPlanModeContextIsolation(ChatMode.Agent.id, ChatMode.Debug.id, 2),
			samePlan: needsPlanModeContextIsolation(ChatMode.Plan.id, ChatMode.Plan.id, 2),
		}, {
			emptyAgentToPlan: false,
			agentToPlan: true,
			planToAgent: true,
			planToAsk: true,
			planToDebug: true,
			agentToDebug: false,
			samePlan: false,
		});
	});
});
