/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ACTION_START, CTX_ASK_IN_CHAT_ENABLED, CTX_INLINE_CHAT_FILE_BELONGS_TO_CHAT, CTX_INLINE_CHAT_POSSIBLE, CTX_INLINE_CHAT_V2_ENABLED } from '../../inlineChat/common/inlineChat.js';

// NexusIDE opens the built-in inline chat (Ctrl+I) with Ctrl+K too, like
// Cursor. Ctrl+K is the first key of many two-key shortcuts (Ctrl+K Ctrl+C
// and so on), so this binding is limited to typing in a file where inline
// chat can actually start. Everywhere else those two-key shortcuts behave as
// before, and they stay reachable from the Command Palette.

export const NEXUS_INLINE_EDIT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyK;

/**
 * Same conditions as the built-in Ctrl+I binding in
 * inlineChat/browser/inlineChatActions.ts, but requiring the editor text to
 * have focus (not only the editor or one of its widgets).
 */
export const NEXUS_INLINE_EDIT_WHEN = ContextKeyExpr.and(
	EditorContextKeys.editorTextFocus,
	CTX_INLINE_CHAT_V2_ENABLED,
	CTX_INLINE_CHAT_POSSIBLE,
	EditorContextKeys.writable,
	EditorContextKeys.editorSimpleInput.negate(),
	ContextKeyExpr.or(CTX_INLINE_CHAT_FILE_BELONGS_TO_CHAT.negate(), CTX_ASK_IN_CHAT_ENABLED.negate())
);

/**
 * The resolver picks the last matching binding in weight order, so this
 * weight must be above every default Ctrl+K two-key shortcut, including
 * those contributed by extensions. A user's own keybindings.json still wins.
 */
export const NEXUS_INLINE_EDIT_WEIGHT = KeybindingWeight.ExternalExtension + 1;

KeybindingsRegistry.registerKeybindingRule({
	id: ACTION_START,
	primary: NEXUS_INLINE_EDIT_KEYBINDING,
	when: NEXUS_INLINE_EDIT_WHEN,
	weight: NEXUS_INLINE_EDIT_WEIGHT,
});
