/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { isIgnoredTabPath, parseTabCompletionReply } from '../../common/nexusTabCompletion.js';

suite('NexusTabCompletion', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('parses JSON completions, next-edit replies, and fenced fallbacks', () => {
		assert.deepStrictEqual(parseTabCompletionReply('{"completion":"return sum;\\n}"}'), { completion: 'return sum;\n}' });
		assert.deepStrictEqual(parseTabCompletionReply('{"nextEdit":{"line":4,"text":"\\treturn sum;"}}'), { nextEdit: { line: 4, text: '\treturn sum;' } });
		assert.deepStrictEqual(parseTabCompletionReply('```ts\nfoo()\n```'), { completion: 'foo()' });
	});

	test('skips ignored paths used by Tab', () => {
		assert.strictEqual(isIgnoredTabPath('/repo/node_modules/lib/index.js'), true);
		assert.strictEqual(isIgnoredTabPath('/repo/src/app.ts'), false);
	});
});
