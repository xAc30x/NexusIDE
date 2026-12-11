/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { evaluateApplyToPattern, PromptFileParser } from '../../../common/promptSyntax/promptFileParser.js';

suite('evaluateApplyToPattern', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const parser = new PromptFileParser();

	function headerFrom(content: string) {
		return parser.parse(URI.file('/workspace/.cursor/rules/rule.mdc'), content).header;
	}

	test('default uses applyTo', () => {
		const header = headerFrom('---\napplyTo: "**/*.ts"\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, 'default'), '**/*.ts');
	});

	test('claude defaults to ** when paths are absent', () => {
		const header = headerFrom('---\ndescription: style\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, 'claude'), '**');
	});

	test('cursor alwaysApply attaches everywhere', () => {
		const header = headerFrom('---\nalwaysApply: true\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, 'cursor'), '**');
	});

	test('cursor globs become the apply pattern', () => {
		const header = headerFrom('---\nglobs:\n  - "src/**"\n  - "lib/**"\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, 'cursor'), 'src/**, lib/**');
	});

	test('cursor description-only rules stay on-demand', () => {
		const header = headerFrom('---\ndescription: Only when the agent asks\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, 'cursor'), undefined);
	});

	test('boolean true still means claude for callers', () => {
		const header = headerFrom('---\npaths:\n  - "api/**"\n---\nbody\n');
		assert.strictEqual(evaluateApplyToPattern(header, true), 'api/**');
	});
});
