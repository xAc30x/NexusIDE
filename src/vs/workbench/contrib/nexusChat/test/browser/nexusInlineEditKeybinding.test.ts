/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { decodeKeybinding, KeyCodeChord } from '../../../../../base/common/keybindings.js';
import { KeyChord, KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { OS } from '../../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IContext } from '../../../../../platform/contextkey/common/contextkey.js';
import { KeybindingResolver, ResultKind } from '../../../../../platform/keybinding/common/keybindingResolver.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '../../../../../platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../../../platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { ACTION_START } from '../../../inlineChat/common/inlineChat.js';
import { NEXUS_INLINE_EDIT_KEYBINDING } from '../../browser/nexusInlineEditKeybinding.js';

const TEST_CHORD_COMMAND = 'nexusTest.ctrlKCtrlC';

/** Context where the built-in inline chat can start in a normal, writable file. */
const INLINE_CHAT_READY: Record<string, unknown> = {
	editorTextFocus: true,
	inlineChatHasEditsAgent: true,
	inlineChatPossible: true,
	editorReadonly: false,
	editorSimpleInput: false,
	inlineChatFileBelongsToChat: false,
};

function context(values: Record<string, unknown>): IContext {
	return { getValue: <T>(key: string) => values[key] as T };
}

function dispatch(keybinding: number): string {
	const decoded = decodeKeybinding(keybinding, OS);
	assert.ok(decoded);
	return USLayoutResolvedKeybinding.getDispatchStr(decoded.chords[0] as KeyCodeChord)!;
}

suite('NexusInlineEditKeybinding', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let disposables: DisposableStore;
	let resolver: KeybindingResolver;

	setup(() => {
		disposables = store.add(new DisposableStore());
		// A stand-in for the built-in and extension Ctrl+K two-key shortcuts,
		// registered at the highest weight a built-in extension gets.
		disposables.add(KeybindingsRegistry.registerKeybindingRule({
			id: TEST_CHORD_COMMAND,
			primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyC),
			weight: KeybindingWeight.BuiltinExtension,
		}));

		// getDefaultKeybindings() returns the rules in weight order, as the
		// keybinding service sees them.
		const items = KeybindingsRegistry.getDefaultKeybindings()
			.filter(item => item.command === TEST_CHORD_COMMAND || item.command === ACTION_START)
			.map(item => new ResolvedKeybindingItem(
				item.keybinding ? USLayoutResolvedKeybinding.resolveKeybinding(item.keybinding, OS)[0] : undefined,
				item.command, item.commandArgs, item.when ?? undefined, true, null, false
			));
		resolver = new KeybindingResolver(items, [], () => { });
	});

	test('Ctrl+K opens the built-in inline chat while typing in a writable file', () => {
		const result = resolver.resolve(context(INLINE_CHAT_READY), [], dispatch(NEXUS_INLINE_EDIT_KEYBINDING));
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, ACTION_START);
	});

	for (const [name, change] of [
		['the editor text does not have focus', { editorTextFocus: false }],
		['the file is read-only', { editorReadonly: true }],
		['no inline chat agent is available', { inlineChatHasEditsAgent: false }],
		['inline chat cannot start here', { inlineChatPossible: false }],
		['the editor is a simple input box', { editorSimpleInput: true }],
	] as const) {
		test(`Ctrl+K stays a two-key shortcut when ${name}`, () => {
			const values = { ...INLINE_CHAT_READY, ...change };
			const first = resolver.resolve(context(values), [], dispatch(NEXUS_INLINE_EDIT_KEYBINDING));
			assert.strictEqual(first.kind, ResultKind.MoreChordsNeeded);

			const second = resolver.resolve(context(values), [dispatch(NEXUS_INLINE_EDIT_KEYBINDING)], dispatch(KeyMod.CtrlCmd | KeyCode.KeyC));
			assert.deepStrictEqual(second.kind === ResultKind.KbFound ? second.commandId : second.kind, TEST_CHORD_COMMAND);
		});
	}
});
