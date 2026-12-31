/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IAgentHostService } from '../../../../../platform/agentHost/common/agentService.js';
import { requestInlineEdit } from '../../common/nexusInlineEditRequest.js';

suite('NexusInlineEditRequest', () => {

	ensureNoDisposablesAreLeakedInTestSuite();
	const resource = URI.file('/tmp/file.ts');

	test('uses the Agent Host when it returns text', async () => {
		const host = {
			requestInlineEdit: async () => ({ text: '```ts\nok();\n```' }),
		} as unknown as IAgentHostService;
		assert.deepStrictEqual(await requestInlineEdit(host, { resource, languageId: 'typescript', prompt: 'p' }, CancellationToken.None), {
			ok: true,
			value: '```ts\nok();\n```',
		});
	});

	test('fails clearly when the host lacks inline edit', async () => {
		const host = { requestInlineEdit: undefined } as IAgentHostService;
		const result = await requestInlineEdit(host, { resource, languageId: 'typescript', prompt: 'p' }, CancellationToken.None);
		assert.strictEqual(result.ok, false);
		assert.ok(result.error?.includes('Agent Host'));
	});

	test('surfaces host errors without a CLI fallback', async () => {
		const host = {
			requestInlineEdit: async () => ({ error: 'does not support inline edit' }),
		} as unknown as IAgentHostService;
		assert.deepStrictEqual(
			await requestInlineEdit(host, { resource, languageId: 'typescript', prompt: 'p' }, CancellationToken.None),
			{ ok: false, error: 'does not support inline edit' },
		);
	});

	test('cancelling after the host returns reports Cancelled', async () => {
		const cts = new CancellationTokenSource();
		const host = {
			requestInlineEdit: async () => {
				cts.cancel();
				return { text: 'too late' };
			},
		} as unknown as IAgentHostService;
		assert.deepStrictEqual(
			await requestInlineEdit(host, { resource, languageId: 'typescript', prompt: 'p' }, cts.token),
			{ ok: false, error: 'Cancelled.' },
		);
		cts.dispose();
	});
});
