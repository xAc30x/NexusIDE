/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	buildTabAcceptedEdit,
	cursorTabWorkspaceRoots,
	buildTabCompletionSystemPrompt,
	buildTabCompletionUserPrompt,
	clipTabContext,
	clipTabSuffix,
	nexusTabCompletionGateReason,
	normalizeTabCompletionText,
	NEXUS_TAB_CONTEXT_CHAR_LIMIT,
} from '../../../../../platform/agentHost/common/tabCompletion.js';

suite('NexusTabCompletions', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('gate blocks disabled, untrusted, and readonly models', () => {
		assert.deepStrictEqual({
			ok: nexusTabCompletionGateReason({ enabled: true, workspaceTrusted: true, modelWritable: true }),
			disabled: nexusTabCompletionGateReason({ enabled: false, workspaceTrusted: true, modelWritable: true }),
			untrusted: nexusTabCompletionGateReason({ enabled: true, workspaceTrusted: false, modelWritable: true }),
			readonly: nexusTabCompletionGateReason({ enabled: true, workspaceTrusted: true, modelWritable: false }),
		}, {
			ok: undefined,
			disabled: 'disabled',
			untrusted: 'untrusted',
			readonly: 'readonly',
		});
	});

	test('orders Tab workspace roots with the current folder first', () => {
		assert.deepStrictEqual(cursorTabWorkspaceRoots('/ws/b', ['/ws/a', '/ws/b', '/ws/c']), ['/ws/b', '/ws/a', '/ws/c']);
		assert.deepStrictEqual(cursorTabWorkspaceRoots(undefined, ['/ws/a', '']), ['/ws/a']);
	});

	test('clips prefix from the end and suffix from the start', () => {
		const prefix = 'a'.repeat(NEXUS_TAB_CONTEXT_CHAR_LIMIT + 10);
		const suffix = 'b'.repeat(NEXUS_TAB_CONTEXT_CHAR_LIMIT + 10);
		assert.strictEqual(clipTabContext(prefix).length, NEXUS_TAB_CONTEXT_CHAR_LIMIT);
		assert.ok(clipTabContext(prefix).endsWith('a'.repeat(10)));
		assert.strictEqual(clipTabSuffix(suffix).length, NEXUS_TAB_CONTEXT_CHAR_LIMIT);
		assert.ok(clipTabSuffix(suffix).startsWith('b'.repeat(10)));
	});

	test('builds prompts and normalizes fenced model output', () => {
		assert.ok(buildTabCompletionSystemPrompt('typescript').includes('typescript'));
		assert.ok(buildTabCompletionUserPrompt('pre', 'suf').includes('<prefix>\npre\n</prefix>'));
		assert.strictEqual(normalizeTabCompletionText('```ts\nfoo();\n```'), 'foo();');
		assert.strictEqual(normalizeTabCompletionText('\nbar'), 'bar');
		assert.strictEqual(normalizeTabCompletionText('   '), '');
	});

	test('buildTabAcceptedEdit shapes Cursor afterTabFileEdit payload', () => {
		assert.deepStrictEqual(buildTabAcceptedEdit({
			insertText: '1;',
			startLineNumber: 1,
			startColumn: 11,
			endLineNumber: 1,
			endColumn: 11,
			replacedText: '',
			oldLine: 'const x = ',
		}), {
			old_string: '',
			new_string: '1;',
			range: {
				start_line_number: 1,
				start_column: 11,
				end_line_number: 1,
				end_column: 11,
			},
			old_line: 'const x = ',
			new_line: 'const x = 1;',
		});
	});
});
