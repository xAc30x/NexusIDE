/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { createDebugModeHostInstructions, debugModeLogFilePath } from '../../../common/nexusDebugModeInstructions.js';
import { readNexusChatMode } from '../../../common/meta/nexusChatModeMeta.js';
import type { IAgentHostChatContribution, IAgentHostChatContributionContext, IOutgoingTurn, ISendContribution } from '../../../common/agentHostChatContributionsService.js';
import { AgentHostStateManager, IAgentHostStateManager } from '../../agentHostStateManager.js';

/**
 * Injects Cursor-shaped Debug Mode loop instructions when the session is marked
 * Debug via {@link readNexusChatMode}. Log path is under the turn's first working
 * directory so the agent can instrument, collect, and clean up in one place.
 */
export class DebugModeContribution extends Disposable implements IAgentHostChatContribution {

	static readonly id = 'nexusDebugMode';
	// After workspace context (snapshot) and before surface-specific hints.
	readonly order = 150;

	constructor(
		protected readonly _context: IAgentHostChatContributionContext,
		@IAgentHostStateManager private readonly _stateManager: AgentHostStateManager,
	) {
		super();
	}

	onOutgoingTurn(turn: IOutgoingTurn): ISendContribution | undefined {
		const state = this._stateManager.getSessionState(turn.session);
		if (readNexusChatMode(state) !== 'debug') {
			return undefined;
		}

		const workingDirectory = turn.workingDirectories?.[0];
		if (!workingDirectory || workingDirectory.scheme !== 'file') {
			return undefined;
		}

		const sessionId = URI.parse(turn.session).path.replace(/^\//, '') || 'session';
		const logPath = debugModeLogFilePath(workingDirectory.fsPath, sessionId);
		return { instructions: [createDebugModeHostInstructions(logPath)] };
	}
}
