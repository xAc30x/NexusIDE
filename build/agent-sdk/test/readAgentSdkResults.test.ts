/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { suite, test } from 'node:test';
import { getSdks, readAgentSdkResults, type IAgentSdkResults } from '../common.ts';

suite('readAgentSdkResults', () => {
	test('returns empty object when AGENT_SDK_RESULTS_FILE is unset', () => {
		const previous = process.env.AGENT_SDK_RESULTS_FILE;
		delete process.env.AGENT_SDK_RESULTS_FILE;
		try {
			assert.deepStrictEqual(readAgentSdkResults(), {});
		} finally {
			if (previous === undefined) {
				delete process.env.AGENT_SDK_RESULTS_FILE;
			} else {
				process.env.AGENT_SDK_RESULTS_FILE = previous;
			}
		}
	});

	test('returns empty object when the results file is missing', () => {
		const previous = process.env.AGENT_SDK_RESULTS_FILE;
		process.env.AGENT_SDK_RESULTS_FILE = path.join(os.tmpdir(), `missing-agent-sdk-results-${Date.now()}.json`);
		try {
			assert.deepStrictEqual(readAgentSdkResults(), {});
		} finally {
			if (previous === undefined) {
				delete process.env.AGENT_SDK_RESULTS_FILE;
			} else {
				process.env.AGENT_SDK_RESULTS_FILE = previous;
			}
		}
	});

	test('loads stamped Claude/Codex entries for packageTask', () => {
		const previous = process.env.AGENT_SDK_RESULTS_FILE;
		const filePath = path.join(os.tmpdir(), `agent-sdk-results-${Date.now()}.json`);
		const stamped: IAgentSdkResults = {
			claude: {
				version: '0.3.304',
				urlTemplate: 'https://example.test/claude-${version}-${sdkTarget}.tgz',
			},
			codex: {
				version: '1.2.3',
				urlTemplate: 'https://example.test/codex-${version}-${sdkTarget}.tgz',
			},
		};
		fs.writeFileSync(filePath, JSON.stringify(stamped));
		process.env.AGENT_SDK_RESULTS_FILE = filePath;
		try {
			assert.deepStrictEqual(readAgentSdkResults(), stamped);
		} finally {
			fs.unlinkSync(filePath);
			if (previous === undefined) {
				delete process.env.AGENT_SDK_RESULTS_FILE;
			} else {
				process.env.AGENT_SDK_RESULTS_FILE = previous;
			}
		}
	});
});

suite('getSdks', () => {
	test('discovers Claude and Codex packaging agents', () => {
		const sdks = getSdks();
		assert.ok(sdks.includes('claude'), `expected claude in ${sdks.join(',')}`);
		assert.ok(sdks.includes('codex'), `expected codex in ${sdks.join(',')}`);
	});
});
