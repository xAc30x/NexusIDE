/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Node } from '@vscode/tree-sitter-wasm';

/** One searchable span of a file. Lines are 1-based and inclusive. */
export interface ICodebaseIndexChunk {
	readonly startLine: number;
	readonly endLine: number;
	/** The declared name when the chunk is a symbol, such as a function or class. */
	readonly symbol?: string;
	/** The text that is scored. It is not returned to agents, which get the file's current lines instead. */
	readonly text: string;
	/** Optional dense vector from the embeddings server (index v2). Absent when embeddings are off. */
	readonly embedding?: readonly number[];
}

/** Tree-sitter grammar file (in `@vscode/tree-sitter-wasm/wasm`) for each indexed file extension. */
const GRAMMAR_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
	['ts', 'typescript'], ['mts', 'typescript'], ['cts', 'typescript'],
	['tsx', 'tsx'],
	['js', 'javascript'], ['mjs', 'javascript'], ['cjs', 'javascript'], ['jsx', 'javascript'],
	['py', 'python'],
	['go', 'go'],
	['rs', 'rust'],
	['java', 'java'],
	['c', 'cpp'], ['h', 'cpp'], ['cc', 'cpp'], ['cpp', 'cpp'], ['cxx', 'cpp'], ['hpp', 'cpp'], ['hh', 'cpp'],
	['cs', 'c-sharp'],
]);

/** The grammars the index loads. `build/.moduleignore` must keep each of their `.wasm` files. */
export const CODEBASE_INDEX_GRAMMARS: readonly string[] = [...new Set(GRAMMAR_BY_EXTENSION.values())];

/** The grammar for a file path, or `undefined` when the file is chunked by lines only. */
export function getCodebaseIndexGrammar(path: string): string | undefined {
	const dot = path.lastIndexOf('.');
	return dot === -1 ? undefined : GRAMMAR_BY_EXTENSION.get(path.slice(dot + 1).toLowerCase());
}

/** Lines per chunk outside symbols, and the most lines of one symbol that are scored. */
const LINE_WINDOW = 50;
const MAX_SYMBOL_LINES = 200;

/**
 * Node types that declare a named symbol across the indexed grammars, for example `function_declaration`,
 * `method_definition`, `class_specifier` or `impl_item`. A matching node must also have a `name` field.
 */
const DECLARATION_TYPE = /(?:^|_)(?:function|method|class|interface|struct|enum|trait|impl|module|namespace|type_alias|record|constructor)(?:_(?:declaration|definition|item|specifier|signature))?$/;

/** Names a declaration node, or `undefined` when it is not one. C and C++ functions are named through their declarator. */
function getDeclarationName(node: Node): string | undefined {
	if (!DECLARATION_TYPE.test(node.type)) {
		return undefined;
	}
	let name = node.childForFieldName('name');
	if (!name) {
		let declarator = node.childForFieldName('declarator');
		while (declarator && !name) {
			name = declarator.type.endsWith('identifier') ? declarator : declarator.childForFieldName('name');
			declarator = declarator.childForFieldName('declarator');
		}
	}
	return name?.text || undefined;
}

/**
 * Splits a parsed file into chunks: one per declared symbol, nested symbols included, plus line windows over the
 * lines that no top-level symbol covers, such as imports and top-level statements.
 */
export function chunkSyntaxTree(root: Node, lines: readonly string[]): ICodebaseIndexChunk[] {
	const chunks: ICodebaseIndexChunk[] = [];
	const covered: Array<[number, number]> = [];
	const visit = (node: Node, depth: number) => {
		const symbol = getDeclarationName(node);
		if (symbol) {
			const startLine = node.startPosition.row + 1;
			const endLine = node.endPosition.row + 1;
			chunks.push({ startLine, endLine, symbol, text: symbol + '\n' + lines.slice(startLine - 1, Math.min(endLine, startLine - 1 + MAX_SYMBOL_LINES)).join('\n') });
			if (depth === 0) {
				covered.push([startLine, endLine]);
			}
		}
		for (const child of node.namedChildren) {
			if (child) {
				visit(child, symbol ? depth + 1 : depth);
			}
		}
	};
	visit(root, 0);
	chunks.push(...chunkUncoveredLines(lines, covered));
	return chunks.sort((a, b) => a.startLine - b.startLine);
}

/** Splits a file into line windows, skipping the 1-based inclusive ranges in `covered` (sorted or not). */
export function chunkUncoveredLines(lines: readonly string[], covered: ReadonlyArray<readonly [number, number]> = []): ICodebaseIndexChunk[] {
	const isCovered = new Uint8Array(lines.length + 2);
	for (const [start, end] of covered) {
		isCovered.fill(1, start, end + 1);
	}
	const chunks: ICodebaseIndexChunk[] = [];
	let start = 0;
	const flush = (end: number) => {
		const text = lines.slice(start - 1, end).join('\n');
		if (text.trim()) {
			chunks.push({ startLine: start, endLine: end, text });
		}
		start = 0;
	};
	for (let line = 1; line <= lines.length; line++) {
		if (isCovered[line]) {
			if (start) {
				flush(line - 1);
			}
			continue;
		}
		if (!start) {
			start = line;
		}
		if (line - start + 1 === LINE_WINDOW) {
			flush(line);
		}
	}
	if (start) {
		flush(lines.length);
	}
	return chunks;
}
