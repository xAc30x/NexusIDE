/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { decodeKeybinding } from '../../../../../base/common/keybindings.js';
import { OS } from '../../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ContextKeyExpr, IContext } from '../../../../../platform/contextkey/common/contextkey.js';
import { KeybindingResolver, ResultKind } from '../../../../../platform/keybinding/common/keybindingResolver.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '../../../../../platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../../../platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { AuxiliaryBarVisibleContext, EditorAreaFocusContext, IsAuxiliaryWindowContext, IsSessionsWindowContext } from '../../../../common/contextkeys.js';
import { AGENTS_VOICE_ENABLED } from '../../../agentsVoice/common/agentsVoice.js';
import { ChatContextKeys } from '../../../chat/common/actions/chatContextKeys.js';
import { getOpenChatActionIdForMode, ModeOpenChatGlobalAction } from '../../../chat/browser/actions/chatActions.js';
import { ChatMode } from '../../../chat/common/chatModes.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { hasUndecidedChatEditingResourceContextKey } from '../../../chat/common/editing/chatEditingService.js';
import { SessionHasMultipleOpenChatsContext } from '../../../sessions/common/contextkeys.js';
import {
	NEXUS_ATTACH_SELECTION_COMMAND_ID,
	NEXUS_ATTACH_SELECTION_KEYBINDING,
	NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
	NEXUS_NEW_CHAT_COMMAND_ID,
	NEXUS_NEW_CHAT_KEYBINDING,
	NEXUS_NEXT_CHAT_COMMAND_ID,
	NEXUS_NEXT_CHAT_KEYBINDING,
	NEXUS_OPEN_AGENT_COMMAND_ID,
	NEXUS_OPEN_AGENT_KEYBINDING,
	NEXUS_OPEN_CHAT_COMMAND_ID,
	NEXUS_OPEN_CHAT_KEYBINDING,
	NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID,
	NEXUS_ACCEPT_ALL_EDITS_KEYBINDING,
	NEXUS_CANCEL_CHAT_COMMAND_ID,
	NEXUS_CANCEL_CHAT_KEYBINDING,
	NEXUS_PREVIOUS_CHAT_COMMAND_ID,
	NEXUS_PREVIOUS_CHAT_KEYBINDING,
	NEXUS_REJECT_ALL_EDITS_COMMAND_ID,
	NEXUS_REJECT_ALL_EDITS_KEYBINDING,
	NEXUS_SWITCH_MODEL_COMMAND_ID,
	NEXUS_SWITCH_MODEL_KEYBINDING,
	NEXUS_MODEL_LOOP_KEYBINDING,
	NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID,
	NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING,
	NEXUS_MODE_MENU_COMMAND_ID,
	NEXUS_MODE_MENU_KEYBINDING,
	NEXUS_CHAT_SETTINGS_COMMAND_ID,
	NEXUS_CHAT_SETTINGS_KEYBINDING,
	NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID,
	NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING,
	NEXUS_NEW_CHAT_TAB_COMMAND_ID,
	NEXUS_NEW_CHAT_TAB_KEYBINDING,
	NEXUS_CLOSE_CHAT_KEYBINDING,
	NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID,
	NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID,
	NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID,
	NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING,
} from '../../browser/nexusChatKeybindings.js';
suite('NexusChatKeybindings', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function context(values: Record<string, unknown>): IContext {
		return { getValue: <T>(key: string) => values[key] as T };
	}

	function dispatch(keybinding: number): string {
		const decoded = decodeKeybinding(keybinding, OS);
		assert.ok(decoded);
		return USLayoutResolvedKeybinding.getDispatchStr(decoded.chords[0] as Parameters<typeof USLayoutResolvedKeybinding.getDispatchStr>[0])!;
	}

	const previousNextChatWhen = ContextKeyExpr.and(
		IsSessionsWindowContext,
		IsAuxiliaryWindowContext.toNegated(),
		EditorAreaFocusContext.toNegated(),
		SessionHasMultipleOpenChatsContext,
	);

	function resolver(extra: { expandLine?: boolean; newChat?: boolean; inlineChat?: boolean; dictation?: boolean; selectHighlights?: boolean; reloadWindow?: boolean; submitWithCodebase?: boolean; outdent?: boolean; findWithSelection?: boolean; quickFix?: boolean; commentLine?: boolean; toggleQueryDetails?: boolean; parameterHints?: boolean; voiceMode?: boolean; showAllSymbols?: boolean; addChatToSession?: boolean; closeActiveEditor?: boolean; closeAgentsChatPart?: boolean; cancelEdit?: boolean; suggestWidget?: boolean } = {}): KeybindingResolver {
		// Importing nexusChatKeybindings registers the rules. Re-register under the same
		// ids/weights so the suite stays hermetic if load order differs.
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_OPEN_CHAT_COMMAND_ID,
			primary: NEXUS_OPEN_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession.negate()),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_OPEN_AGENT_COMMAND_ID,
			primary: NEXUS_OPEN_AGENT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatInput.negate()),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_ATTACH_SELECTION_COMMAND_ID,
			primary: NEXUS_ATTACH_SELECTION_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.has('editorTextFocus')),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_NEW_CHAT_COMMAND_ID,
			primary: NEXUS_NEW_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatSession,
				ChatContextKeys.inChatEditor.negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_SWITCH_MODEL_COMMAND_ID,
			primary: NEXUS_SWITCH_MODEL_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_SWITCH_MODEL_COMMAND_ID,
			primary: NEXUS_MODEL_LOOP_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatSession,
				ContextKeyExpr.has('editorTextFocus').negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_CANCEL_CHAT_COMMAND_ID,
			primary: NEXUS_CANCEL_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ContextKeyExpr.or(ChatContextKeys.hasActiveRequest, ChatContextKeys.transcriptProgressActive),
				ChatContextKeys.remoteJobCreating.negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_REJECT_ALL_EDITS_COMMAND_ID,
			primary: NEXUS_REJECT_ALL_EDITS_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				hasUndecidedChatEditingResourceContextKey,
				ChatContextKeys.hasActiveRequest.negate(),
				ChatContextKeys.transcriptProgressActive.negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID,
			primary: NEXUS_ACCEPT_ALL_EDITS_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				hasUndecidedChatEditingResourceContextKey,
				ChatContextKeys.inChatSession,
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_PREVIOUS_CHAT_COMMAND_ID,
			primary: NEXUS_PREVIOUS_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: previousNextChatWhen,
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_NEXT_CHAT_COMMAND_ID,
			primary: NEXUS_NEXT_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: previousNextChatWhen,
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID,
			primary: NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatSession,
				ChatContextKeys.agentsViewActive.negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_MODE_MENU_COMMAND_ID,
			primary: NEXUS_MODE_MENU_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.inChatSession),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_CHAT_SETTINGS_COMMAND_ID,
			primary: NEXUS_CHAT_SETTINGS_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ChatContextKeys.enabled,
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID,
			primary: NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatSession,
				AGENTS_VOICE_ENABLED.negate(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_NEW_CHAT_TAB_COMMAND_ID,
			primary: NEXUS_NEW_CHAT_TAB_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatSession,
				IsSessionsWindowContext.toNegated(),
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID,
			primary: NEXUS_CLOSE_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatEditor,
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID,
			primary: NEXUS_CLOSE_CHAT_KEYBINDING,
			weight: NEXUS_CURSOR_CHAT_KEYBINDING_WEIGHT,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatInput,
				ChatContextKeys.inChatEditor.negate(),
				IsSessionsWindowContext.toNegated(),
				ContextKeyExpr.has('inAgentsChatPart').negate(),
				AuxiliaryBarVisibleContext,
			),
		}));
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID,
			primary: NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING,
			weight: KeybindingWeight.EditorContrib - 10,
			when: ContextKeyExpr.and(
				ChatContextKeys.enabled,
				ChatContextKeys.inChatInput,
				ChatContextKeys.currentlyEditing.negate(),
				ChatContextKeys.currentlyEditingInput.negate(),
				ChatContextKeys.findWidgetVisible.negate(),
				ContextKeyExpr.has('suggestWidgetVisible').negate(),
				ContextKeyExpr.has('editorHoverVisible').negate(),
			),
		}));
		if (extra.expandLine) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'expandLineSelection',
				primary: KeyMod.CtrlCmd | KeyCode.KeyL,
				weight: KeybindingWeight.EditorCore,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.newChat) {
			// Mirrors upstream New Chat's Ctrl/Cmd+L secondary in chatNewActions.ts.
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.chat.newChat',
				primary: KeyMod.CtrlCmd | KeyCode.KeyL,
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(ContextKeyExpr.has('inChat'), ContextKeyExpr.has('inChatEditor').negate()),
			}));
		}
		if (extra.inlineChat) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'inlineChat.start',
				primary: KeyMod.CtrlCmd | KeyCode.KeyI,
				weight: KeybindingWeight.WorkbenchContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.dictation) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.chat.toggleSpeechToText',
				primary: KeyMod.CtrlCmd | KeyCode.KeyI,
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.has('inChatInput'),
			}));
		}
		if (extra.selectHighlights) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'editor.action.selectHighlights',
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyL,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorFocus'),
			}));
		}
		if (extra.reloadWindow) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.reloadWindow',
				primary: KeyMod.CtrlCmd | KeyCode.KeyR,
				weight: KeybindingWeight.WorkbenchContrib,
			}));
		}
		if (extra.submitWithCodebase) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.chat.submitWithCodebase',
				primary: KeyMod.CtrlCmd | KeyCode.Enter,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('inChatInput'),
			}));
		}
		if (extra.outdent) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'editor.action.outdentLines',
				primary: KeyMod.CtrlCmd | KeyCode.BracketLeft,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.findWithSelection) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'actions.findWithSelection',
				primary: KeyMod.CtrlCmd | KeyCode.KeyE,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.quickFix) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'editor.action.quickFix',
				primary: KeyMod.CtrlCmd | KeyCode.Period,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.commentLine) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'editor.action.commentLine',
				primary: KeyMod.CtrlCmd | KeyCode.Slash,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.toggleQueryDetails) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.search.toggleQueryDetails',
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyJ,
				weight: KeybindingWeight.WorkbenchContrib,
				when: ContextKeyExpr.has('searchViewletFocus'),
			}));
		}
		if (extra.parameterHints) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'editor.action.triggerParameterHints',
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Space,
				weight: KeybindingWeight.EditorContrib,
				when: ContextKeyExpr.has('editorTextFocus'),
			}));
		}
		if (extra.voiceMode) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'agentsVoice.startVoiceInChat',
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Space,
				weight: KeybindingWeight.WorkbenchContrib,
				when: ContextKeyExpr.and(
					AGENTS_VOICE_ENABLED,
					ChatContextKeys.inChatInput,
				),
			}));
		}
		if (extra.showAllSymbols) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.showAllSymbols',
				primary: KeyMod.CtrlCmd | KeyCode.KeyT,
				weight: KeybindingWeight.WorkbenchContrib,
			}));
		}
		if (extra.addChatToSession) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'sessions.chatCompositeBar.addChat',
				primary: KeyMod.CtrlCmd | KeyCode.KeyT,
				weight: KeybindingWeight.SessionsContrib + 10,
				when: ContextKeyExpr.and(
					IsSessionsWindowContext,
					EditorAreaFocusContext.toNegated(),
				),
			}));
		}
		if (extra.closeActiveEditor) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.closeActiveEditor',
				primary: KeyMod.CtrlCmd | KeyCode.KeyW,
				weight: KeybindingWeight.WorkbenchContrib,
			}));
		}
		if (extra.closeAgentsChatPart) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.agentsView.closeChat',
				primary: KeyMod.CtrlCmd | KeyCode.KeyW,
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.and(
					ChatContextKeys.enabled,
					ContextKeyExpr.has('inAgentsChatPart'),
				),
			}));
		}
		if (extra.cancelEdit) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.edit.chat.cancel',
				primary: KeyCode.Escape,
				weight: KeybindingWeight.EditorContrib - 5,
				when: ContextKeyExpr.and(
					ChatContextKeys.inChatInput,
					ChatContextKeys.currentlyEditing,
				),
			}));
		}
		if (extra.suggestWidget) {
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'hideSuggestWidget',
				primary: KeyCode.Escape,
				weight: KeybindingWeight.EditorContrib + 50,
				when: ContextKeyExpr.has('suggestWidgetVisible'),
			}));
		}
		const commands = new Set([
			NEXUS_OPEN_CHAT_COMMAND_ID,
			NEXUS_OPEN_AGENT_COMMAND_ID,
			NEXUS_ATTACH_SELECTION_COMMAND_ID,
			NEXUS_NEW_CHAT_COMMAND_ID,
			NEXUS_SWITCH_MODEL_COMMAND_ID,
			NEXUS_CANCEL_CHAT_COMMAND_ID,
			NEXUS_REJECT_ALL_EDITS_COMMAND_ID,
			NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID,
			NEXUS_PREVIOUS_CHAT_COMMAND_ID,
			NEXUS_NEXT_CHAT_COMMAND_ID,
			NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID,
			NEXUS_MODE_MENU_COMMAND_ID,
			NEXUS_CHAT_SETTINGS_COMMAND_ID,
			NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID,
			NEXUS_NEW_CHAT_TAB_COMMAND_ID,
			NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID,
			NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID,
			NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID,
			'expandLineSelection',
			'workbench.action.chat.newChat',
			'inlineChat.start',
			'workbench.action.chat.toggleSpeechToText',
			'editor.action.selectHighlights',
			'workbench.action.reloadWindow',
			'workbench.action.chat.submitWithCodebase',
			'editor.action.outdentLines',
			'actions.findWithSelection',
			'editor.action.quickFix',
			'editor.action.commentLine',
			'workbench.action.search.toggleQueryDetails',
			'editor.action.triggerParameterHints',
			'agentsVoice.startVoiceInChat',
			'workbench.action.showAllSymbols',
			'sessions.chatCompositeBar.addChat',
			'workbench.action.closeActiveEditor',
			'workbench.action.agentsView.closeChat',
			'workbench.edit.chat.cancel',
			'hideSuggestWidget',
		]);
		const items = KeybindingsRegistry.getDefaultKeybindings()
			.filter(item => item.command !== null && commands.has(item.command))
			.map(item => new ResolvedKeybindingItem(
				item.keybinding ? USLayoutResolvedKeybinding.resolveKeybinding(item.keybinding, OS)[0] : undefined,
				item.command, item.commandArgs, item.when ?? undefined, true, null, false
			));
		return new KeybindingResolver(items, [], () => { });
	}

	test('Ctrl/Cmd+L opens chat when AI chat is enabled', () => {
		const result = resolver().resolve(context({ [ChatContextKeys.enabled.key]: true }), [], dispatch(NEXUS_OPEN_CHAT_KEYBINDING));
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_OPEN_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+L does not open chat when AI chat is disabled', () => {
		const result = resolver().resolve(context({ [ChatContextKeys.enabled.key]: false }), [], dispatch(NEXUS_OPEN_CHAT_KEYBINDING));
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_OPEN_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+L beats Expand Line Selection while the editor has text focus', () => {
		const result = resolver({ expandLine: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, editorTextFocus: true }),
			[],
			dispatch(NEXUS_OPEN_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_OPEN_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+L leaves upstream New Chat in place inside a chat session', () => {
		const result = resolver({ newChat: true }).resolve(
			// ChatContextKeys.inChatSession is keyed as `inChat`.
			context({ [ChatContextKeys.enabled.key]: true, inChat: true }),
			[],
			dispatch(NEXUS_OPEN_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.chat.newChat');
	});

	test('Ctrl/Cmd+L does not open chat inside a chat session', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: true }),
			[],
			dispatch(NEXUS_OPEN_CHAT_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_OPEN_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+I binds the registered Open Chat (Agent) command', () => {
		const registeredId = getOpenChatActionIdForMode(ChatMode.Agent);
		assert.strictEqual(NEXUS_OPEN_AGENT_COMMAND_ID, registeredId);
		assert.strictEqual(registeredId, 'workbench.action.chat.openagent');
		const disposable = registerAction2(class extends ModeOpenChatGlobalAction {
			constructor() {
				super(ChatMode.Agent);
			}
		});
		store.add(disposable);
		assert.ok(CommandsRegistry.getCommand(NEXUS_OPEN_AGENT_COMMAND_ID), 'Ctrl/Cmd+I must bind a command that is actually registered');
		assert.strictEqual(CommandsRegistry.getCommand('workbench.action.chat.openAgent'), undefined);
	});

	test('Ctrl/Cmd+I opens Agent when AI chat is enabled and focus is not in the chat input', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChatInput: false }),
			[],
			dispatch(NEXUS_OPEN_AGENT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_OPEN_AGENT_COMMAND_ID);
	});

	test('Ctrl/Cmd+I beats Inline Chat while the editor has text focus', () => {
		const result = resolver({ inlineChat: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChatInput: false, editorTextFocus: true }),
			[],
			dispatch(NEXUS_OPEN_AGENT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_OPEN_AGENT_COMMAND_ID);
	});

	test('Ctrl/Cmd+I leaves the chat-input chord for dictation', () => {
		const result = resolver({ dictation: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChatInput: true }),
			[],
			dispatch(NEXUS_OPEN_AGENT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.chat.toggleSpeechToText');
	});

	test('Ctrl/Cmd+Shift+L attaches the selection to chat while the editor has text focus', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, editorTextFocus: true }),
			[],
			dispatch(NEXUS_ATTACH_SELECTION_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_ATTACH_SELECTION_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+L beats Select All Occurrences while the editor has text focus', () => {
		const result = resolver({ selectHighlights: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, editorTextFocus: true, editorFocus: true }),
			[],
			dispatch(NEXUS_ATTACH_SELECTION_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_ATTACH_SELECTION_COMMAND_ID);
	});

	test('Ctrl/Cmd+R starts a new chat inside a chat session', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: true, inChatEditor: false }),
			[],
			dispatch(NEXUS_NEW_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_NEW_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+R beats Reload Window inside a chat session', () => {
		const result = resolver({ reloadWindow: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: true, inChatEditor: false }),
			[],
			dispatch(NEXUS_NEW_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_NEW_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+R does not start a new chat outside a chat session', () => {
		const result = resolver({ reloadWindow: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: false }),
			[],
			dispatch(NEXUS_NEW_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.reloadWindow');
	});

	test('Ctrl/Cmd+Alt+/ switches model inside a chat session', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: true }),
			[],
			dispatch(NEXUS_SWITCH_MODEL_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_SWITCH_MODEL_COMMAND_ID);
	});

	test('Ctrl/Cmd+Alt+/ does not switch model outside a chat session', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true, inChat: false }),
			[],
			dispatch(NEXUS_SWITCH_MODEL_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_SWITCH_MODEL_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Backspace cancels an active chat request', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[ChatContextKeys.hasActiveRequest.key]: true,
				[ChatContextKeys.remoteJobCreating.key]: false,
			}),
			[],
			dispatch(NEXUS_CANCEL_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CANCEL_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Backspace does not cancel when no request is active', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[ChatContextKeys.hasActiveRequest.key]: false,
				[ChatContextKeys.transcriptProgressActive.key]: false,
			}),
			[],
			dispatch(NEXUS_CANCEL_CHAT_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_CANCEL_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Backspace rejects all undecided edits when idle', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: true,
				[ChatContextKeys.hasActiveRequest.key]: false,
				[ChatContextKeys.transcriptProgressActive.key]: false,
			}),
			[],
			dispatch(NEXUS_REJECT_ALL_EDITS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_REJECT_ALL_EDITS_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Backspace prefers Cancel over reject-all while a request is active', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: true,
				[ChatContextKeys.hasActiveRequest.key]: true,
				[ChatContextKeys.remoteJobCreating.key]: false,
			}),
			[],
			dispatch(NEXUS_CANCEL_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CANCEL_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+Enter accepts all undecided edits inside a chat session', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: true,
				inChat: true,
				inChatInput: false,
			}),
			[],
			dispatch(NEXUS_ACCEPT_ALL_EDITS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID);
	});

	test('Ctrl/Cmd+Enter accepts all even when focus is in the chat input', () => {
		const result = resolver({ submitWithCodebase: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: true,
				inChat: true,
				inChatInput: true,
			}),
			[],
			dispatch(NEXUS_ACCEPT_ALL_EDITS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID);
	});

	test('Ctrl/Cmd+Enter leaves submit-with-codebase when there are no undecided edits', () => {
		const result = resolver({ submitWithCodebase: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: false,
				inChat: true,
				inChatInput: true,
			}),
			[],
			dispatch(NEXUS_ACCEPT_ALL_EDITS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.chat.submitWithCodebase');
	});

	test('Ctrl/Cmd+Enter does not accept all outside a chat session', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				[hasUndecidedChatEditingResourceContextKey.key]: true,
				inChat: false,
			}),
			[],
			dispatch(NEXUS_ACCEPT_ALL_EDITS_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_ACCEPT_ALL_EDITS_COMMAND_ID);
	});

	test('Ctrl/Cmd+[ goes to the previous chat in the Agents window', () => {
		const result = resolver().resolve(
			context({
				[IsSessionsWindowContext.key]: true,
				[IsAuxiliaryWindowContext.key]: false,
				[EditorAreaFocusContext.key]: false,
				[SessionHasMultipleOpenChatsContext.key]: true,
			}),
			[],
			dispatch(NEXUS_PREVIOUS_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_PREVIOUS_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+] goes to the next chat in the Agents window', () => {
		const result = resolver().resolve(
			context({
				[IsSessionsWindowContext.key]: true,
				[IsAuxiliaryWindowContext.key]: false,
				[EditorAreaFocusContext.key]: false,
				[SessionHasMultipleOpenChatsContext.key]: true,
			}),
			[],
			dispatch(NEXUS_NEXT_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_NEXT_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+[ leaves editor outdent when the editor area is focused', () => {
		const result = resolver({ outdent: true }).resolve(
			context({
				[IsSessionsWindowContext.key]: true,
				[IsAuxiliaryWindowContext.key]: false,
				[EditorAreaFocusContext.key]: true,
				[SessionHasMultipleOpenChatsContext.key]: true,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_PREVIOUS_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'editor.action.outdentLines');
	});

	test('Ctrl/Cmd+[ does not navigate chats outside the Agents window', () => {
		const result = resolver().resolve(
			context({
				[IsSessionsWindowContext.key]: false,
				[IsAuxiliaryWindowContext.key]: false,
				[EditorAreaFocusContext.key]: false,
				[SessionHasMultipleOpenChatsContext.key]: true,
			}),
			[],
			dispatch(NEXUS_PREVIOUS_CHAT_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_PREVIOUS_CHAT_COMMAND_ID);
	});

	test('Ctrl/Cmd+E toggles Agent layout inside a chat session', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				[ChatContextKeys.agentsViewActive.key]: false,
			}),
			[],
			dispatch(NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID);
	});

	test('Ctrl/Cmd+E beats Find with Selection inside a chat session', () => {
		const result = resolver({ findWithSelection: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				[ChatContextKeys.agentsViewActive.key]: false,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_TOGGLE_AGENT_LAYOUT_COMMAND_ID);
	});

	test('Ctrl/Cmd+E does not toggle Agent layout outside a chat session', () => {
		const result = resolver({ findWithSelection: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: false,
				[ChatContextKeys.agentsViewActive.key]: false,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_TOGGLE_AGENT_LAYOUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'actions.findWithSelection');
	});

	test('Ctrl/Cmd+. opens Mode Menu inside a chat session', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				inChatInput: false,
			}),
			[],
			dispatch(NEXUS_MODE_MENU_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_MODE_MENU_COMMAND_ID);
	});

	test('Ctrl/Cmd+. beats Quick Fix inside a chat session', () => {
		const result = resolver({ quickFix: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_MODE_MENU_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_MODE_MENU_COMMAND_ID);
	});

	test('Ctrl/Cmd+. leaves Quick Fix outside a chat session', () => {
		const result = resolver({ quickFix: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: false,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_MODE_MENU_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'editor.action.quickFix');
	});

	test('Ctrl/Cmd+/ loops AI models inside a chat session when the editor is not focused', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				editorTextFocus: false,
			}),
			[],
			dispatch(NEXUS_MODEL_LOOP_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_SWITCH_MODEL_COMMAND_ID);
	});

	test('Ctrl/Cmd+/ leaves Toggle Line Comment when the editor has text focus', () => {
		const result = resolver({ commentLine: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_MODEL_LOOP_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'editor.action.commentLine');
	});

	test('Ctrl/Cmd+/ does not loop models outside a chat session', () => {
		const result = resolver({ commentLine: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: false,
				editorTextFocus: false,
			}),
			[],
			dispatch(NEXUS_MODEL_LOOP_KEYBINDING),
		);
		assert.notStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : undefined, NEXUS_SWITCH_MODEL_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+J opens Chat Settings when AI chat is enabled', () => {
		const result = resolver().resolve(
			context({ [ChatContextKeys.enabled.key]: true }),
			[],
			dispatch(NEXUS_CHAT_SETTINGS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CHAT_SETTINGS_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+J beats search Toggle Query Details when AI chat is enabled', () => {
		const result = resolver({ toggleQueryDetails: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: true, searchViewletFocus: true }),
			[],
			dispatch(NEXUS_CHAT_SETTINGS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CHAT_SETTINGS_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+J does not open Chat Settings when AI chat is disabled', () => {
		const result = resolver({ toggleQueryDetails: true }).resolve(
			context({ [ChatContextKeys.enabled.key]: false, searchViewletFocus: true }),
			[],
			dispatch(NEXUS_CHAT_SETTINGS_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.search.toggleQueryDetails');
	});

	test('Ctrl/Cmd+Shift+Space toggles dictation inside a chat session when Voice Mode is unavailable', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				'config.agents.voice.enabled': false,
			}),
			[],
			dispatch(NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Space beats Trigger Parameter Hints inside a chat session', () => {
		const result = resolver({ parameterHints: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				editorTextFocus: true,
				'config.agents.voice.enabled': false,
			}),
			[],
			dispatch(NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_TOGGLE_SPEECH_TO_TEXT_COMMAND_ID);
	});

	test('Ctrl/Cmd+Shift+Space leaves Voice Mode when entitled Voice Mode is enabled', () => {
		const result = resolver({ voiceMode: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				inChatInput: true,
				'config.agents.voice.enabled': true,
				agentsVoiceEntitled: true,
			}),
			[],
			dispatch(NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'agentsVoice.startVoiceInChat');
	});

	test('Ctrl/Cmd+Shift+Space leaves Trigger Parameter Hints outside a chat session', () => {
		const result = resolver({ parameterHints: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: false,
				editorTextFocus: true,
			}),
			[],
			dispatch(NEXUS_TOGGLE_SPEECH_TO_TEXT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'editor.action.triggerParameterHints');
	});

	test('Ctrl/Cmd+T opens a New Chat Editor tab inside a main-window chat session', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
			}),
			[],
			dispatch(NEXUS_NEW_CHAT_TAB_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_NEW_CHAT_TAB_COMMAND_ID);
	});

	test('Ctrl/Cmd+T beats Go to Symbol in Workspace inside a main-window chat session', () => {
		const result = resolver({ showAllSymbols: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
			}),
			[],
			dispatch(NEXUS_NEW_CHAT_TAB_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_NEW_CHAT_TAB_COMMAND_ID);
	});

	test('Ctrl/Cmd+T leaves New Nested Session in the Agents window', () => {
		const result = resolver({ addChatToSession: true, showAllSymbols: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: true,
				[IsSessionsWindowContext.key]: true,
			}),
			[],
			dispatch(NEXUS_NEW_CHAT_TAB_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'sessions.chatCompositeBar.addChat');
	});

	test('Ctrl/Cmd+T leaves Go to Symbol in Workspace outside a chat session', () => {
		const result = resolver({ showAllSymbols: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChat: false,
			}),
			[],
			dispatch(NEXUS_NEW_CHAT_TAB_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.showAllSymbols');
	});

	test('Ctrl/Cmd+W closes a chat editor tab', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatEditor: true,
			}),
			[],
			dispatch(NEXUS_CLOSE_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CLOSE_CHAT_EDITOR_COMMAND_ID);
	});

	test('Ctrl/Cmd+W hides the secondary side bar when the panel chat input has focus', () => {
		const result = resolver({ closeActiveEditor: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: true,
				inChatEditor: false,
				[AuxiliaryBarVisibleContext.key]: true,
			}),
			[],
			dispatch(NEXUS_CLOSE_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_CLOSE_CHAT_PANEL_COMMAND_ID);
	});

	test('Ctrl/Cmd+W leaves Agents chat-part Close Chat alone', () => {
		const result = resolver({ closeAgentsChatPart: true, closeActiveEditor: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: true,
				inAgentsChatPart: true,
				[AuxiliaryBarVisibleContext.key]: true,
			}),
			[],
			dispatch(NEXUS_CLOSE_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.agentsView.closeChat');
	});

	test('Ctrl/Cmd+W leaves Close Active Editor when the chat input is not focused', () => {
		const result = resolver({ closeActiveEditor: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: false,
				inChatEditor: false,
				[AuxiliaryBarVisibleContext.key]: true,
			}),
			[],
			dispatch(NEXUS_CLOSE_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.action.closeActiveEditor');
	});

	test('Escape unfocuses the chat input by focusing the chat list', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: true,
			}),
			[],
			dispatch(NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_UNFOCUS_CHAT_INPUT_COMMAND_ID);
	});

	test('Escape leaves Cancel Edit while a request is being edited', () => {
		const result = resolver({ cancelEdit: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: true,
				[ChatContextKeys.currentlyEditing.key]: true,
			}),
			[],
			dispatch(NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'workbench.edit.chat.cancel');
	});

	test('Escape leaves hide-suggest when the suggest widget is visible', () => {
		const result = resolver({ suggestWidget: true }).resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: true,
				suggestWidgetVisible: true,
			}),
			[],
			dispatch(NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, 'hideSuggestWidget');
	});

	test('Escape does not unfocus outside the chat input', () => {
		const result = resolver().resolve(
			context({
				[ChatContextKeys.enabled.key]: true,
				inChatInput: false,
			}),
			[],
			dispatch(NEXUS_UNFOCUS_CHAT_INPUT_KEYBINDING),
		);
		assert.strictEqual(result.kind, ResultKind.NoMatchingKb);
	});
});
