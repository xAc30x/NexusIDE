/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure helpers for Cursor-like Tab ghost-text autocomplete (ADR 0003: Agent Host engine).
 * Trust and enablement are decided in the workbench; ignore rules are enforced on the host.
 */

export const NEXUS_TAB_COMPLETIONS_SETTING_ID = 'nexus.tabCompletions.enabled';

/** Max characters of prefix/suffix sent to the host (keeps latency and tokens bounded). */
export const NEXUS_TAB_CONTEXT_CHAR_LIMIT = 4_000;

export interface INexusTabCompletionGateInput {
	readonly enabled: boolean;
	readonly workspaceTrusted: boolean;
	readonly modelWritable: boolean;
}

export type NexusTabCompletionGateReason = 'disabled' | 'untrusted' | 'readonly' | undefined;

/**
 * Cursor Tab {@code workspace_roots}: the current file's folder first, then
 * every other file-scheme workspace folder, without duplicates.
 */
export function cursorTabWorkspaceRoots(currentFolder: string | undefined, folders: readonly string[]): string[] {
	const roots: string[] = [];
	for (const folder of [currentFolder, ...folders]) {
		const trimmed = folder?.trim();
		if (trimmed && !roots.includes(trimmed)) {
			roots.push(trimmed);
		}
	}
	return roots;
}

export function nexusTabCompletionGateReason(input: INexusTabCompletionGateInput): NexusTabCompletionGateReason {
	if (!input.enabled) {
		return 'disabled';
	}
	if (!input.workspaceTrusted) {
		return 'untrusted';
	}
	if (!input.modelWritable) {
		return 'readonly';
	}
	return undefined;
}

export function clipTabContext(text: string, limit = NEXUS_TAB_CONTEXT_CHAR_LIMIT): string {
	if (text.length <= limit) {
		return text;
	}
	return text.slice(text.length - limit);
}

export function clipTabSuffix(text: string, limit = NEXUS_TAB_CONTEXT_CHAR_LIMIT): string {
	if (text.length <= limit) {
		return text;
	}
	return text.slice(0, limit);
}

/** System rules for a fill-in-the-middle style ghost-text completion. */
export function buildTabCompletionSystemPrompt(languageId: string | undefined): string {
	const language = languageId && languageId !== 'plaintext' ? languageId : 'code';
	return [
		`You are a code completion engine for ${language}.`,
		'Complete the code at the cursor. Reply with only the code to insert at the cursor — no markdown fences, no explanation, no repeating the prefix.',
		'Prefer a short completion (one statement or a few lines). Stop at a natural boundary.',
	].join(' ');
}

export function buildTabCompletionUserPrompt(prefix: string, suffix: string): string {
	return [
		'<prefix>',
		prefix,
		'</prefix>',
		'<suffix>',
		suffix,
		'</suffix>',
		'Insert text that belongs between prefix and suffix:',
	].join('\n');
}

/** Cursor afterTabFileEdit edit entry (1-based range columns/lines). */
export interface ITabAcceptedEdit {
	readonly old_string: string;
	readonly new_string: string;
	readonly range: {
		readonly start_line_number: number;
		readonly start_column: number;
		readonly end_line_number: number;
		readonly end_column: number;
	};
	readonly old_line: string;
	readonly new_line: string;
}

/**
 * Build a Cursor-shaped afterTabFileEdit entry for an accepted Tab insert.
 * Monaco ranges are 1-based; `replacedText` is the text that occupied `range` before accept.
 */
export function buildTabAcceptedEdit(input: {
	readonly insertText: string;
	readonly startLineNumber: number;
	readonly startColumn: number;
	readonly endLineNumber: number;
	readonly endColumn: number;
	readonly replacedText: string;
	readonly oldLine: string;
}): ITabAcceptedEdit {
	const insertLines = input.insertText.split(/\r?\n/);
	const firstInserted = insertLines[0] ?? '';
	const prefix = input.oldLine.slice(0, Math.max(0, input.startColumn - 1));
	const suffix = input.startLineNumber === input.endLineNumber
		? input.oldLine.slice(Math.max(0, input.endColumn - 1))
		: '';
	const new_line = insertLines.length === 1
		? prefix + firstInserted + suffix
		: prefix + firstInserted;
	return {
		old_string: input.replacedText,
		new_string: input.insertText,
		range: {
			start_line_number: input.startLineNumber,
			start_column: input.startColumn,
			end_line_number: input.endLineNumber,
			end_column: input.endColumn,
		},
		old_line: input.oldLine,
		new_line,
	};
}

/** Strip fences / leading labels models sometimes add. */
export function normalizeTabCompletionText(raw: string): string {
	let text = raw.trim();
	if (!text) {
		return '';
	}
	const fenced = /^```(?:[\w.+-]*)?\r?\n([\s\S]*?)\r?\n```$/m.exec(text);
	if (fenced) {
		text = fenced[1].trimEnd();
	}
	// Drop a single leading newline the model sometimes emits after the cursor.
	if (text.startsWith('\r\n')) {
		text = text.slice(2);
	} else if (text.startsWith('\n')) {
		text = text.slice(1);
	}
	return text;
}
