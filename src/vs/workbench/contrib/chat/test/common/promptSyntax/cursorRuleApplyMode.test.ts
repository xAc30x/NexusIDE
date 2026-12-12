/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { applyCursorRuleModeToContent, getCursorRuleApplyMode, getCursorRuleApplyModeLabel } from '../../../common/promptSyntax/cursorRuleApplyMode.js';

suite('cursorRuleApplyMode', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('getCursorRuleApplyMode mirrors Cursor type picker', () => {
		assert.strictEqual(getCursorRuleApplyMode('**', undefined), 'always');
		assert.strictEqual(getCursorRuleApplyMode('**/*.ts', 'typed'), 'auto');
		assert.strictEqual(getCursorRuleApplyMode(undefined, 'When reviewing'), 'agent');
		assert.strictEqual(getCursorRuleApplyMode(undefined, undefined), 'manual');
	});

	test('getCursorRuleApplyModeLabel matches Cursor Settings labels', () => {
		assert.strictEqual(getCursorRuleApplyModeLabel('always'), 'Always Apply');
		assert.strictEqual(getCursorRuleApplyModeLabel('auto'), 'Auto Attached');
		assert.strictEqual(getCursorRuleApplyModeLabel('agent'), 'Agent Requested');
		assert.strictEqual(getCursorRuleApplyModeLabel('manual'), 'Manual');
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
		const agent = applyCursorRuleModeToContent(input, 'agent', { description: 'When reviewing PRs' });
		assert.ok(!agent.includes('alwaysApply:'));
		assert.ok(!agent.includes('globs:'));
		assert.match(agent, /^description:\s*"?When reviewing PRs"?$/m);
		assert.strictEqual(getCursorRuleApplyMode(undefined, 'When reviewing PRs'), 'agent');

		const manual = applyCursorRuleModeToContent(input, 'manual');
		assert.ok(!manual.includes('alwaysApply:'));
		assert.ok(!manual.includes('globs:'));
		assert.ok(!manual.includes('description:'));
		assert.strictEqual(getCursorRuleApplyMode(undefined, undefined), 'manual');
	});

	test('applyCursorRuleModeToContent defaults Agent Requested description when omitted', () => {
		const out = applyCursorRuleModeToContent('Body only\n', 'agent');
		assert.match(out, /^description:\s*"?Agent-requested rule"?$/m);
	});
});
