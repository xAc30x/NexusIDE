/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure parts of the red/green inline diff (nexusChat/browser/nexusInlineDiff.ts):
// which lines show as removed, which as added, and the edit that Accept applies.
// Kept free of editor widgets so the multi-file Agent overlay can reuse them.

export interface IInlineDiffPlan {
	/** First line that shows as removed, or the line the added lines go before (1-based). */
	readonly startLineNumber: number;
	/** Number of lines shown in red, starting at {@link startLineNumber}. 0 for a pure insertion. */
	readonly removedLineCount: number;
	/** Lines shown in green, below the removed lines. Empty for a pure deletion. */
	readonly addedLines: readonly string[];
}

/**
 * Splits replacement code into lines. `\r\n` and `\r` count as line breaks.
 * An empty replacement has no lines: it deletes the selected lines.
 */
export function splitInlineDiffLines(text: string): string[] {
	return text === '' ? [] : text.split(/\r\n|\r|\n/);
}

/**
 * Compares the original lines with the replacement and keeps only the lines
 * that differ, so a one-line insertion shows one green line and no red ones.
 * Returns `undefined` when the replacement is identical.
 *
 * @param startLineNumber line number of `originalLines[0]` in the file.
 */
export function planInlineDiff(startLineNumber: number, originalLines: readonly string[], replacement: string): IInlineDiffPlan | undefined {
	const newLines = splitInlineDiffLines(replacement);

	let prefix = 0;
	while (prefix < originalLines.length && prefix < newLines.length && originalLines[prefix] === newLines[prefix]) {
		prefix++;
	}
	let suffix = 0;
	while (
		suffix < originalLines.length - prefix &&
		suffix < newLines.length - prefix &&
		originalLines[originalLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
	) {
		suffix++;
	}

	const removedLineCount = originalLines.length - prefix - suffix;
	const addedLines = newLines.slice(prefix, newLines.length - suffix);
	if (removedLineCount === 0 && addedLines.length === 0) {
		return undefined;
	}
	return { startLineNumber: startLineNumber + prefix, removedLineCount, addedLines };
}

/** The parts of a text model that {@link inlineDiffEdit} reads. `ITextModel` fits. */
export interface IInlineDiffFile {
	getLineCount(): number;
	getLineMaxColumn(lineNumber: number): number;
	getEOL(): string;
}

export interface IInlineDiffEdit {
	readonly startLineNumber: number;
	readonly startColumn: number;
	readonly endLineNumber: number;
	readonly endColumn: number;
	readonly text: string;
}

/**
 * The edit that replaces lines `startLineNumber..endLineNumber` with the
 * replacement code, using the file's own line break. When every line of the
 * file is removed the result is an empty file; otherwise removing all lines
 * also removes the line break that joined them to their neighbour.
 *
 * @param file the line count and line lengths of the file being edited.
 */
export function inlineDiffEdit(startLineNumber: number, endLineNumber: number, replacement: string, file: IInlineDiffFile): IInlineDiffEdit {
	const lineCount = file.getLineCount();
	const lines = splitInlineDiffLines(replacement);
	if (replacement === '' && !(startLineNumber === 1 && endLineNumber === lineCount)) {
		// Delete the lines together with one line break.
		if (endLineNumber < lineCount) {
			return { startLineNumber, startColumn: 1, endLineNumber: endLineNumber + 1, endColumn: 1, text: '' };
		}
		return { startLineNumber: startLineNumber - 1, startColumn: file.getLineMaxColumn(startLineNumber - 1), endLineNumber, endColumn: file.getLineMaxColumn(endLineNumber), text: '' };
	}
	return { startLineNumber, startColumn: 1, endLineNumber, endColumn: file.getLineMaxColumn(endLineNumber), text: lines.join(file.getEOL()) };
}
