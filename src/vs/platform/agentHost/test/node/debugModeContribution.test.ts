/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NEXUS_CHAT_MODE_META_KEY } from '../../common/meta/nexusChatModeMeta.js';
import { debugModeLogFilePath } from '../../common/nexusDebugModeInstructions.js';
import { DebugModeContribution } from '../../node/chatContributions/debugMode/debugModeContribution.js';
import type { IOutgoingTurn } from '../../common/agentHostChatContributionsService.js';
import { MessageKind, type Message } from '../../common/state/sessionState.js';

suite('DebugModeContribution', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function turn(workingDirectory?: URI): IOutgoingTurn {
		const message: Message = {
			text: 'bug',
			origin: { kind: MessageKind.User },
		};
		return {
			session: 'ahp-session:/debug-session',
			chat: 'ahp-chat:/debug-chat',
			message,
			turnId: 'turn-1',
			workingDirectories: workingDirectory ? [workingDirectory] : undefined,
		};
	}

	test('injects debug-loop instructions when the session is marked Debug', () => {
		const contribution = new DebugModeContribution(
			{ contributionId: 'nexusDebugMode', memento: () => { throw new Error('unused'); }, deleteMemento: () => { } },
			{
				getSessionState: () => ({ _meta: { [NEXUS_CHAT_MODE_META_KEY]: 'debug' } }),
			} as never,
		);

		const folder = URI.file(join(tmpdir(), 'nexus-debug-mode-repo'));
		const result = contribution.onOutgoingTurn(turn(folder));
		assert.ok(result?.instructions?.length === 1);
		assert.ok(result!.instructions![0].includes('<nexus_debug_mode>'));
		assert.ok(result!.instructions![0].includes(debugModeLogFilePath(folder.fsPath, 'debug-session')));
		contribution.dispose();
	});

	test('skips when Debug is not marked or the folder is not local', () => {
		const contribution = new DebugModeContribution(
			{ contributionId: 'nexusDebugMode', memento: () => { throw new Error('unused'); }, deleteMemento: () => { } },
			{
				getSessionState: () => ({ _meta: {} }),
			} as never,
		);

		assert.strictEqual(contribution.onOutgoingTurn(turn(URI.file('/tmp/repo'))), undefined);
		contribution.dispose();

		const marked = new DebugModeContribution(
			{ contributionId: 'nexusDebugMode', memento: () => { throw new Error('unused'); }, deleteMemento: () => { } },
			{
				getSessionState: () => ({ _meta: { [NEXUS_CHAT_MODE_META_KEY]: 'debug' } }),
			} as never,
		);
		assert.strictEqual(marked.onOutgoingTurn(turn(URI.parse('vscode-remote://host/tmp/repo'))), undefined);
		assert.strictEqual(marked.onOutgoingTurn(turn()), undefined);
		marked.dispose();
	});
});
