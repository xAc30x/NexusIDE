/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { EditorOption } from '../../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { CodeEditorWidget } from '../../../../../editor/browser/widget/codeEditor/codeEditorWidget.js';
import { createCodeEditorServices } from '../../../../../editor/test/browser/testCodeEditor.js';
import { instantiateTextModel } from '../../../../../editor/test/common/testTextModel.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { NexusInlineDiff, NexusInlineDiffOutcome } from '../../browser/nexusInlineDiff.js';
import { NexusInlineEditPrompt } from '../../browser/nexusInlineEditPrompt.js';
import { planInlineDiff } from '../../common/nexusInlineDiffPlan.js';

const FILE = ['function total(items) {', '\tlet sum = 0', '\tfor (const i of items) sum += i.price', '\treturn sum', '}', '', 'export { total };'];

/**
 * These tests lay out a real editor in the page, so they check what the
 * mouse actually reaches: an element that is drawn but covered by the
 * editor's text layer cannot be clicked.
 */
suite('NexusInlineEdit clicks', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	async function withEditor(run: (editor: ICodeEditor, instantiationService: IInstantiationService, disposables: DisposableStore) => Promise<void>): Promise<void> {
		const disposables = store.add(new DisposableStore());
		const container = document.createElement('div');
		container.style.width = '600px';
		container.style.height = '300px';
		document.body.appendChild(container);
		try {
			const instantiationService = createCodeEditorServices(disposables);
			const model = disposables.add(instantiateTextModel(instantiationService, FILE.join('\n'), 'javascript'));
			const editor = disposables.add(instantiationService.createInstance(CodeEditorWidget, container, { minimap: { enabled: false } }, { contributions: [] }));
			editor.setModel(model);
			editor.layout({ width: 600, height: 300 });
			await run(editor, instantiationService, disposables);
		} finally {
			disposables.dispose();
			container.remove();
		}
	}

	async function rendered(editor: ICodeEditor): Promise<void> {
		editor.render(true);
		await new Promise(resolve => setTimeout(resolve, 50));
	}

	/** Clicks the middle of `element` the way a mouse would: on whatever is on top there. */
	function click(element: HTMLElement): void {
		const box = element.getBoundingClientRect();
		assert.ok(box.width > 0 && box.height > 0, 'the element is shown');
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		assert.ok(hit && element.contains(hit), `the mouse reaches the element, not ${hit?.className}`);
		hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	}

	function startDiff(editor: ICodeEditor, instantiationService: IInstantiationService, disposables: DisposableStore, replacement: string, startLineNumber: number, endLineNumber: number) {
		const model = editor.getModel()!;
		const original = [];
		for (let line = startLineNumber; line <= endLineNumber; line++) {
			original.push(model.getLineContent(line));
		}
		const plan = planInlineDiff(startLineNumber, original, replacement);
		assert.ok(plan);
		const diff = disposables.add(instantiationService.createInstance(NexusInlineDiff, editor, { startLineNumber, endLineNumber }, replacement, plan));
		const outcomes: NexusInlineDiffOutcome[] = [];
		disposables.add(diff.onDidResolve(outcome => outcomes.push(outcome)));
		return { diff, outcomes };
	}

	test('the Accept button can be clicked', () => withEditor(async (editor, instantiationService, disposables) => {
		const { outcomes } = startDiff(editor, instantiationService, disposables, '\treturn items.reduce((sum, i) => sum + i.price, 0);', 2, 4);
		await rendered(editor);
		click(editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-diff-accept')!);
		assert.deepStrictEqual(outcomes, ['accepted']);
		assert.strictEqual(editor.getModel()!.getLineContent(2), '\treturn items.reduce((sum, i) => sum + i.price, 0);');
	}));

	test('the Reject button can be clicked', () => withEditor(async (editor, instantiationService, disposables) => {
		const { outcomes } = startDiff(editor, instantiationService, disposables, '\treturn items.reduce((sum, i) => sum + i.price, 0);', 2, 4);
		await rendered(editor);
		click(editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-diff-reject')!);
		assert.deepStrictEqual(outcomes, ['rejected']);
		assert.strictEqual(editor.getModel()!.getValue(), FILE.join('\n'));
	}));

	test('the buttons can be clicked when the change adds lines at the top of the file', () => withEditor(async (editor, instantiationService, disposables) => {
		const { outcomes } = startDiff(editor, instantiationService, disposables, '// Adds up prices.\nfunction total(items) {', 1, 1);
		await rendered(editor);
		click(editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-diff-accept')!);
		assert.deepStrictEqual(outcomes, ['accepted']);
		assert.strictEqual(editor.getModel()!.getLineContent(1), '// Adds up prices.');
	}));

	test('the buttons can be clicked when the change is at the end of the file', () => withEditor(async (editor, instantiationService, disposables) => {
		const { outcomes } = startDiff(editor, instantiationService, disposables, 'export { total };\nexport default total;', 7, 7);
		await rendered(editor);
		click(editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-diff-reject')!);
		assert.deepStrictEqual(outcomes, ['rejected']);
	}));

	test('the prompt box input can be clicked', () => withEditor(async (editor, _instantiationService, disposables) => {
		disposables.add(new NexusInlineEditPrompt(editor, 1));
		await rendered(editor);
		const input = editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-edit-prompt input')!;
		const box = input.getBoundingClientRect();
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		assert.strictEqual(hit, input, `the mouse reaches the input, not ${hit?.className}`);
	}));

	test('the prompt box input can be clicked when it opens above line 1', () => withEditor(async (editor, _instantiationService, disposables) => {
		disposables.add(new NexusInlineEditPrompt(editor, 0));
		await rendered(editor);
		const input = editor.getDomNode()!.querySelector<HTMLElement>('.nexus-inline-edit-prompt input')!;
		const box = input.getBoundingClientRect();
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		assert.strictEqual(hit, input, `the mouse reaches the input, not ${hit?.className}`);
	}));

	test('the bar sits between the red lines and the green ones, and follows them when lines are added above', () => withEditor(async (editor, instantiationService, disposables) => {
		const { outcomes } = startDiff(editor, instantiationService, disposables, '\treturn items.reduce((sum, i) => sum + i.price, 0);', 2, 4);
		await rendered(editor);
		const root = editor.getDomNode()!;
		const bar = () => root.querySelector<HTMLElement>('.nexus-inline-diff-bar')!.getBoundingClientRect();
		const added = () => root.querySelector<HTMLElement>('.nexus-inline-diff-added')!.getBoundingClientRect();
		const lineBottom = (lineNumber: number) => root.getBoundingClientRect().top + editor.getTopForLineNumber(lineNumber) - editor.getScrollTop() + editor.getOption(EditorOption.lineHeight);
		assert.strictEqual(Math.round(bar().top), Math.round(lineBottom(4)), 'the bar is right below the last red line');
		assert.strictEqual(Math.round(added().top), Math.round(bar().bottom), 'the green lines are right below the bar');
		const acceptBox = root.querySelector<HTMLElement>('.nexus-inline-diff-accept')!.getBoundingClientRect();
		const rejectBox = root.querySelector<HTMLElement>('.nexus-inline-diff-reject')!.getBoundingClientRect();
		assert.strictEqual(acceptBox.top, rejectBox.top, 'Accept and Reject are side by side');
		assert.ok(rejectBox.bottom <= bar().bottom, 'the buttons fit in the bar');

		editor.getModel()!.applyEdits([{ range: new Range(1, 1, 1, 1), text: '// one\n// two\n' }]);
		await rendered(editor);
		assert.strictEqual(Math.round(bar().top), Math.round(lineBottom(6)), 'the bar moved down with its lines');
		click(root.querySelector<HTMLElement>('.nexus-inline-diff-accept')!);
		assert.deepStrictEqual(outcomes, ['accepted']);
		assert.strictEqual(editor.getModel()!.getLineContent(4), '\treturn items.reduce((sum, i) => sum + i.price, 0);');
	}));

	test('clicking elsewhere in the file keeps the suggestion', () => withEditor(async (editor, instantiationService, disposables) => {
		const { diff, outcomes } = startDiff(editor, instantiationService, disposables, '\treturn items.reduce((sum, i) => sum + i.price, 0);', 2, 4);
		await rendered(editor);
		const root = editor.getDomNode()!;
		const box = root.getBoundingClientRect();
		const x = box.left + editor.getLayoutInfo().contentLeft + 20;
		const y = box.top + editor.getTopForLineNumber(7) - editor.getScrollTop() + 5;
		const target = document.elementFromPoint(x, y)!;
		for (const type of ['mousedown', 'mouseup', 'click']) {
			target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0 }));
		}
		assert.strictEqual(editor.getPosition()?.lineNumber, 7, 'the click moved the cursor');
		assert.deepStrictEqual(outcomes, []);
		assert.strictEqual(diff.isPending, true);
		assert.ok(root.querySelector('.nexus-inline-diff-accept'), 'the buttons are still shown');
	}));
});
