/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { suite, test, type TestContext } from 'node:test';
import { codiconDestinationPath, codiconSourcePath, copyCodicons } from '../codicons.ts';

function createTempRoot(t: TestContext): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codicons-test-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	return root;
}

suite('copyCodicons', () => {
	test('copies the font from node_modules into src, creating missing folders', t => {
		const root = createTempRoot(t);
		const font = Buffer.from([0x00, 0x01, 0x00, 0x00, 0x42]);
		fs.mkdirSync(path.dirname(path.join(root, codiconSourcePath)), { recursive: true });
		fs.writeFileSync(path.join(root, codiconSourcePath), font);

		copyCodicons(root);

		assert.deepStrictEqual(fs.readFileSync(path.join(root, codiconDestinationPath)), font);
	});

	test('replaces a stale font in src', t => {
		const root = createTempRoot(t);
		fs.mkdirSync(path.dirname(path.join(root, codiconSourcePath)), { recursive: true });
		fs.writeFileSync(path.join(root, codiconSourcePath), 'new');
		fs.mkdirSync(path.dirname(path.join(root, codiconDestinationPath)), { recursive: true });
		fs.writeFileSync(path.join(root, codiconDestinationPath), 'old');

		copyCodicons(root);

		assert.strictEqual(fs.readFileSync(path.join(root, codiconDestinationPath), 'utf8'), 'new');
	});

	test('throws and writes nothing when the font is not installed', t => {
		const root = createTempRoot(t);

		assert.throws(() => copyCodicons(root), /codicon\.ttf not found .*pnpm install/);
		assert.strictEqual(fs.existsSync(path.join(root, codiconDestinationPath)), false);
	});
});
