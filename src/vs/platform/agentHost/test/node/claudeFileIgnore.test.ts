/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { AGENT_FILE_IGNORE_DENY_MESSAGE } from '../../node/agentFileIgnore.js';
import { claudeFileIgnorePreToolUse, getClaudeFileIgnorePath, isClaudeToolCallDeniedByFileIgnore } from '../../node/claude/claudeFileIgnore.js';

suite('claudeFileIgnore', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('PreToolUse denies an ignored Read even when canUseTool would never run', async () => {
		const root = mkdtempSync(join(tmpdir(), 'claude-file-ignore-'));
		mkdirSync(join(root, 'secrets'));
		writeFileSync(join(root, '.cursorignore'), 'secrets/\n');
		writeFileSync(join(root, 'secrets', 'token.env'), 'SECRET=1\n');
		writeFileSync(join(root, 'ok.ts'), 'export {}\n');

		const denied = await claudeFileIgnorePreToolUse([root], 'Read', { file_path: join(root, 'secrets', 'token.env') });
		assert.deepStrictEqual(denied, {
			continue: false,
			stopReason: AGENT_FILE_IGNORE_DENY_MESSAGE,
			hookSpecificOutput: {
				hookEventName: 'PreToolUse',
				permissionDecision: 'deny',
				permissionDecisionReason: AGENT_FILE_IGNORE_DENY_MESSAGE,
			},
		});
		assert.strictEqual(await claudeFileIgnorePreToolUse([root], 'Read', { file_path: join(root, 'ok.ts') }), undefined);
	});

	test('checks every workspace folder, not only the first', async () => {
		const first = mkdtempSync(join(tmpdir(), 'claude-file-ignore-a-'));
		const second = mkdtempSync(join(tmpdir(), 'claude-file-ignore-b-'));
		mkdirSync(join(second, 'secrets'));
		writeFileSync(join(second, '.cursorignore'), 'secrets/\n');
		writeFileSync(join(second, 'secrets', 'token.env'), 'SECRET=1\n');

		assert.strictEqual(
			await isClaudeToolCallDeniedByFileIgnore([first, second], 'Read', { file_path: join(second, 'secrets', 'token.env') }),
			true,
		);
		assert.strictEqual(
			await isClaudeToolCallDeniedByFileIgnore([first], 'Read', { file_path: join(second, 'secrets', 'token.env') }),
			false,
		);
	});

	test('Instant Grep MCP Grep with an ignored path is denied; a search with no path is left to Instant Grep', async () => {
		const root = mkdtempSync(join(tmpdir(), 'claude-file-ignore-grep-'));
		mkdirSync(join(root, 'secrets'));
		writeFileSync(join(root, '.nexusignore'), 'secrets/\n');

		assert.strictEqual(getClaudeFileIgnorePath('mcp__instant_grep__Grep', { pattern: 'SECRET' }), undefined);
		assert.strictEqual(
			await isClaudeToolCallDeniedByFileIgnore([root], 'mcp__instant_grep__Grep', { pattern: 'SECRET' }),
			false,
		);
		assert.strictEqual(
			await isClaudeToolCallDeniedByFileIgnore([root], 'mcp__instant_grep__Grep', { pattern: 'SECRET', path: join(root, 'secrets') }),
			true,
		);
	});
});
