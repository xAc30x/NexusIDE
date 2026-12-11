/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IAgentHostService } from '../../../../../platform/agentHost/common/agentService.js';
import { INLINE_EDIT_PROVIDER_ID, requestInlineEdit, requestInlineEditViaAIService } from '../../common/nexusInlineEditRequest.js';
import { nextStream, TestAIService } from './testAIService.js';

suite('NexusInlineEditRequest', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let ai: TestAIService;
	const resource = URI.file('/tmp/file.ts');

	setup(() => {
		ai = store.add(new TestAIService());
		ai.providers = [
			{ id: 'echo', displayName: 'Echo', kind: 'cli', available: true },
			{ id: INLINE_EDIT_PROVIDER_ID, displayName: 'Claude', kind: 'cli', available: true },
		];
	});

	function hostWithoutInlineEdit(): IAgentHostService {
		return { requestInlineEdit: undefined } as IAgentHostService;
	}

	test('uses the Agent Host when it returns text', async () => {
		const host = {
			requestInlineEdit: async () => ({ text: '```ts\nok();\n```' }),
		} as unknown as IAgentHostService;
		assert.deepStrictEqual(await requestInlineEdit(host, ai, { resource, languageId: 'typescript', prompt: 'p' }, CancellationToken.None), {
			ok: true,
			value: '```ts\nok();\n```',
		});
		assert.deepStrictEqual(ai.requests, []);
	});

	test('falls back to Claude CLI when the host lacks the capability', async () => {
		const stream = nextStream(ai);
		const reply = requestInlineEdit(hostWithoutInlineEdit(), ai, { resource, languageId: 'typescript', prompt: 'the prompt' }, CancellationToken.None);
		const streamId = await stream;
		ai.hub.appendText(streamId, '```ts\n');
		ai.hub.appendText(streamId, 'x();\n```');
		ai.hub.end(streamId, 'completed');
		assert.deepStrictEqual(await reply, { ok: true, value: '```ts\nx();\n```' });
		assert.deepStrictEqual(ai.requests.map(r => [r.providerId, r.mode, r.prompt]), [[INLINE_EDIT_PROVIDER_ID, 'edit', 'the prompt']]);
	});

	test('Claude CLI path sends edit mode and returns the whole reply', async () => {
		const stream = nextStream(ai);
		const reply = requestInlineEditViaAIService(ai, 'the prompt', CancellationToken.None);
		const streamId = await stream;
		ai.hub.appendText(streamId, '```ts\n');
		ai.hub.appendText(streamId, 'x();\n```');
		ai.hub.end(streamId, 'completed');
		assert.deepStrictEqual(await reply, { ok: true, value: '```ts\nx();\n```' });
		assert.deepStrictEqual(ai.requests.map(r => [r.providerId, r.mode, r.prompt, r.workingDirectory]), [[INLINE_EDIT_PROVIDER_ID, 'edit', 'the prompt', undefined]]);
		assert.ok(ai.requests[0].threadId.startsWith('nexus-inline-edit-'));
	});

	test('reads chunks it got no event for', async () => {
		ai.deliverEvents = false;
		const stream = nextStream(ai);
		const reply = requestInlineEditViaAIService(ai, 'p', CancellationToken.None);
		const streamId = await stream;
		ai.hub.appendText(streamId, 'late');
		ai.hub.end(streamId, 'completed');
		assert.deepStrictEqual(await reply, { ok: true, value: 'late' });
	});

	test('refuses to run when Claude is missing or unavailable, never falling back to another provider', async () => {
		ai.providers = [{ id: 'echo', displayName: 'Echo', kind: 'cli', available: true }, { id: INLINE_EDIT_PROVIDER_ID, displayName: 'Claude', kind: 'cli', available: false }];
		const result = await requestInlineEditViaAIService(ai, 'p', CancellationToken.None);
		assert.strictEqual(result.ok, false);
		assert.deepStrictEqual(ai.requests, []);
	});

	test('reports a failed run and a send error', async () => {
		const stream = nextStream(ai);
		const failing = requestInlineEditViaAIService(ai, 'p', CancellationToken.None);
		ai.hub.end(await stream, 'failed', 'claude exited with code 1');
		assert.deepStrictEqual(await failing, { ok: false, error: 'claude exited with code 1' });

		ai.sendResponse = async () => ({ ok: false, error: 'Thread busy' });
		assert.deepStrictEqual(await requestInlineEditViaAIService(ai, 'p', CancellationToken.None), { ok: false, error: 'Thread busy' });
	});

	test('cancelling stops the run and returns at once', async () => {
		const cts = store.add(new CancellationTokenSource());
		const stream = nextStream(ai);
		const reply = requestInlineEditViaAIService(ai, 'p', cts.token);
		await stream;
		cts.cancel();
		assert.deepStrictEqual(await reply, { ok: false, error: 'Cancelled.' });
		assert.deepStrictEqual(ai.cancelledThreads, [ai.requests[0].threadId]);
	});

	test('reports a reply with missing chunks instead of returning part of it', async () => {
		const stream = nextStream(ai);
		const reply = requestInlineEditViaAIService(ai, 'p', CancellationToken.None);
		await stream;
		ai.readResponse = async () => ({ ok: true, value: { streamId: ai.streamIds[0], chunks: [], nextCursor: 3, done: false, truncated: true } });
		assert.strictEqual((await reply).ok, false);
	});
});
