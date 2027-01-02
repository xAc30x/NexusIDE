/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/nexusInlineDiff.css';
import './media/nexusMotion.css';
import { $ } from '../../../../base/browser/dom.js';
import { Button } from '../../../../base/browser/ui/button/button.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { LineSource, renderLines, RenderOptions } from '../../../../editor/browser/widget/diffEditor/components/diffEditorViewZones/renderLines.js';
import { IEditorDecorationsCollection } from '../../../../editor/common/editorCommon.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../editor/common/core/range.js';
import { ILanguageService } from '../../../../editor/common/languages/language.js';
import { ITextModel, TrackedRangeStickiness } from '../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../editor/common/model/textModel.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { localize } from '../../../../nls.js';
import { IAccessibilityService } from '../../../../platform/accessibility/common/accessibility.js';
import { defaultButtonStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IInlineDiffPlan, inlineDiffEdit, splitInlineDiffLines } from '../common/nexusInlineDiffPlan.js';
import { INexusInlineZoneOptions, NexusInlineZone } from './nexusInlineZone.js';

/**
 * How an inline diff ended.
 * - `accepted`: the replacement was written into the editor (one undo step).
 * - `rejected`: the user turned it down; the file is unchanged.
 * - `discarded`: the lines were edited, the editor switched files or became
 *   read-only, so the suggestion no longer applies; the file is unchanged.
 */
export type NexusInlineDiffOutcome = 'accepted' | 'rejected' | 'discarded';

export interface INexusInlineDiffTarget {
	/** First line the replacement covers (1-based, inclusive). */
	readonly startLineNumber: number;
	/** Last line the replacement covers (1-based, inclusive). */
	readonly endLineNumber: number;
}

const trackedRangeDecoration = ModelDecorationOptions.register({
	description: 'nexus-inline-diff-target',
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
});

const removedLineDecoration = ModelDecorationOptions.register({
	description: 'nexus-inline-diff-removed',
	className: 'nexus-inline-diff-removed',
	marginClassName: 'nexus-inline-diff-removed-margin',
	isWholeLine: true,
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
});

const acceptedLineDecoration = ModelDecorationOptions.register({
	description: 'nexus-inline-diff-accepted',
	className: 'nexus-inline-diff-accepted',
	isWholeLine: true,
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
});

/** How long the accepted-line flash stays on the file. Matches nexusMotion.css. */
export const NEXUS_INLINE_DIFF_ACCEPT_FLASH_MS = 180;

/**
 * Shows a suggested replacement for some lines of the editor's file as a
 * diff: the lines it removes are marked red in place, the lines it adds are
 * drawn in green below them, and a bar offers Accept and Reject.
 *
 * The file is not changed until {@link accept}. Reusable by any feature that
 * proposes a change to a range of lines (the Ctrl+K inline edit, later the
 * multi-file Agent overlay). The widget disposes itself once it resolves.
 */
export class NexusInlineDiff extends Disposable {

	private readonly _onDidResolve = this._register(new Emitter<NexusInlineDiffOutcome>());
	/** Fires once, when the diff is accepted, rejected or discarded. */
	readonly onDidResolve: Event<NexusInlineDiffOutcome> = this._onDidResolve.event;

	private readonly model: ITextModel;
	private readonly targetDecoration: IEditorDecorationsCollection;
	private readonly removedDecorations: IEditorDecorationsCollection;
	private outcome: NexusInlineDiffOutcome | undefined;

	constructor(
		private readonly editor: ICodeEditor,
		target: INexusInlineDiffTarget,
		private readonly replacement: string,
		readonly plan: IInlineDiffPlan,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
	) {
		super();
		const model = editor.getModel();
		if (!model) {
			throw new Error('The inline diff needs an editor with a file open.');
		}
		this.model = model;
		this.targetDecoration = editor.createDecorationsCollection();
		this.removedDecorations = editor.createDecorationsCollection();

		this.targetDecoration.set([{
			range: new Range(target.startLineNumber, 1, target.endLineNumber, model.getLineMaxColumn(target.endLineNumber)),
			options: trackedRangeDecoration,
		}]);
		if (plan.removedLineCount > 0) {
			const lastRemoved = plan.startLineNumber + plan.removedLineCount - 1;
			this.removedDecorations.set([{
				range: new Range(plan.startLineNumber, 1, lastRemoved, model.getLineMaxColumn(lastRemoved)),
				options: removedLineDecoration,
			}]);
		}
		this.renderZone();

		this._register(model.onDidChangeContent(e => {
			const tracked = this.trackedRange();
			if (!tracked || e.changes.some(change => Range.areIntersectingOrTouching(change.range, tracked))) {
				this.resolve('discarded');
			}
		}));
		this._register(editor.onDidChangeModel(() => this.resolve('discarded')));
		this._register(editor.onDidChangeConfiguration(e => {
			if (e.hasChanged(EditorOption.readOnly) && editor.getOption(EditorOption.readOnly)) {
				this.resolve('discarded');
			}
		}));
		this._register(editor.onDidDispose(() => this.resolve('discarded')));
	}

	/** Whether the diff is still waiting for Accept or Reject. */
	get isPending(): boolean {
		return this.outcome === undefined;
	}

