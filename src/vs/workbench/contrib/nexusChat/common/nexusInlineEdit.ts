/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange } from '../../../../editor/common/core/range.js';
import { ITextModel } from '../../../../editor/common/model.js';

// Pure helpers for the Ctrl+K inline edit: which lines are rewritten, the
// message sent to Claude in `edit` mode, and reading the new code from the
// reply. The block names must match EDIT_INSTRUCTIONS in
// platform/ai/node/claudeCliAdapter.ts.

/** Lines above and below the selection sent along as context. */
export const INLINE_EDIT_CONTEXT_LINES = 50;

/** Largest selection, in characters, that is sent to Claude. */
export const INLINE_EDIT_MAX_SELECTION_CHARS = 30_000;

/** Largest instruction, in characters. */
export const INLINE_EDIT_MAX_INSTRUCTION_CHARS = 2_000;

export interface IInlineEditTarget {
	/** First line that is rewritten (1-based, inclusive). */
	readonly startLineNumber: number;
	/** Last line that is rewritten (1-based, inclusive). */
	readonly endLineNumber: number;
	/** The rewritten lines joined with `\n`. */
	readonly selection: string;
	readonly before: string;
	readonly after: string;
}

export type InlineEditTargetResult =
	| { readonly ok: true; readonly target: IInlineEditTarget }
	| { readonly ok: false; readonly error: string };

function joinLines(model: ITextModel, from: number, to: number): string {
	const lines: string[] = [];
	for (let line = from; line <= to; line++) {
		lines.push(model.getLineContent(line));
	}
	return lines.join('\n');
}

/**
 * The whole lines touched by the selection. An empty selection means the
 * cursor line. A selection that ends at column 1 of a line does not include
 * that line, matching how the editor treats a selection of full lines.
 */
export function getInlineEditTarget(model: ITextModel, selection: IRange): InlineEditTargetResult {
	const startLineNumber = selection.startLineNumber;
	let endLineNumber = selection.endLineNumber;
	if (endLineNumber > startLineNumber && selection.endColumn === 1) {
		endLineNumber--;
	}

	const text = joinLines(model, startLineNumber, endLineNumber);
	if (text.length > INLINE_EDIT_MAX_SELECTION_CHARS) {
		return { ok: false, error: `The selection is too large for an inline edit (${text.length} characters, the limit is ${INLINE_EDIT_MAX_SELECTION_CHARS}).` };
	}

	const beforeStart = Math.max(1, startLineNumber - INLINE_EDIT_CONTEXT_LINES);
	const afterEnd = Math.min(model.getLineCount(), endLineNumber + INLINE_EDIT_CONTEXT_LINES);
	return {
		ok: true,
		target: {
			startLineNumber,
			endLineNumber,
			selection: text,
			before: beforeStart < startLineNumber ? joinLines(model, beforeStart, startLineNumber - 1) : '',
			after: endLineNumber < afterEnd ? joinLines(model, endLineNumber + 1, afterEnd) : '',
		},
	};
}

export type InlineEditInstructionResult =
	| { readonly ok: true; readonly instruction: string }
	| { readonly ok: false; readonly error: string };

/** Trims the instruction and refuses an empty or oversized one. */
export function validateInlineEditInstruction(instruction: string): InlineEditInstructionResult {
	const trimmed = instruction.trim();
	if (!trimmed) {
		return { ok: false, error: 'Type what you want changed.' };
	}
	if (trimmed.length > INLINE_EDIT_MAX_INSTRUCTION_CHARS) {
		return { ok: false, error: `The request is too long (the limit is ${INLINE_EDIT_MAX_INSTRUCTION_CHARS} characters).` };
	}
	return { ok: true, instruction: trimmed };
}

/** The message sent to Claude in `edit` mode. `instruction` must come from {@link validateInlineEditInstruction}. */
export function buildInlineEditPrompt(target: IInlineEditTarget, instruction: string, languageId: string): string {
	return [
		`Language: ${languageId}`,
		'<before>', target.before, '</before>',
		'<selection>', target.selection, '</selection>',
		'<after>', target.after, '</after>',
		'<instruction>', instruction, '</instruction>',
	].join('\n');
}

const FENCE_OPEN = /^\s*```[^`]*$/;
const FENCE_CLOSE = /^\s*```\s*$/;

/**
 * Reads the replacement code from Claude's reply: the lines between the
 * first opening fence and the last closing fence, so code that itself holds
 * fences (for example Markdown) stays whole. Returns `undefined` when the
 * reply has no complete fenced block.
 */
export function extractInlineEditCode(reply: string): string | undefined {
	const lines = reply.replace(/\r\n?/g, '\n').split('\n');
	const open = lines.findIndex(line => FENCE_OPEN.test(line));
	if (open === -1) {
		return undefined;
	}
	let close = -1;
	for (let i = lines.length - 1; i > open; i--) {
		if (FENCE_CLOSE.test(lines[i])) {
			close = i;
			break;
		}
	}
	if (close === -1) {
		return undefined;
	}
	return lines.slice(open + 1, close).join('\n');
}
