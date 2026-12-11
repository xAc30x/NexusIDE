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
import { Selection } from '../../../../../editor/common/core/selection.js';
import { ITestCodeEditor, withAsyncTestCodeEditor } from '../../../../../editor/test/browser/testCodeEditor.js';
import { IAgentHostService } from '../../../../../platform/agentHost/common/agentService.js';
import { IContext, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServiceCollection } from '../../../../../platform/instantiation/common/serviceCollection.js';
import { KeybindingResolver, ResultKind } from '../../../../../platform/keybinding/common/keybindingResolver.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '../../../../../platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../../../platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { INotification, INotificationHandle, INotificationService } from '../../../../../platform/notification/common/notification.js';
import { TestNotificationService } from '../../../../../platform/notification/test/common/testNotificationService.js';
import { IWorkspaceTrustManagementService } from '../../../../../platform/workspace/common/workspaceTrust.js';
import { TestWorkspaceTrustManagementService } from '../../../../test/common/workbenchTestServices.js';
import { NEXUS_INLINE_EDIT_KEYBINDING, NEXUS_INLINE_EDIT_START, NexusInlineEditController } from '../../browser/nexusInlineEditController.js';

const FILE = ['function total(items) {', '\tlet sum = 0', '\tfor (const i of items) sum += i.price', '\treturn sum', '}'];
const NEW_LINE = '\treturn items.reduce((sum, i) => sum + i.price, 0);';

class RecordingNotificationService extends TestNotificationService {
	readonly messages: string[] = [];
	override notify(notification: INotification): INotificationHandle {
		this.messages.push(String(notification.message));
		return super.notify(notification);
	}
}

class TestInlineEditHost {
	readonly prompts: string[] = [];
	private resolvePending: ((result: { text?: string; error?: string }) => void) | undefined;
	private cancelListener: { dispose(): void } | undefined;
	cancelled = false;

	requestInlineEdit = async (request: { prompt: string }, token: { isCancellationRequested: boolean; onCancellationRequested: (listener: () => void) => { dispose(): void } }) => {
		this.prompts.push(request.prompt);
		const result = await new Promise<{ text?: string; error?: string }>(resolve => {
			this.resolvePending = resolve;
			this.cancelListener = token.onCancellationRequested(() => {
				this.cancelled = true;
				resolve({ error: 'Cancelled.' });
			});
		});
		this.cancelListener?.dispose();
		this.cancelListener = undefined;
		this.resolvePending = undefined;
		if (token.isCancellationRequested) {
			return { error: 'Cancelled.' };
		}
		return result;
	};

	answer(text: string): void {
		this.resolvePending?.({ text });
	}

	fail(error: string): void {
		this.resolvePending?.({ error });
	}
}

suite('NexusInlineEditController', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	interface IHarness {
		readonly editor: ITestCodeEditor;
		readonly controller: NexusInlineEditController;
		readonly host: TestInlineEditHost;
		readonly notifications: RecordingNotificationService;
		contextValue(key: string): unknown;
	}

	async function withController(trusted: boolean, run: (h: IHarness) => Promise<void>): Promise<void> {
		const disposables = store.add(new DisposableStore());
		const host = new TestInlineEditHost();
		const notifications = new RecordingNotificationService();
		const services = new ServiceCollection(
			[IAgentHostService, host as unknown as IAgentHostService],
			[INotificationService, notifications],
			[IWorkspaceTrustManagementService, disposables.add(new TestWorkspaceTrustManagementService(trusted))],
		);
		await withAsyncTestCodeEditor(FILE, { serviceCollection: services }, async editor => {
			const controller = editor.registerAndInstantiateContribution(NexusInlineEditController.ID, NexusInlineEditController);
			const contextValue = (key: string) => editor.invokeWithinContext(accessor => accessor.get(IContextKeyService).getContextKeyValue(key));
			await run({ editor, controller, host, notifications, contextValue });
		});
		disposables.dispose();
	}

	test('Ctrl+K, a request and Accept rewrite the selected lines as one undo step', () => withController(true, async ({ editor, controller, host, contextValue }) => {
		editor.setSelection(new Selection(2, 3, 4, 5));
		controller.start();
		assert.strictEqual(contextValue('nexusInlineEditActive'), true);

		const submitted = controller.submit('  use reduce ');
		await Promise.resolve();
		host.answer('```js\n' + NEW_LINE + '\n```');
		await submitted;

		assert.ok(host.prompts[0].includes('<selection>\n' + FILE.slice(1, 4).join('\n') + '\n</selection>'), host.prompts[0]);
		assert.ok(host.prompts[0].includes('<instruction>\nuse reduce\n</instruction>'));
		assert.strictEqual(contextValue('nexusInlineEditDiffVisible'), true);
		assert.strictEqual(editor.getModel().getValue(), FILE.join('\n'), 'nothing changes before Accept');

		controller.accept();
		assert.strictEqual(editor.getModel().getValue(), [FILE[0], NEW_LINE, FILE[4]].join('\n'));
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
		assert.strictEqual(contextValue('nexusInlineEditDiffVisible'), false);
		editor.getModel().undo();
		assert.strictEqual(editor.getModel().getValue(), FILE.join('\n'));
	}));

	test('Escape on the diff rejects it and leaves the file unchanged', () => withController(true, async ({ editor, controller, host, contextValue }) => {
		editor.setSelection(new Selection(4, 1, 4, 1));
		controller.start();
		const submitted = controller.submit('return early');
		await Promise.resolve();
		host.answer('```\n\treturn 0\n```');
		await submitted;
		assert.strictEqual(contextValue('nexusInlineEditDiffVisible'), true);
		controller.close();
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
		assert.strictEqual(editor.getModel().getValue(), FILE.join('\n'));
	}));

	test('Escape while waiting cancels the request', () => withController(true, async ({ controller, host, contextValue }) => {
		controller.start();
		const submitted = controller.submit('anything');
		await Promise.resolve();
		controller.close();
		await submitted;
		assert.strictEqual(host.cancelled, true);
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
	}));

	test('a reply without code or without changes keeps the box open to try again', () => withController(true, async ({ editor, controller, host, contextValue }) => {
		editor.setSelection(new Selection(2, 1, 2, 1));
		controller.start();
		let submitted = controller.submit('do it');
		await Promise.resolve();
		host.answer('Sorry, I cannot.');
		await submitted;
		assert.strictEqual(contextValue('nexusInlineEditActive'), true);
		assert.strictEqual(contextValue('nexusInlineEditDiffVisible'), false);

		submitted = controller.submit('do it');
		await Promise.resolve();
		host.answer('```\n' + FILE[1] + '\n```');
		await submitted;
		assert.strictEqual(contextValue('nexusInlineEditDiffVisible'), false);
		assert.strictEqual(host.prompts.length, 2);
		controller.close();
	}));

	test('drops the answer when the selected lines changed while waiting', () => withController(true, async ({ editor, controller, host, notifications, contextValue }) => {
		editor.setSelection(new Selection(2, 1, 2, 1));
		controller.start();
		const submitted = controller.submit('rename');
		await Promise.resolve();
		editor.getModel().applyEdits([{ range: new Selection(2, 2, 2, 2), text: 'x' }]);
		host.answer('```\n\tlet total = 0\n```');
		await submitted;
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
		assert.strictEqual(editor.getModel().getLineContent(2), '\txlet sum = 0');
		assert.strictEqual(notifications.messages.length, 1);
	}));

	test('does nothing in Restricted Mode or a read-only editor', () => withController(false, async ({ editor, controller, host, notifications, contextValue }) => {
		controller.start();
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
		assert.strictEqual(notifications.messages.length, 1);
		assert.deepStrictEqual(host.prompts, []);
		assert.ok(editor);
	}));

	test('does nothing in a read-only editor', () => withController(true, async ({ editor, controller, notifications, contextValue }) => {
		editor.updateOptions({ readOnly: true });
		controller.start();
		assert.strictEqual(contextValue('nexusInlineEditActive'), false);
		assert.strictEqual(notifications.messages.length, 1);
	}));
});

