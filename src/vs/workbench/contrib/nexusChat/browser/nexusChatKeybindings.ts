/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import { Context as SuggestContext } from '../../../../editor/contrib/suggest/browser/suggest.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { AuxiliaryBarVisibleContext, EditorAreaFocusContext, IsAuxiliaryWindowContext, IsSessionsWindowContext } from '../../../common/contextkeys.js';
import { AGENTS_VOICE_ENABLED } from '../../agentsVoice/common/agentsVoice.js';
import { ChatContextKeys } from '../../chat/common/actions/chatContextKeys.js';
import { hasUndecidedChatEditingResourceContextKey } from '../../chat/common/editing/chatEditingService.js';
import { SessionHasMultipleOpenChatsContext } from '../../sessions/common/contextkeys.js';

/** Same id as upstream `CHAT_OPEN_ACTION_ID` — keep as a string to avoid pulling chatActions. */
export const NEXUS_OPEN_CHAT_COMMAND_ID = 'workbench.action.chat.open';

/**
 * Same id as `getOpenChatActionIdForMode(ChatMode.Agent)` — Open Chat (Agent).
 * Builtin Agent's name is the kind `agent`, so the registered command is
 * `workbench.action.chat.openagent`. Cursor's Ctrl/Cmd+I opens Composer /
 * Agent; NexusIDE maps it here.
 */
export const NEXUS_OPEN_AGENT_COMMAND_ID = 'workbench.action.chat.openagent';

/** Same id as upstream Add Selection to Chat. */
export const NEXUS_ATTACH_SELECTION_COMMAND_ID = 'workbench.action.chat.attachSelection';

/** Same id as upstream New Chat (`ACTION_ID_NEW_CHAT`). */
export const NEXUS_NEW_CHAT_COMMAND_ID = 'workbench.action.chat.newChat';

/** Same id as upstream Switch to Next Model. */
export const NEXUS_SWITCH_MODEL_COMMAND_ID = 'workbench.action.chat.switchToNextModel';

/** Same id as upstream Cancel chat request (`CancelChatActionId`). */
export const NEXUS_CANCEL_CHAT_COMMAND_ID = 'workbench.action.chat.cancel';

/** Same id as upstream Undo All Edits (`chatEditing.discardAllFiles`). */
export const NEXUS_REJECT_ALL_EDITS_COMMAND_ID = 'chatEditing.discardAllFiles';

/** Same id as upstream Keep All Edits (`chatEditing.acceptAllFiles`). */
export const NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID = 'chatEditing.acceptAllFiles';

/** Same id as upstream Go to Previous Chat (Agents window chat tabs). */
export const NEXUS_PREVIOUS_CHAT_COMMAND_ID = 'sessions.chatCompositeBar.navigatePreviousChat';

/** Same id as upstream Go to Next Chat (Agents window chat tabs). */
export const NEXUS_NEXT_CHAT_COMMAND_ID = 'sessions.chatCompositeBar.navigateNextChat';

/** Same id as upstream Toggle Agent Sessions Sidebar (stacked ↔ side-by-side). */
export const NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID = 'agentSessions.toggleAgentSessionsSidebar';

/** Same id as upstream Open Agent Picker (Mode Menu). */
export const NEXUS_MODE_MENU_COMMAND_ID = 'workbench.action.chat.openModePicker';

/** Same id as upstream Chat Settings (`openFeatureSettings`). */
export const NEXUS_CHAT_SETTINGS_COMMAND_ID = 'workbench.action.chat.openFeatureSettings';

/** Same id as upstream Dictate (Speech to Text) toggle. */
export const NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID = 'workbench.action.chat.toggleSpeechToText';

/** Same id as upstream New Chat Editor (`ACTION_ID_OPEN_CHAT`) — Cursor "New chat tab". */
export const NEXUS_NEW_CHAT_TAB_COMMAND_ID = 'workbench.action.openChat';

/** Same id as upstream Close Active Editor — Cursor "Close chat" for a chat editor tab. */
export const NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID = 'workbench.action.closeActiveEditor';

/** Same id as upstream Hide Secondary Side Bar — Cursor "Close chat" when the panel chat input has focus. */
export const NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID = 'workbench.action.closeAuxiliaryBar';

/** Same id as upstream Focus Chat List — Cursor Escape "Unfocus field" from the chat input. */
export const NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID = 'chat.action.focus';

/**
 * Cursor uses Ctrl/Cmd+L to open (or focus) the AI chat pane, including while
 * an editor has text focus. Upstream Code-OSS binds that chord to Expand Line
 * Selection (editor) and, inside a chat session, to New Chat.
 *
 * Register Open Chat on the same chord at a weight above Expand Line Selection,
 * outside a chat session only, so upstream New Chat keeps Ctrl/Cmd+L inside the
 * chat (DEV-14). Expand Line Selection stays in the Command Palette.
 */
export const NEXUS_OPEN_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyL;

