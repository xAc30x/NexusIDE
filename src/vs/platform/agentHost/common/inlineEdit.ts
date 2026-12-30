/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure helpers for Ctrl+K inline edit on the Agent Host (ADR 0003).
 * The workbench still owns selection targeting and fenced-code extraction.
 */

export function buildInlineEditSystemPrompt(languageId: string | undefined): string {
	const language = languageId && languageId !== 'plaintext' ? languageId : 'code';
	return [
		`You rewrite ${language} selections for an IDE inline edit.`,
		'Reply with exactly one fenced code block that holds the complete replacement for the <selection> lines, and nothing else: no explanation before or after it.',
		'Keep surrounding context consistent with <before> and <after>.',
	].join(' ');
}

export function buildInlineEditUserPrompt(prompt: string): string {
	return prompt;
}
