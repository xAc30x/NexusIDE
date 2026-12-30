/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { cosineSimilarity, mixLexicalAndEmbeddingHits } from '../../node/codebaseIndex/codebaseIndexEmbeddings.js';
import { CodebaseIndexEngine } from '../../node/codebaseIndex/codebaseIndexEngine.js';
import type { ICodebaseIndexHit } from '../../node/codebaseIndex/codebaseIndexProtocol.js';

suite('CodebaseIndexEmbeddings', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('cosineSimilarity is 1 for identical vectors and 0 for orthogonal ones', () => {
		assert.strictEqual(cosineSimilarity([1, 0], [1, 0]), 1);
		assert.strictEqual(cosineSimilarity([1, 0], [0, 1]), 0);
		assert.strictEqual(cosineSimilarity([], [1]), 0);
		assert.ok(cosineSimilarity([1, 1], [1, 0]) > 0.7);
	});

	test('mixLexicalAndEmbeddingHits ranks a strong embedding match above a weak lexical one', () => {
		const lexical: ICodebaseIndexHit[] = [
			{ relativePath: 'a.ts', startLine: 1, endLine: 2, score: 1, symbol: 'weak' },
			{ relativePath: 'b.ts', startLine: 1, endLine: 2, score: 0.1, symbol: 'strong' },
		];
		const embedding: ICodebaseIndexHit[] = [
			{ relativePath: 'b.ts', startLine: 1, endLine: 2, score: 0.99, symbol: 'strong' },
			{ relativePath: 'a.ts', startLine: 1, endLine: 2, score: 0.01, symbol: 'weak' },
		];
		const mixed = mixLexicalAndEmbeddingHits(lexical, embedding).sort((a, b) => b.score - a.score);
		assert.strictEqual(mixed[0].symbol, 'strong');
		assert.deepStrictEqual(mixLexicalAndEmbeddingHits(lexical, []), lexical);
	});

	test('engine search mixes embeddings when a query vector is provided', async () => {
		const engine = new CodebaseIndexEngine(undefined);
		engine.load('folder', [{
			relativePath: 'alpha.ts',
			chunksJson: JSON.stringify([{ startLine: 1, endLine: 1, text: 'alpha helper', symbol: 'alpha', embedding: [1, 0] }]),
		}, {
			relativePath: 'beta.ts',
			chunksJson: JSON.stringify([{ startLine: 1, endLine: 1, text: 'unrelated tokens xyz', symbol: 'beta', embedding: [0, 1] }]),
		}]);

		const lexicalOnly = engine.search('folder', 'unrelated tokens xyz', 2, undefined);
		assert.strictEqual(lexicalOnly[0].symbol, 'beta');

		const mixed = engine.search('folder', 'unrelated tokens xyz', 2, undefined, [1, 0]);
		assert.strictEqual(mixed[0].symbol, 'alpha');
	});
});
