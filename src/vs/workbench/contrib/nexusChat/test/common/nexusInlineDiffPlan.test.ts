/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { createTextModel } from '../../../../../editor/test/common/testTextModel.js';
import { IInlineDiffEdit, inlineDiffEdit, planInlineDiff, splitInlineDiffLines } from '../../common/nexusInlineDiffPlan.js';

suite('NexusInlineDiffPlan', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('keeps only the lines that differ', () => {
		assert.deepStrictEqual(planInlineDiff(10, ['a', 'b', 'c'], 'a\nB\nc'), { startLineNumber: 11, removedLineCount: 1, addedLines: ['B'] });
		assert.deepStrictEqual(planInlineDiff(10, ['a', 'b'], 'a\nnew\nb'), { startLineNumber: 11, removedLineCount: 0, addedLines: ['new'] });
		assert.deepStrictEqual(planInlineDiff(10, ['a', 'b', 'c'], 'a\nc'), { startLineNumber: 11, removedLineCount: 1, addedLines: [] });
		assert.deepStrictEqual(planInlineDiff(1, ['x'], 'y\nz'), { startLineNumber: 1, removedLineCount: 1, addedLines: ['y', 'z'] });
	});

	test('matching lines at both ends are not counted twice', () => {
		assert.deepStrictEqual(planInlineDiff(1, ['a', 'a'], 'a\na\na'), { startLineNumber: 3, removedLineCount: 0, addedLines: ['a'] });
	});

	test('returns undefined for an identical replacement, including CRLF line breaks', () => {
		assert.strictEqual(planInlineDiff(5, ['a', 'b'], 'a\r\nb'), undefined);
	});

	test('an empty replacement removes every line', () => {
		assert.deepStrictEqual(splitInlineDiffLines(''), []);
		assert.deepStrictEqual(planInlineDiff(3, ['a', 'b'], ''), { startLineNumber: 3, removedLineCount: 2, addedLines: [] });
	});

	function apply(text: string, edit: IInlineDiffEdit): string {
		const model = store.add(createTextModel(text));
		model.applyEdits([{ range: new Range(edit.startLineNumber, edit.startColumn, edit.endLineNumber, edit.endColumn), text: edit.text }]);
		return model.getValue();
	}

	test('the edit replaces the lines using the file\'s own line break', () => {
		const model = store.add(createTextModel('one\r\ntwo\r\nthree'));
		const edit = inlineDiffEdit(2, 2, 'TWO\nTWO-B', model);
		assert.deepStrictEqual(edit, { startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 4, text: 'TWO\r\nTWO-B' });
		assert.strictEqual(apply('one\r\ntwo\r\nthree', edit), 'one\r\nTWO\r\nTWO-B\r\nthree');
	});

	test('an empty replacement deletes the lines and one line break', () => {
		const text = 'one\ntwo\nthree';
		const read = store.add(createTextModel(text));
		assert.strictEqual(apply(text, inlineDiffEdit(2, 2, '', read)), 'one\nthree');
		assert.strictEqual(apply(text, inlineDiffEdit(1, 1, '', read)), 'two\nthree');
		assert.strictEqual(apply(text, inlineDiffEdit(3, 3, '', read)), 'one\ntwo');
		assert.strictEqual(apply(text, inlineDiffEdit(1, 3, '', read)), '');
	});
});