suite('NexusInlineEditController keybinding', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const CHORD_COMMAND = 'nexusTest.ctrlKCtrlC';

	const READY: Record<string, unknown> = { editorTextFocus: true, editorReadonly: false, editorSimpleInput: false, isWorkspaceTrusted: true };

	function context(values: Record<string, unknown>): IContext {
		return { getValue: <T>(key: string) => values[key] as T };
	}

	function dispatch(keybinding: number): string {
		const decoded = decodeKeybinding(keybinding, OS);
		assert.ok(decoded);
		return USLayoutResolvedKeybinding.getDispatchStr(decoded.chords[0] as KeyCodeChord)!;
	}

	function resolver(): KeybindingResolver {
		store.add(KeybindingsRegistry.registerKeybindingRule({
			id: CHORD_COMMAND,
			primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyC),
			weight: KeybindingWeight.BuiltinExtension,
		}));
		const items = KeybindingsRegistry.getDefaultKeybindings()
			.filter(item => item.command === CHORD_COMMAND || item.command === NEXUS_INLINE_EDIT_START)
			.map(item => new ResolvedKeybindingItem(
				item.keybinding ? USLayoutResolvedKeybinding.resolveKeybinding(item.keybinding, OS)[0] : undefined,
				item.command, item.commandArgs, item.when ?? undefined, true, null, false
			));
		return new KeybindingResolver(items, [], () => { });
	}

	test('Ctrl+K starts the inline edit while typing in a writable file of a trusted folder', () => {
		const result = resolver().resolve(context(READY), [], dispatch(NEXUS_INLINE_EDIT_KEYBINDING));
		assert.deepStrictEqual(result.kind === ResultKind.KbFound ? result.commandId : result.kind, NEXUS_INLINE_EDIT_START);
	});

	for (const [name, change] of [
		['the editor text does not have focus', { editorTextFocus: false }],
		['the file is read-only', { editorReadonly: true }],
		['the folder is in Restricted Mode', { isWorkspaceTrusted: false }],
		['the editor is a simple input box', { editorSimpleInput: true }],
	] as const) {
		test(`Ctrl+K stays a two-key shortcut when ${name}`, () => {
			const r = resolver();
			const values = { ...READY, ...change };
			assert.strictEqual(r.resolve(context(values), [], dispatch(NEXUS_INLINE_EDIT_KEYBINDING)).kind, ResultKind.MoreChordsNeeded);
			const second = r.resolve(context(values), [dispatch(NEXUS_INLINE_EDIT_KEYBINDING)], dispatch(KeyMod.CtrlCmd | KeyCode.KeyC));
			assert.deepStrictEqual(second.kind === ResultKind.KbFound ? second.commandId : second.kind, CHORD_COMMAND);
		});
	}
});