/**
 * Cursor uses Ctrl/Cmd+I for Composer / Agent. Upstream binds that chord to
 * Inline Chat (editor) and to voice / dictation when focus is already in the
 * chat input. Leave the chat-input chord alone; elsewhere Open Agent wins.
 */
export const NEXUS_OPEN_AGENT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyI;

/**
 * Cursor uses Ctrl/Cmd+Shift+L to add the editor selection (or current line) to
 * chat. Upstream binds that chord to Select All Occurrences at EditorContrib
 * weight; win with a higher weight while the editor has text focus.
 */
export const NEXUS_ATTACH_SELECTION_KEYBINDING = KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyL;

/**
 * Cursor documents Ctrl/Cmd+R (alongside Ctrl/Cmd+N) for New Chat while a chat
 * session has focus. Upstream already binds Ctrl/Cmd+N; Ctrl/Cmd+R reloads the
 * window at WorkbenchContrib weight, so register New Chat on that chord when
 * inside a chat session (panel, not chat editor).
 */
export const NEXUS_NEW_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyR;

/**
 * Cursor documents Ctrl/Cmd+Alt+/ as Model toggle. Upstream Switch to Next Model
 * has no default chord; Open Model Picker uses Ctrl/Cmd+Alt+. Bind the next-model
 * action on Cursor's chord while a chat session has focus.
 */
export const NEXUS_SWITCH_MODEL_KEYBINDING = KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.Slash;

/**
 * Cursor documents Ctrl/Cmd+/ (General) as Loop between AI models. Same command as
 * the Alt chord; bind while a chat session has focus and the editor does not, so
 * Toggle Line Comment keeps Ctrl/Cmd+/ in the editor.
 */
export const NEXUS_MODEL_LOOP_KEYBINDING = KeyMod.CtrlCmd | KeyCode.Slash;

/**
 * Cursor documents Ctrl/Cmd+Shift+Backspace to cancel generation and to reject
 * pending edits. Upstream Cancel uses Escape / Alt+Backspace; discard-all uses
 * Ctrl/Cmd+Backspace with an empty input. Bind Cursor's chord for both contexts.
 */
export const NEXUS_CANCEL_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Backspace;

/** Same chord as {@link NEXUS_CANCEL_CHAT_KEYBINDING}; reject-all when edits are pending. */
export const NEXUS_REJECT_ALL_EDITS_KEYBINDING = NEXUS_CANCEL_CHAT_KEYBINDING;

/**
 * Cursor documents Ctrl/Cmd+Enter to accept all suggested changes. Upstream Keep
 * All already uses that chord only while the chat input has focus. Bind it for
 * the whole chat session so review focus outside the input still matches Cursor;
 * without undecided edits the chord stays free for submit / codebase send.
 */
export const NEXUS_ACCEPT_ALL_EDITS_KEYBINDING = KeyMod.CtrlCmd | KeyCode.Enter;

/**
 * Cursor documents Ctrl/Cmd+[ and Ctrl/Cmd+] for Previous / Next chat. Upstream
 * Agents window uses those actions on Ctrl/Cmd+Shift+[ / ]; bind Cursor's chords
 * while multiple chats are open and the editor area is not focused, so indent /
 * outdent keep the brackets in the editor.
 */
export const NEXUS_PREVIOUS_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.BracketLeft;
export const NEXUS_NEXT_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.BracketRight;

/**
 * Cursor documents Ctrl/Cmd+E as Toggle Agent layout. Upstream toggles the chat
 * sessions sidebar (stacked ↔ side-by-side) with no default chord. Bind it while
 * a chat session has focus and the dedicated Agents view is not already active.
 */
export const NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyE;

/**
 * Cursor documents Ctrl/Cmd+. as Mode Menu. Upstream Open Agent Picker already
 * uses that chord only while the chat input has focus. Bind it for the whole
 * chat session so review focus outside the input still opens the mode picker.
 */
export const NEXUS_MODE_MENU_KEYBINDING = KeyMod.CtrlCmd | KeyCode.Period;

/**
 * Cursor documents Ctrl/Cmd+Shift+J as Cursor settings. Upstream Chat Settings
 * has no default chord; search uses the same keys only while search is focused.
 * Bind Chat Settings globally when AI chat is enabled so the Cursor chord opens
 * the chat feature settings page.
 */
export const NEXUS_CHAT_SETTINGS_KEYBINDING = KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyJ;

/**
 * Cursor documents Ctrl/Cmd+Shift+Space as Toggle Voice Mode. Upstream Voice Mode
 * already owns that chord when entitled. When Voice Mode is unavailable, bind the
 * same chord to Dictate (speech-to-text) while a chat session has focus so NexusIDE
 * still matches Cursor's shortcut; leave Trigger Parameter Hints outside chat.
 */
export const NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING = KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Space;

/**
 * Cursor documents Ctrl/Cmd+T as New chat tab. Upstream Agents window already binds
 * that chord to New Nested Session; Go to Symbol in Workspace owns it elsewhere.
 * Bind New Chat Editor while a main-window chat session has focus so the Cursor
 * chord opens a chat editor tab without stealing the Agents-window or symbol jump.
 */
