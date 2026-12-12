/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { applyCursorRuleModeToContent, getCursorRuleApplyMode } from '../../../common/promptSyntax/cursorRuleApplyMode.js';

suite('cursorRuleApplyMode', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('getCursorRuleApplyMode mirrors Cursor type picker', () => {
		assert.strictEqual(getCursorRuleApplyMode('**', undefined), 'always');
		assert.strictEqual(getCursorRuleApplyMode('**/*.ts', 'typed'), 'auto');
		assert.strictEqual(getCursorRuleApplyMode(undefined, 'When reviewing'), 'agent');
		assert.strictEqual(getCursorRuleApplyMode(undefined, undefined), 'manual');
	});

	test('applyCursorRuleModeToContent sets alwaysApply and clears globs', () => {
		const input = [
			'---',
			'description: Style',
			'globs: "**/*.ts"',
			'---',
			'Use tabs.',
			'',
		].join('\n');
		const out = applyCursorRuleModeToContent(input, 'always');
		assert.ok(out.includes('alwaysApply: true'));
		assert.ok(!out.includes('globs:'));
		assert.ok(out.includes('description: Style'));
		assert.ok(out.includes('Use tabs.'));
	});

	test('applyCursorRuleModeToContent writes globs for Auto Attached', () => {
		const input = [
			'---',
			'alwaysApply: true',
			'---',
			'Body',
			'',
		].join('\n');
		const out = applyCursorRuleModeToContent(input, 'auto', { globs: 'src/**/*.ts' });
		assert.ok(!out.includes('alwaysApply:'));
		assert.ok(out.includes('globs:'));
		assert.ok(out.includes('src/**/*.ts'));
	});

	test('applyCursorRuleModeToContent clears apply keys for Agent Requested and Manual', () => {
		const input = [
			'---',
			'description: Review help',
			'alwaysApply: true',
			'globs: "**/*"',
			'---',
			'Help review.',
			'',
		].join('\n');
		const agent = applyCursorRuleModeToContent(input, 'agent');
		assert.ok(!agent.includes('alwaysApply:'));
		assert.ok(!agent.includes('globs:'));
		assert.ok(agent.includes('description: Review help'));

		const manual = applyCursorRuleModeToContent(input, 'manual');
		assert.ok(!manual.includes('alwaysApply:'));
		assert.ok(!manual.includes('globs:'));
	});
});
