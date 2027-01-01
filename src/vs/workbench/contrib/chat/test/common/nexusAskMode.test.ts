/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ChatMode } from '../../common/chatModes.js';
import { needsAskModeContextIsolation } from '../../common/nexusAskMode.js';

suite('nexusAskMode', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('Ask Mode context isolation crosses the Ask boundary only when the session has turns', () => {
		assert.deepStrictEqual({
			emptyAgentToAsk: needsAskModeContextIsolation(ChatMode.Agent.id, ChatMode.Ask.id, 0),
			agentToAsk: needsAskModeContextIsolation(ChatMode.Agent.id, ChatMode.Ask.id, 2),
			askToAgent: needsAskModeContextIsolation(ChatMode.Ask.id, ChatMode.Agent.id, 1),
			askToPlan: needsAskModeContextIsolation(ChatMode.Ask.id, ChatMode.Plan.id, 3),
			askToDebug: needsAskModeContextIsolation(ChatMode.Ask.id, ChatMode.Debug.id, 4),
			agentToPlan: needsAskModeContextIsolation(ChatMode.Agent.id, ChatMode.Plan.id, 2),
			sameAsk: needsAskModeContextIsolation(ChatMode.Ask.id, ChatMode.Ask.id, 2),
		}, {
			emptyAgentToAsk: false,
			agentToAsk: true,
			askToAgent: true,
			askToPlan: true,
			askToDebug: true,
			agentToPlan: false,
			sameAsk: false,
		});
	});
});
