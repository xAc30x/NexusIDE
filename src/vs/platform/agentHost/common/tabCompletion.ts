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
