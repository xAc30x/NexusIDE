/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { diffPillMotionKeys, pillMotionKeys } from '../../common/nexusPillMotion.js';

suite('NexusPillMotion', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('first sight of a container does not count as pills being added', () => {
		assert.deepStrictEqual(diffPillMotionKeys(undefined, pillMotionKeys(['Attached file, a.ts'])), { added: [], removed: [] });
	});

	test('reports only the pills that appeared or left', () => {
		const previous = pillMotionKeys(['Attached file, a.ts', 'Attached file, b.ts']);
		const current = pillMotionKeys(['Attached file, a.ts', 'Attached file, c.ts']);
		assert.deepStrictEqual(diffPillMotionKeys(previous, current), {
			added: ['0:Attached file, c.ts'],
			removed: ['0:Attached file, b.ts'],
		});
	});

	test('two pills with the same label stay distinct', () => {
		assert.deepStrictEqual(pillMotionKeys(['Attached file, a.ts', 'Attached file, a.ts']), [
			'0:Attached file, a.ts',
			'1:Attached file, a.ts',
		]);
		assert.deepStrictEqual(
			diffPillMotionKeys(pillMotionKeys(['Attached file, a.ts']), pillMotionKeys(['Attached file, a.ts', 'Attached file, a.ts'])),
			{ added: ['1:Attached file, a.ts'], removed: [] },
		);
	});
});
