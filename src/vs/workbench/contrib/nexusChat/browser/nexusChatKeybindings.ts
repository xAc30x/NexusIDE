/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ChatContextKeys } from '../../chat/common/actions/chatContextKeys.js';

/** Same id as upstream `CHAT_OPEN_ACTION_ID` — keep as a string to avoid pulling chatActions. */
export const NEXUS_OPEN_CHAT_COMMAND_ID = 'workbench.action.chat.open';

/**
 * Cursor uses Ctrl/Cmd+L to open (or focus) the AI chat pane from anywhere,
 * including while an editor has text focus. Upstream Code-OSS binds that chord
 * to Expand Line Selection (editor) and, inside a chat session, to New Chat.
 *
 * Register Open Chat on the same chord at a weight above both so NexusIDE
 * matches Cursor without rewriting upstream action metadata.
 */
export const NEXUS_OPEN_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyL;

/** Above WorkbenchContrib (+1 New Chat) and EditorCore (Expand Line Selection). */
export const NEXUS_OPEN_CHAT_KEYBINDING_WEIGHT = KeybindingWeight.WorkbenchContrib + 50;

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_OPEN_CHAT_COMMAND_ID,
	weight: NEXUS_OPEN_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_OPEN_CHAT_KEYBINDING,
	when: ChatContextKeys.enabled,
});
