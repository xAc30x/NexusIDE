/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { AGENT_FILE_IGNORE_DENY_MESSAGE, agentFileIgnoreRelativePath, isAgentFileToolPathIgnored, isAgentFileToolPathIgnoredInAnyRoot, isIgnoredByAgentIgnoreTexts } from '../../node/agentFileIgnore.js';

suite('agentFileIgnore', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('agentFileIgnoreRelativePath is undefined outside the workspace', () => {
		assert.strictEqual(agentFileIgnoreRelativePath('/work', '/tmp/inner.txt'), undefined);
		assert.strictEqual(agentFileIgnoreRelativePath('/work', '/work/src/a.ts'), 'src/a.ts');
	});

	test('matches .cursorignore patterns like Cursor agent file tools', () => {
		assert.strictEqual(isIgnoredByAgentIgnoreTexts('secrets/token.env', ['secrets/\n']), true);
		assert.strictEqual(isIgnoredByAgentIgnoreTexts('src/app.ts', ['secrets/\n*.env\n']), false);
		assert.strictEqual(isIgnoredByAgentIgnoreTexts('keep.env', ['*.env\n']), true);
	});

	test('nexusignore can re-include what cursorignore excludes', () => {
		assert.strictEqual(
			isIgnoredByAgentIgnoreTexts('keep.env', ['*.env\n', '!keep.env\n']),
			false,
		);
	});

	test('isAgentFileToolPathIgnored reads root ignore files from disk', async () => {
		const root = mkdtempSync(join(tmpdir(), 'agent-file-ignore-'));
		mkdirSync(join(root, 'secrets'));
		writeFileSync(join(root, '.cursorignore'), 'secrets/\n');
		writeFileSync(join(root, 'secrets', 'a.env'), 'x=1\n');
		writeFileSync(join(root, 'ok.ts'), 'export {}\n');

		assert.strictEqual(await isAgentFileToolPathIgnored(root, join(root, 'secrets', 'a.env')), true);
		assert.strictEqual(await isAgentFileToolPathIgnored(root, 'secrets/a.env'), true);
		assert.strictEqual(await isAgentFileToolPathIgnored(root, 'secrets'), true);
		assert.strictEqual(await isAgentFileToolPathIgnored(root, join(root, 'ok.ts')), false);
		assert.strictEqual(await isAgentFileToolPathIgnored(root, join(root, '..', 'outside.ts')), false);
	});

	test('deny message is Cursor-shaped', () => {
		assert.ok(AGENT_FILE_IGNORE_DENY_MESSAGE.includes('.cursorignore'));
	});

	test('isAgentFileToolPathIgnoredInAnyRoot checks every workspace folder', async () => {
		const first = mkdtempSync(join(tmpdir(), 'agent-file-ignore-a-'));
		const second = mkdtempSync(join(tmpdir(), 'agent-file-ignore-b-'));
		mkdirSync(join(second, 'secrets'));
		writeFileSync(join(second, '.nexusignore'), 'secrets/\n');
		writeFileSync(join(second, 'secrets', 'a.env'), 'x=1\n');

		assert.strictEqual(await isAgentFileToolPathIgnoredInAnyRoot([first, second], join(second, 'secrets', 'a.env')), true);
		assert.strictEqual(await isAgentFileToolPathIgnoredInAnyRoot([first], join(second, 'secrets', 'a.env')), false);
	});
});