	/** Writes the replacement into the editor as one undo step. */
	accept(): void {
		if (!this.isPending) {
			return;
		}
		const tracked = this.trackedRange();
		if (!tracked || this.editor.getOption(EditorOption.readOnly) || this.editor.getModel() !== this.model) {
			this.resolve('discarded');
			return;
		}
		const edit = inlineDiffEdit(tracked.startLineNumber, tracked.endLineNumber, this.replacement, this.model);
		// Set the outcome first: the edit below changes the tracked lines,
		// which must not count as the user editing them.
		this.outcome = 'accepted';
		this.editor.pushUndoStop();
		this.editor.executeEdits('nexusInlineEdit', [{
			range: new Range(edit.startLineNumber, edit.startColumn, edit.endLineNumber, edit.endColumn),
			text: edit.text,
		}]);
		this.editor.pushUndoStop();
		this.flashAccepted(tracked.startLineNumber);
		this.finish('accepted');
	}

	/** Leaves the file unchanged. */
	reject(): void {
		this.resolve('rejected');
	}

	private trackedRange(): Range | undefined {
		return this.targetDecoration.getRange(0) ?? undefined;
	}

	private resolve(outcome: NexusInlineDiffOutcome): void {
		if (!this.isPending) {
			return;
		}
		this.outcome = outcome;
		this.finish(outcome);
	}

	private finish(outcome: NexusInlineDiffOutcome): void {
		this._onDidResolve.fire(outcome);
		this.dispose();
	}

	/**
	 * Brief green flash on the lines Accept just wrote, so the change is
	 * confirmed without delaying the edit. Skipped when motion is reduced.
	 */
	private flashAccepted(startLineNumber: number): void {
		if (this.accessibilityService.isMotionReduced()) {
			return;
		}
		const model = this.editor.getModel();
		if (!model || this.editor.getModel() !== this.model) {
			return;
		}
		const added = splitInlineDiffLines(this.replacement);
		let start = startLineNumber;
		let end = startLineNumber;
		if (added.length > 0) {
			end = Math.min(startLineNumber + added.length - 1, model.getLineCount());
		} else if (startLineNumber > model.getLineCount()) {
			start = Math.max(1, model.getLineCount());
			end = start;
		}
		if (model.getLineCount() === 0) {
			return;
		}
		const decorations = this.editor.createDecorationsCollection([{
			range: new Range(start, 1, end, model.getLineMaxColumn(end)),
			options: acceptedLineDecoration,
		}]);
		const editor = this.editor;
		setTimeout(() => {
			if (editor.hasModel() && editor.getModel() === model) {
				decorations.clear();
			}
		}, NEXUS_INLINE_DIFF_ACCEPT_FLASH_MS);
	}

	private renderZone(): void {
		const lineHeight = this.editor.getOption(EditorOption.lineHeight);
		let display: INexusInlineZoneOptions['display'];
		if (this.plan.addedLines.length > 0) {
			const linesNode = $('.view-lines.nexus-inline-diff-added');
			const rendered = this.renderAddedLines(linesNode);
			const heightInPx = rendered.heightInLines * lineHeight;
			linesNode.style.height = `${heightInPx}px`;
			const marginDomNode = $('.nexus-inline-diff-added-margin');
			marginDomNode.style.height = `${heightInPx}px`;
			display = { domNode: linesNode, heightInPx, minWidthInPx: rendered.minWidthInPx, marginDomNode };
		}

		const bar = $('.nexus-inline-diff-bar');
		const store = this._register(new DisposableStore());
		const accept = store.add(new Button(bar, { ...defaultButtonStyles, small: true, title: localize('nexusInlineDiff.acceptTitle', "Apply this change to the file") }));
		accept.label = localize('nexusInlineDiff.accept', "Accept");
		accept.element.classList.add('nexus-inline-diff-accept');
		store.add(accept.onDidClick(() => this.accept()));
		const reject = store.add(new Button(bar, { ...defaultButtonStyles, secondary: true, small: true, title: localize('nexusInlineDiff.rejectTitle', "Keep the file as it is") }));
		reject.label = localize('nexusInlineDiff.reject', "Reject");
		reject.element.classList.add('nexus-inline-diff-reject');
		store.add(reject.onDidClick(() => this.reject()));

		// The bar sits between the red lines and the green ones.
		this._register(new NexusInlineZone(this.editor, {
			afterLineNumber: this.plan.startLineNumber + this.plan.removedLineCount - 1,
			interactiveDomNode: bar,
			interactiveHeightInPx: lineHeight,
			display,
		}));
		this._register({
			dispose: () => {
				this.targetDecoration.clear();
				this.removedDecorations.clear();
			}
		});
	}

	/** Renders the added lines with the file's syntax colors, using a temporary model. */
	private renderAddedLines(domNode: HTMLElement): { heightInLines: number; minWidthInPx: number } {
		const scratch = this.modelService.createModel(
			this.plan.addedLines.join('\n'),
			this.languageService.createById(this.model.getLanguageId()),
			undefined,
			true,
		);
		try {
			const lineCount = scratch.getLineCount();
			scratch.tokenization.forceTokenization(lineCount);
			const tokens = [];
			for (let line = 1; line <= lineCount; line++) {
				tokens.push(scratch.tokenization.getLineTokens(line));
			}
			const source = new LineSource(tokens, undefined, scratch.mightContainNonBasicASCII(), scratch.mightContainRTL());
			const result = renderLines(source, RenderOptions.fromEditor(this.editor), [], domNode, true);
			return { heightInLines: result.heightInLines, minWidthInPx: result.minWidthInPx };
		} finally {
			scratch.dispose();
		}
	}
}
