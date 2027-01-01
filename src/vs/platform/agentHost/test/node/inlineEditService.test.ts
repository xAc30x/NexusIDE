/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NullLogService } from '../../../log/common/log.js';
import { AgentHostWorkspaceTrustConfigKey } from '../../common/agentHostSchema.js';
import { AgentHostInlineEditService } from '../../node/inlineEdit/inlineEditService.js';

suite('AgentHostInlineEditService', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('refuses untrusted workspaces', async () => {
		const service = createService({ trust: { enabled: true, trustedUris: [] } });
		assert.deepStrictEqual(await service.edit({
			resource: URI.file('/tmp/a.ts').toString(),
			languageId: 'typescript',
			prompt: '<selection>x</selection>',
		}), {
			error: 'Inline edit is turned off in Restricted Mode. Trust this folder to use it.',
		});
	});

	test('uses Anthropic when ANTHROPIC_API_KEY is set', async () => {
		const file = URI.file('/tmp/trusted/a.ts');
		const service = createService({
			trust: { enabled: true, trustedUris: [URI.file('/tmp/trusted').toString()] },
			env: { ANTHROPIC_API_KEY: 'test-key' },
			fetch: async () => new Response(JSON.stringify({
				content: [{ type: 'text', text: '```ts\ny();\n```' }],
			}), { status: 200 }),
		});
		assert.deepStrictEqual(await service.edit({
			resource: file.toString(),
			languageId: 'typescript',
			prompt: '<selection>x();</selection>',
		}), { text: '```ts\ny();\n```' });
	});

	test('refuses Tab in Restricted Mode', async () => {
		const service = createService({ trust: { enabled: true, trustedUris: [] } });
		assert.deepStrictEqual(await service.edit({
			resource: URI.file('/tmp/a.ts').toString(),
			languageId: 'typescript',
			prompt: '<cursor>',
			kind: 'completion',
		}), {
			error: 'Tab is turned off in Restricted Mode. Trust this folder to use it.',
		});
	});
});

function createService(opts: {
	trust: { enabled: boolean; trustedUris: string[] };
	env?: NodeJS.ProcessEnv;
	fetch?: typeof globalThis.fetch;
}): AgentHostInlineEditService {
	const configurationService = {
		getRootValue(_schema: unknown, key: string) {
			if (key === AgentHostWorkspaceTrustConfigKey) {
				return opts.trust;
			}
			return undefined;
		},
	};
	return new AgentHostInlineEditService(
		configurationService as never,
		{ getAuthToken: () => undefined } as never,
		{ utilityChatCompletion: async () => { throw new Error('unexpected'); } } as never,
		new NullLogService(),
		opts.fetch ?? (async () => new Response('{}', { status: 500 })),
		opts.env ?? {},
	);
}
