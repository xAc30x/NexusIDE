/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { getCursorRuleTypeBadge } from '../../../browser/aiCustomization/promptsServiceCustomizationItemProvider.js';

suite('getCursorRuleTypeBadge', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('maps Cursor rule apply modes to list badges', () => {
		assert.deepStrictEqual(getCursorRuleTypeBadge('**', undefined).badge, 'Always Apply');
		assert.deepStrictEqual(getCursorRuleTypeBadge('**/*.ts', 'Typed files').badge, '**/*.ts');
		assert.ok(getCursorRuleTypeBadge('**/*.ts', undefined).badgeTooltip.includes('Auto Attached'));
		assert.deepStrictEqual(getCursorRuleTypeBadge(undefined, 'When reviewing PRs').badge, 'Agent Requested');
		assert.deepStrictEqual(getCursorRuleTypeBadge(undefined, '   ').badge, 'Manual');
		assert.deepStrictEqual(getCursorRuleTypeBadge(undefined, undefined).badge, 'Manual');
	});
});