export const NEXUS_NEW_CHAT_TAB_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyT;

/**
 * Cursor documents Ctrl/Cmd+W as Close chat. Upstream Agents window / Agents chat
 * part already close a chat tab on that chord. Bind Close Active Editor while a
 * chat editor has focus, and Hide Secondary Side Bar while the panel chat input
 * has focus in the main window, so Ctrl/Cmd+W does not close a background code
 * tab the way stock VS Code would.
 */
export const NEXUS_CLOSE_CHAT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyW;

/**
 * Cursor documents Escape as Unfocus field in the chat input. Upstream Cancel
 * Edit already owns Escape while editing a request. Bind Focus Chat List on
 * Escape while the input has focus and no suggest / hover / find / edit overlay
 * is open, so the chord leaves the input without cancelling a running request.
 */
export const NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING = KeyCode.Escape;

/** Above WorkbenchContrib (Inline Chat / New Chat / speech) and EditorCore. */
export const NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT = KeybindingWeight.WorkbenchContrib + 50;

export const NEXUS_OPEN_CHAT_KEYBINDING_WEIGHT = NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT;

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_OPEN_CHAT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_OPEN_CHAT_KEYBINDING,
	when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession.negate()),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_OPEN_AGENT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_OPEN_AGENT_KEYBINDING,
	when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatInput.negate()),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_ATTACH_SELECTION_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_ATTACH_SELECTION_KEYBINDING,
	when: ContextKeyExpr.and(ChatContextKeys.enabled, EditorContextKeys.editorTextFocus),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_NEW_CHAT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_NEW_CHAT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatSession,
		ChatContextKeys.inChatEditor.negate(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_SWITCH_MODEL_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_SWITCH_MODEL_KEYBINDING,
	when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_SWITCH_MODEL_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_MODEL_LOOP_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatSession,
		EditorContextKeys.editorTextFocus.negate(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_CANCEL_CHAT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_CANCEL_CHAT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ContextKeyExpr.or(ChatContextKeys.hasActiveRequest, ChatContextKeys.transcriptProgressActive),
		ChatContextKeys.remoteJobCreating.negate(),
	),
});

// Same chord as Cancel: when no request is running but undecided edits remain,
KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_REJECT_ALL_EDITS_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_REJECT_ALL_EDITS_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		hasUndecidedChatEditingResourceContextKey,
		ChatContextKeys.hasActiveRequest.negate(),
		ChatContextKeys.transcriptProgressActive.negate(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_ACCEPT_ALL_EDITS_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		hasUndecidedChatEditingResourceContextKey,
		ChatContextKeys.inChatSession,
	),
});

const nexusPreviousNextChatWhen = ContextKeyExpr.and(
	IsSessionsWindowContext,
	IsAuxiliaryWindowContext.toNegated(),
	EditorAreaFocusContext.toNegated(),
	SessionHasMultipleOpenChatsContext,
);

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_PREVIOUS_CHAT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_PREVIOUS_CHAT_KEYBINDING,
	when: nexusPreviousNextChatWhen,
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_NEXT_CHAT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_NEXT_CHAT_KEYBINDING,
	when: nexusPreviousNextChatWhen,
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatSession,
		ChatContextKeys.agentsViewActive.negate(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_MODE_MENU_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_MODE_MENU_KEYBINDING,
	when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_CHAT_SETTINGS_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_CHAT_SETTINGS_KEYBINDING,
	when: ChatContextKeys.enabled,
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatSession,
		AGENTS_VOICE_ENABLED.negate(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_NEW_CHAT_TAB_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_NEW_CHAT_TAB_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatSession,
		IsSessionsWindowContext.toNegated(),
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_CLOSE_CHAT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatEditor,
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID,
	weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	primary: NEXUS_CLOSE_CHAT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatInput,
		ChatContextKeys.inChatEditor.negate(),
		IsSessionsWindowContext.toNegated(),
		// Leave Agents chat-part Ctrl/Cmd+W (WorkbenchContrib+1) alone; that context
		// is registered as `inAgentsChatPart` beside the editor area.
		ContextKeyExpr.has('inAgentsChatPart').negate(),
		AuxiliaryBarVisibleContext,
	),
});

KeybindingsRegistry.registerKeybindingRule({
	id: NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID,
	// Below Cancel Edit (EditorContrib - 5) and suggest/hover Escape handlers.
	weight: KeybindingWeight.EditorContrib - 10,
	primary: NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING,
	when: ContextKeyExpr.and(
		ChatContextKeys.enabled,
		ChatContextKeys.inChatInput,
		ChatContextKeys.currentlyEditing.negate(),
		ChatContextKeys.currentlyEditingInput.negate(),
		ChatContextKeys.findWidgetVisible.negate(),
		SuggestContext.Visible.negate(),
		EditorContextKeys.hoverVisible.negate(),
	),
});
