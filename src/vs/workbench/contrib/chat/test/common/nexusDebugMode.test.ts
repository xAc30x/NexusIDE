/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ChatMode } from '../../common/chatModes.js';
import { needsDebugModeContextIsolation, nexusChatModeForChatModeChange } from '../../common/nexusDebugMode.js';
import { createDebugModeHostInstructions, debugModeLogFilePath } from '../../../../../platform/agentHost/common/nexusDebugModeInstructions.js';
import { readNexusChatMode, withNexusChatMode } from '../../../../../platform/agentHost/common/meta/nexusChatModeMeta.js';

suite('nexusDebugMode', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('selecting Debug marks the session and leaving it clears the mark', () => {
		assert.deepStrictEqual({
			initialDebug: nexusChatModeForChatModeChange(undefined, ChatMode.Debug.id),
			agentToDebug: nexusChatModeForChatModeChange(ChatMode.Agent.id, ChatMode.Debug.id),
			debugAgain: nexusChatModeForChatModeChange(ChatMode.Debug.id, ChatMode.Debug.id),
			debugToAgent: nexusChatModeForChatModeChange(ChatMode.Debug.id, ChatMode.Agent.id),
			debugToAsk: nexusChatModeForChatModeChange(ChatMode.Debug.id, ChatMode.Ask.id),
			agentToAsk: nexusChatModeForChatModeChange(ChatMode.Agent.id, ChatMode.Ask.id),
		}, {
			initialDebug: 'debug',
			agentToDebug: 'debug',
			debugAgain: undefined,
			debugToAgent: null,
			debugToAsk: null,
			agentToAsk: undefined,
		});
	});

	test('meta helpers round-trip Debug and clear on merge', () => {
		const marked = withNexusChatMode({ other: 1 }, 'debug');
		assert.strictEqual(readNexusChatMode({ _meta: marked }), 'debug');
		assert.strictEqual(marked.other, 1);

		const cleared = withNexusChatMode(marked, undefined);
		assert.strictEqual(readNexusChatMode({ _meta: cleared }), undefined);
		assert.strictEqual(cleared.other, 1);
	});

	test('log path and instructions name the runtime log file', () => {
		const path = debugModeLogFilePath('/tmp/project', 'ahp-session:/abc');
		assert.strictEqual(path, join('/tmp/project', '.nexuside', 'debug-logs', 'ahp-session_abc.ndjson'));

		const instructions = createDebugModeHostInstructions(path);
		assert.ok(instructions.includes('<nexus_debug_mode>'));
		assert.ok(instructions.includes(path));
		assert.ok(instructions.includes('hypotheses'));
		assert.ok(instructions.includes('reproduce'));
	});

	test('Debug Mode context isolation crosses the Debug boundary only when the session has turns', () => {
		assert.deepStrictEqual({
			emptyAgentToDebug: needsDebugModeContextIsolation(ChatMode.Agent.id, ChatMode.Debug.id, 0),
			agentToDebug: needsDebugModeContextIsolation(ChatMode.Agent.id, ChatMode.Debug.id, 2),
			debugToAgent: needsDebugModeContextIsolation(ChatMode.Debug.id, ChatMode.Agent.id, 1),
			debugToAsk: needsDebugModeContextIsolation(ChatMode.Debug.id, ChatMode.Ask.id, 3),
			planToAgent: needsDebugModeContextIsolation(ChatMode.Plan.id, ChatMode.Agent.id, 4),
			sameDebug: needsDebugModeContextIsolation(ChatMode.Debug.id, ChatMode.Debug.id, 2),
		}, {
			emptyAgentToDebug: false,
			agentToDebug: true,
			debugToAgent: true,
			debugToAsk: true,
			planToAgent: false,
			sameDebug: false,
		});
	});
});
