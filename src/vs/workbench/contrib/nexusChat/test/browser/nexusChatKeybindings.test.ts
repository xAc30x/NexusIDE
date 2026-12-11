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
import { ChatContextKeys } from '../../../chat/common/actions/chatContextKeys.js';
import { NEXUS_OPEN_CHAT_COMMAND_ID, NEXUS_OPEN_CHAT_KEYBINDING, NEXUS_OPEN_CHAT_KEYBINDING_WEIGHT } from '../../browser/nexusChatKeybindings.js';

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

	function resolver(extra: { expandLine?: boolean; newChat?: boolean } = {}): KeybindingResolver {
		// Importing nexusChatKeybindings registers the Open Chat rule. Re-register under
		// the same id/weight so the suite stays hermetic if load order differs.
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: NEXUS_OPEN_CHAT_COMMAND_ID,
			primary: NEXUS_OPEN_CHAT_KEYBINDING,
			weight: NEXUS_OPEN_CHAT_KEYBINDING_WEIGHT,
			when: ChatContextKeys.enabled,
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
			store.add(KeybindingsRegistry.registerKeybindingRule({
				id: 'workbench.action.chat.newChat',
				primary: KeyMod.CtrlCmd | KeyCode.KeyL,
				weight: KeybindingWeight.WorkbenchContrib + 1,
				when: ContextKeyExpr.has('inChat'),
			}));
		}
		const commands = new Set([NEXUS_OPEN_CHAT_COMMAND_ID, 'expandLineSelection', 'workbench.action.chat.newChat']);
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

	test('Ctrl/Cmd+L beats New Chat inside a chat session', () => {
		const result = resolver({ newChat: true }).resolve(
			// ChatContextKeys.inChatSession is keyed as `inChat`.
			context({ [ChatContextKeys.enabled.key]: true, inChat: true }),
			[],
			dispatch(NEXUS_OPEN_CHAT_KEYBINDING),
		);
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_OPEN_CHAT_COMMAND_ID);
	});
});
