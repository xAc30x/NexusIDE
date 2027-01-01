/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IPosition } from '../../../../editor/common/core/position.js';
import { IRange } from '../../../../editor/common/core/range.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { extractInlineEditCode } from './nexusInlineEdit.js';

export const TAB_COMPLETION_CONTEXT_LINES = 40;

export interface ITabCompletionSuggestion {
	readonly insertText: string;
	readonly range: IRange;
	readonly isInlineEdit?: boolean;
}

export interface ITabCompletionReply {
	readonly completion?: string;
	readonly nextEdit?: {
		readonly line: number;
		readonly text: string;
	};
}

const IGNORED_PATH = /(?:^|[\\/])(?:node_modules|\.git|out|dist)(?:[\\/]|$)/i;

export function isIgnoredTabPath(path: string): boolean {
	return IGNORED_PATH.test(path.replace(/\\/g, '/'));
}

export function buildTabCompletionPrompt(model: ITextModel, position: IPosition): string {
	const start = Math.max(1, position.lineNumber - TAB_COMPLETION_CONTEXT_LINES);
	const end = Math.min(model.getLineCount(), position.lineNumber + TAB_COMPLETION_CONTEXT_LINES);
	const before: string[] = [];
	for (let line = start; line < position.lineNumber; line++) {
		before.push(model.getLineContent(line));
	}
	const current = model.getLineContent(position.lineNumber);
	const after: string[] = [];
	for (let line = position.lineNumber + 1; line <= end; line++) {
		after.push(model.getLineContent(line));
	}
	return [
		`Language: ${model.getLanguageId()}`,
		`Cursor: line ${position.lineNumber}, column ${position.column}`,
		'<before>', before.join('\n'), '</before>',
		'<current>', `${current.slice(0, position.column - 1)}<cursor>${current.slice(position.column - 1)}`, '</current>',
		'<after>', after.join('\n'), '</after>',
	].join('\n');
}

export function parseTabCompletionReply(reply: string): ITabCompletionReply | undefined {
	const trimmed = reply.trim();
	const jsonText = trimmed.startsWith('{') ? trimmed : extractInlineEditCode(trimmed);
	if (jsonText) {
		try {
			const parsed = JSON.parse(jsonText) as ITabCompletionReply;
			if (typeof parsed.completion === 'string' || parsed.nextEdit) {
				return parsed;
			}
		} catch {
			// Fall through to fenced or raw text.
		}
	}
	const fenced = extractInlineEditCode(trimmed);
	if (fenced !== undefined) {
		return { completion: fenced };
	}
	return trimmed ? { completion: trimmed } : undefined;
}

export function tabSuggestionFromReply(model: ITextModel, position: IPosition, reply: ITabCompletionReply): ITabCompletionSuggestion | undefined {
	if (reply.nextEdit && reply.nextEdit.line !== position.lineNumber && reply.nextEdit.line >= 1 && reply.nextEdit.line <= model.getLineCount()) {
		const line = reply.nextEdit.line;
		return {
			insertText: reply.nextEdit.text,
			range: {
				startLineNumber: line,
				startColumn: 1,
				endLineNumber: line,
				endColumn: model.getLineMaxColumn(line),
			},
			isInlineEdit: true,
		};
	}
	const completion = reply.completion ?? '';
	if (!completion) {
		return undefined;
	}
	return {
		insertText: completion,
		range: {
			startLineNumber: position.lineNumber,
			startColumn: position.column,
			endLineNumber: position.lineNumber,
			endColumn: model.getLineMaxColumn(position.lineNumber),
		},
	};
}
