/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { suite, test } from 'node:test';
import { NOT_APPLICABLE, STEPS, listBuildTestFiles, readBuildTestGlobs, skipArgs } from '../../nexus/check.ts';

suite('NexusIDE check', () => {

	const notApplicable = [
		{ file: 'lib/test/a.test.ts', tests: ['reads (pr.yml)', 'the "<OS>" checks'], reason: 'they read pr.yml' },
	];
	const sources: Record<string, string> = {
		'lib/test/a.test.ts': `test('reads (pr.yml)', () => { });\ntest('the "<OS>" checks', () => { });\n`,
	};

	test('lists the build tests, with the tests to skip', () => {
		assert.deepStrictEqual({
			globs: readBuildTestGlobs({ scripts: { test: 'node --test \'{lib,npm}/**/*.test.ts\' \'../x/*.test.ts\'' } }),
			files: listBuildTestFiles(['lib\\test\\c.test.ts', 'lib/test/a.test.ts'], notApplicable, file => sources[file]),
			skipArgs: skipArgs(notApplicable),
		}, {
			globs: ['{lib,npm}/**/*.test.ts', '../x/*.test.ts'],
			files: ['lib/test/a.test.ts', 'lib/test/c.test.ts'],
			skipArgs: ['--test-skip-pattern=^reads \\(pr\\.yml\\)$', '--test-skip-pattern=^the "<OS>" checks$'],
		});
	});

	test('fails when the test script changes shape or the list goes stale', () => {
		assert.throws(() => readBuildTestGlobs({ scripts: { test: 'mocha lib' } }), /changed shape/);
		assert.throws(() => listBuildTestFiles(['lib/test/c.test.ts'], notApplicable, file => sources[file]), /lib\/test\/a\.test\.ts is listed as not applicable/);
		assert.throws(() => listBuildTestFiles(['lib/test/a.test.ts'], notApplicable, () => `test('reads (pr.yml)', () => { });`), /"the "<OS>" checks" is listed as not applicable/);
	});

	test('every build test listed as not applicable exists', () => {
		const build = path.join(import.meta.dirname, '..', '..');
		const globs = readBuildTestGlobs(JSON.parse(fs.readFileSync(path.join(build, 'package.json'), 'utf8')));
		assert.doesNotThrow(() => listBuildTestFiles(fs.globSync(globs, { cwd: build }), NOT_APPLICABLE, file => fs.readFileSync(path.join(build, file), 'utf8')));
	});

	test('every step runs on Linux, and only the build tests are left out on Windows, as upstream does', () => {
		const leftOut = (platform: NodeJS.Platform) => STEPS.filter(step => step.notOn?.platforms.includes(platform)).map(step => step.id);
		assert.deepStrictEqual({ linux: leftOut('linux'), win32: leftOut('win32') }, { linux: [], win32: ['build-tests'] });
	});
});
