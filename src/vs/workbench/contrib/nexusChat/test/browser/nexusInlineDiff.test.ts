/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ITestCodeEditor, withTestCodeEditor } from '../../../../../editor/test/browser/testCodeEditor.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { EditorOption } from '../../../../../editor/common/config/editorOptions.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { TestAccessibilityService } from '../../../../../platform/accessibility/test/common/testAccessibilityService.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '../../../../../platform/instantiation/common/serviceCollection.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { NexusInlineDiff, NexusInlineDiffOutcome } from '../../browser/nexusInlineDiff.js';
import { planInlineDiff } from '../../common/nexusInlineDiffPlan.js';
import { createTextModel } from '../../../../../editor/test/common/testTextModel.js';

const FILE = ['function total(items) {', '\tlet sum = 0', '\tfor (const i of items) sum += i.price', '\treturn sum', '}'];

suite('NexusInlineDiff', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	interface IStarted {
		readonly diff: NexusInlineDiff;
		readonly outcomes: NexusInlineDiffOutcome[];
	}

	/** Proposes replacing lines 2-4 of {@link FILE}. */
	function start(editor: ITestCodeEditor, instantiationService: TestInstantiationService, disposables: DisposableStore, replacement: string): IStarted {
		const model = editor.getModel()!;
		const original = [2, 3, 4].map(line => model.getLineContent(line));
		const plan = planInlineDiff(2, original, replacement);
		assert.ok(plan);
		const diff = disposables.add(instantiationService.createInstance(NexusInlineDiff, editor, { startLineNumber: 2, endLineNumber: 4 }, replacement, plan));
		const outcomes: NexusInlineDiffOutcome[] = [];
		disposables.add(diff.onDidResolve(outcome => outcomes.push(outcome)));
		return { diff, outcomes };
	}

	function removedLines(editor: ITestCodeEditor): number[] {
		return editor.getModel()!.getAllDecorations()
			.filter(d => d.options.className === 'nexus-inline-diff-removed')
			.map(d => d.range.startLineNumber);
	}

	function acceptedLines(editor: ITestCodeEditor): number[] {
		return editor.getModel()!.getAllDecorations()
			.filter(d => d.options.className === 'nexus-inline-diff-accepted')
			.map(d => d.range.startLineNumber);
	}

	const REPLACEMENT = '\treturn items.reduce((sum, i) => sum + i.price, 0);';

	test('marks the removed lines and leaves the file unchanged until Accept', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff, outcomes } = start(editor, instantiationService, disposables, REPLACEMENT);
			assert.deepStrictEqual(diff.plan, { startLineNumber: 2, removedLineCount: 3, addedLines: [REPLACEMENT] });
			assert.deepStrictEqual(removedLines(editor), [2]);
			assert.strictEqual(editor.getModel()!.getValue(), FILE.join('\n'));
			assert.deepStrictEqual(outcomes, []);
			disposables.dispose();
		});
	});

	test('Accept writes the replacement as one undo step and clears the markers', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff, outcomes } = start(editor, instantiationService, disposables, REPLACEMENT);
			diff.accept();
			assert.deepStrictEqual(outcomes, ['accepted']);
			assert.strictEqual(editor.getModel()!.getValue(), [FILE[0], REPLACEMENT, FILE[4]].join('\n'));
			assert.deepStrictEqual(removedLines(editor), []);
			assert.strictEqual(diff.isPending, false);

			editor.getModel()!.undo();
			assert.strictEqual(editor.getModel()!.getValue(), FILE.join('\n'));
			disposables.dispose();
		});
	});

	test('Accept uses where the lines are now, after edits above them', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff, outcomes } = start(editor, instantiationService, disposables, REPLACEMENT);
			editor.getModel()!.applyEdits([{ range: new Range(1, 1, 1, 1), text: '// header\n' }]);
			assert.deepStrictEqual(outcomes, []);
			diff.accept();
			assert.strictEqual(editor.getModel()!.getValue(), ['// header', FILE[0], REPLACEMENT, FILE[4]].join('\n'));
			disposables.dispose();
		});
	});

	test('Reject leaves the file unchanged', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff, outcomes } = start(editor, instantiationService, disposables, REPLACEMENT);
			diff.reject();
			diff.accept();
			assert.deepStrictEqual(outcomes, ['rejected'], 'Accept after Reject does nothing');
			assert.strictEqual(editor.getModel()!.getValue(), FILE.join('\n'));
			assert.deepStrictEqual(removedLines(editor), []);
			disposables.dispose();
		});
	});

	test('editing the proposed lines discards the suggestion', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff, outcomes } = start(editor, instantiationService, disposables, REPLACEMENT);
			editor.getModel()!.applyEdits([{ range: new Range(3, 2, 3, 2), text: 'x' }]);
			assert.deepStrictEqual(outcomes, ['discarded']);
			diff.accept();
			assert.deepStrictEqual(outcomes, ['discarded']);
			assert.strictEqual(editor.getModel()!.getLineContent(2), FILE[1]);
			disposables.dispose();
		});
	});

	test('Accept flashes the written lines unless motion is reduced', () => {
		class MotionOnAccessibilityService extends TestAccessibilityService {
			override isMotionReduced(): boolean { return false; }
		}

		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff } = start(editor, instantiationService, disposables, REPLACEMENT);
			diff.accept();
			assert.deepStrictEqual(acceptedLines(editor), [], 'reduced motion skips the flash');
			disposables.dispose();
		});

		withTestCodeEditor(FILE, { serviceCollection: new ServiceCollection([IAccessibilityService, new SyncDescriptor(MotionOnAccessibilityService)]) }, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const { diff } = start(editor, instantiationService, disposables, REPLACEMENT);
			diff.accept();
			assert.deepStrictEqual(acceptedLines(editor), [2]);
			disposables.dispose();
		});
	});

	test('switching files or making the editor read-only discards the suggestion', () => {
		withTestCodeEditor(FILE, {}, (editor, _viewModel, instantiationService) => {
			const disposables = store.add(new DisposableStore());
			const first = start(editor, instantiationService, disposables, REPLACEMENT);
			editor.updateOptions({ readOnly: true });
			assert.strictEqual(editor.getOption(EditorOption.readOnly), true);
			assert.deepStrictEqual(first.outcomes, ['discarded']);
			editor.updateOptions({ readOnly: false });

			const second = start(editor, instantiationService, disposables, REPLACEMENT);
			const other = disposables.add(createTextModel('other'));
			const original = editor.getModel();
			editor.setModel(other);
			assert.deepStrictEqual(second.outcomes, ['discarded']);
			editor.setModel(original);
			assert.strictEqual(original!.getValue(), FILE.join('\n'));
			disposables.dispose();
		});
	});
});
