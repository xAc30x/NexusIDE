/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { createTextModel } from '../../../../../editor/test/common/testTextModel.js';
import { buildInlineEditPrompt, extractInlineEditCode, getInlineEditTarget, INLINE_EDIT_CONTEXT_LINES, INLINE_EDIT_MAX_INSTRUCTION_CHARS, INLINE_EDIT_MAX_SELECTION_CHARS, validateInlineEditInstruction } from '../../common/nexusInlineEdit.js';

suite('NexusInlineEdit', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`);

	test('an empty selection rewrites the cursor line', () => {
		const model = store.add(createTextModel('a\nb\nc'));
		const result = getInlineEditTarget(model, new Range(2, 1, 2, 1));
		assert.deepStrictEqual(result, { ok: true, target: { startLineNumber: 2, endLineNumber: 2, selection: 'b', before: 'a', after: 'c' } });
	});

	test('a partial selection rewrites whole lines, and a selection ending at column 1 leaves that line out', () => {
		const model = store.add(createTextModel('one\ntwo\nthree\nfour'));
		const partial = getInlineEditTarget(model, new Range(1, 3, 2, 2));
		assert.ok(partial.ok);
		assert.deepStrictEqual([partial.target.startLineNumber, partial.target.endLineNumber, partial.target.selection], [1, 2, 'one\ntwo']);

		const fullLines = getInlineEditTarget(model, new Range(2, 1, 4, 1));
		assert.ok(fullLines.ok);
		assert.deepStrictEqual([fullLines.target.startLineNumber, fullLines.target.endLineNumber, fullLines.target.after], [2, 3, 'four']);
	});

	test('sends at most the configured number of context lines and joins CRLF files with \\n', () => {
		const model = store.add(createTextModel(lines(200).join('\r\n')));
		const result = getInlineEditTarget(model, new Range(100, 1, 101, 3));
		assert.ok(result.ok);
		assert.strictEqual(result.target.selection, 'line 100\nline 101');
		assert.deepStrictEqual(result.target.before.split('\n'), lines(99).slice(99 - INLINE_EDIT_CONTEXT_LINES));
		assert.deepStrictEqual(result.target.after.split('\n'), lines(200).slice(101, 101 + INLINE_EDIT_CONTEXT_LINES));
	});

	test('refuses a selection over the size limit', () => {
		const model = store.add(createTextModel('x'.repeat(INLINE_EDIT_MAX_SELECTION_CHARS + 1)));
		const result = getInlineEditTarget(model, new Range(1, 1, 1, 1));
		assert.strictEqual(result.ok, false);
	});

	test('trims the instruction and refuses an empty or oversized one', () => {
		assert.deepStrictEqual(validateInlineEditInstruction('  add types \n'), { ok: true, instruction: 'add types' });
		assert.strictEqual(validateInlineEditInstruction(' \n ').ok, false);
		assert.strictEqual(validateInlineEditInstruction('x'.repeat(INLINE_EDIT_MAX_INSTRUCTION_CHARS + 1)).ok, false);
	});

	test('builds the prompt with the blocks the edit mode instructions name', () => {
		const prompt = buildInlineEditPrompt({ startLineNumber: 2, endLineNumber: 2, selection: '  x = 1', before: 'def f():', after: '' }, 'rename x to y', 'python');
		assert.strictEqual(prompt, 'Language: python\n<before>\ndef f():\n</before>\n<selection>\n  x = 1\n</selection>\n<after>\n\n</after>\n<instruction>\nrename x to y\n</instruction>');
	});

	test('reads the code between the first opening fence and the last closing fence', () => {
		assert.strictEqual(extractInlineEditCode('```ts\n  const a = 1;\n  const b = 2;\n```'), '  const a = 1;\n  const b = 2;');
		assert.strictEqual(extractInlineEditCode('Here you go:\r\n```\r\nfoo();\r\n```\r\nDone.'), 'foo();');
		assert.strictEqual(extractInlineEditCode('```markdown\n# Title\n```js\nx();\n```\n```'), '# Title\n```js\nx();\n```');
		assert.strictEqual(extractInlineEditCode('```\n```'), '', 'an empty block deletes the lines');
	});

	test('returns undefined when the reply has no complete code block', () => {
		assert.strictEqual(extractInlineEditCode('const a = 1;'), undefined);
		assert.strictEqual(extractInlineEditCode('```ts\nconst a = 1;'), undefined);
		assert.strictEqual(extractInlineEditCode(''), undefined);
	});
});
