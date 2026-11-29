/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Language, Node, Parser } from '@vscode/tree-sitter-wasm';
import * as fs from 'fs';
import { URI } from '../../../../base/common/uri.js';
import { getAppNodeModulesUri } from '../appNodeModules.js';

/** Parses file text with the grammars that ship in `@vscode/tree-sitter-wasm`, loading each grammar once. */
export interface ICodebaseIndexParser {
	/** Parses `text` and calls `use` with the tree, which is freed afterwards. Returns `undefined` when the grammar fails to load or parse. */
	parse<T>(grammar: string, text: string, use: (root: Node) => T): Promise<T | undefined>;
}

/** The folder holding `tree-sitter.js` and the grammar `.wasm` files. Resolve it on the host thread: it needs `FileAccess`. */
export function getCodebaseIndexTreeSitterRoot(): string {
	return URI.joinPath(getAppNodeModulesUri(), '@vscode', 'tree-sitter-wasm', 'wasm').fsPath;
}

/**
 * Loads tree-sitter like `commandAutoApprover.ts`: `Parser.init` and `Language.load` mutate the WASM state of the
 * thread, so this runs once per worker thread. The module is imported by path because a worker thread has neither the
 * host's `FileAccess` root nor its module lookup.
 */
export async function createCodebaseIndexParser(treeSitterRoot: string = getCodebaseIndexTreeSitterRoot()): Promise<ICodebaseIndexParser> {
	const moduleRoot = URI.file(treeSitterRoot);
	const { default: TreeSitter } = await import(URI.joinPath(moduleRoot, 'tree-sitter.js').toString()) as { default: typeof import('@vscode/tree-sitter-wasm') };
	const wasmPath = URI.joinPath(moduleRoot, 'tree-sitter.wasm').fsPath;
	await TreeSitter.Parser.init({ locateFile: () => wasmPath });
	const parser: Parser = new TreeSitter.Parser();
	const languages = new Map<string, Promise<Language | undefined>>();
	const loadLanguage = (grammar: string) => {
		let language = languages.get(grammar);
		if (!language) {
			language = (async () => {
				try {
					const grammarWasm = await fs.promises.readFile(URI.joinPath(moduleRoot, `tree-sitter-${grammar}.wasm`).fsPath);
					return await TreeSitter.Language.load(new Uint8Array(grammarWasm.buffer, grammarWasm.byteOffset, grammarWasm.byteLength));
				} catch {
					return undefined;
				}
			})();
			languages.set(grammar, language);
		}
		return language;
	};
	return {
		async parse(grammar, text, use) {
			const language = await loadLanguage(grammar);
			if (!language) {
				return undefined;
			}
			parser.setLanguage(language);
			const tree = parser.parse(text);
			if (!tree) {
				return undefined;
			}
			try {
				return use(tree.rootNode);
			} finally {
				tree.delete();
			}
		},
	};
}
