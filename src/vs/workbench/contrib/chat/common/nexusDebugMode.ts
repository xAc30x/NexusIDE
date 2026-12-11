/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatMode } from './chatModes.js';
import type { NexusPersistedChatMode } from '../../../../platform/agentHost/common/meta/nexusChatModeMeta.js';

/**
 * Session `_meta` value to write when the main-window mode picker moves to or
 * from Debug. Selecting Debug marks the session; leaving Debug clears the mark.
 * Other changes leave the mark alone so opening an Agent chat does not clear a
 * Debug session that is still being restored.
 *
 * Returns `'debug'` to set, `null` to clear, and `undefined` for no write.
 */
export function nexusChatModeForChatModeChange(previousModeId: string | undefined, nextModeId: string): NexusPersistedChatMode | null | undefined {
	if (nextModeId === ChatMode.Debug.id) {
		return previousModeId === ChatMode.Debug.id ? undefined : 'debug';
	}
	if (previousModeId === ChatMode.Debug.id) {
		return null;
	}
	return undefined;
}
