/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure helpers for Ctrl+K inline edit on the Agent Host (ADR 0003).
 * The workbench still owns selection targeting and fenced-code extraction.
 */

export type AgentHostOneShotKind = 'edit' | 'completion' | 'boardDraft';

export function buildInlineEditSystemPrompt(languageId: string | undefined): string {
	const language = languageId && languageId !== 'plaintext' ? languageId : 'code';
	return [
		`You rewrite ${language} selections for an IDE inline edit.`,
		'Reply with exactly one fenced code block that holds the complete replacement for the <selection> lines, and nothing else: no explanation before or after it.',
		'Keep surrounding context consistent with <before> and <after>.',
	].join(' ');
}

export function buildInlineCompletionSystemPrompt(languageId: string | undefined): string {
	const language = languageId && languageId !== 'plaintext' ? languageId : 'code';
	return [
		`You complete ${language} at the cursor for an IDE Tab suggestion.`,
		'Reply with JSON only: {"completion":"<text to insert at the cursor>","nextEdit":{"line":<1-based line>,"text":"<full replacement line>"}}.',
		'completion may span multiple lines. Omit nextEdit when the next change is at the cursor.',
		'Do not wrap the JSON in Markdown.',
	].join(' ');
}

export function buildBoardDraftSystemPrompt(): string {
	return [
		'You draft a Workspace board for the open app.',
		'Reply with Markdown only, using this shape:',
		'# Workspace board',
		'## Purpose',
		'## Design',
		'## Milestones',
		'### v1',
		'#### Module name',
		'- [Ready] Task name',
		'Keep Modules as shippable slices. Give each Task a concrete done check in its name.',
	].join('\n');
}

export function buildInlineEditUserPrompt(prompt: string): string {
	return prompt;
}

export function systemPromptForOneShot(kind: AgentHostOneShotKind | undefined, languageId: string | undefined): string {
	switch (kind) {
		case 'completion':
			return buildInlineCompletionSystemPrompt(languageId);
		case 'boardDraft':
			return buildBoardDraftSystemPrompt();
		case 'edit':
		case undefined:
			return buildInlineEditSystemPrompt(languageId);
		default: {
			const exhaustive: never = kind;
			return exhaustive;
		}
	}
}
