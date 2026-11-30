/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ContentWidgetPositionPreference, ICodeEditor, IContentWidget, IContentWidgetPosition } from '../../../../editor/browser/editorBrowser.js';
import { Range } from '../../../../editor/common/core/range.js';
import { IEditorDecorationsCollection } from '../../../../editor/common/editorCommon.js';
import { TrackedRangeStickiness } from '../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../editor/common/model/textModel.js';

const anchorDecoration = ModelDecorationOptions.register({
	description: 'nexus-inline-zone-anchor',
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
});

let nextId = 0;

export interface INexusInlineZoneOptions {
	/** The gap opens below this line; 0 opens it above line 1. */
	readonly afterLineNumber: number;
	/**
	 * Clickable part, such as buttons or an input. It is drawn above the
	 * editor's text layer, in a row of `interactiveHeightInPx` at the top of
	 * the gap (at the bottom when the gap is above line 1).
	 */
	readonly interactiveDomNode: HTMLElement;
	readonly interactiveHeightInPx: number;
	/**
	 * Optional part that is only looked at, such as rendered code. It fills
	 * the rest of the gap. The editor's text layer covers it, so clicks on it
	 * reach the editor.
	 */
	readonly display?: {
		readonly domNode: HTMLElement;
		readonly heightInPx: number;
		readonly minWidthInPx?: number;
		readonly marginDomNode?: HTMLElement;
	};
}

/**
 * Opens a gap between two lines of the editor and shows something in it
 * that the mouse can reach.
 *
 * A view zone alone cannot hold buttons or inputs: the editor draws its text
 * layer on top of all view zones, so clicks never reach them. Here the view
 * zone only reserves the space, and the clickable part is a content widget
 * placed inside that space. Built-in CodeLens works the same way.
 */
export class NexusInlineZone extends Disposable implements IContentWidget {

	readonly allowEditorOverflow = false;
	readonly suppressMouseDown = false;

	private readonly id = `nexus.inlineZone.${nextId++}`;
	/** True when the clickable row is at the top of the gap, below `afterLineNumber`. */
	private readonly rowAtTop: boolean;
	private readonly anchor: IEditorDecorationsCollection;
	private readonly widgetDomNode: HTMLElement;
	private zoneId: string | undefined;

	constructor(editor: ICodeEditor, options: INexusInlineZoneOptions) {
		super();
		const model = editor.getModel();
		if (!model) {
			throw new Error('The inline zone needs an editor with a file open.');
		}
		this.rowAtTop = options.afterLineNumber >= 1;
		this.anchor = editor.createDecorationsCollection();
		if (this.rowAtTop) {
			// Follows the line when lines above it are added or removed.
			this.anchor.set([{ range: new Range(options.afterLineNumber, 1, options.afterLineNumber, 1), options: anchorDecoration }]);
		}

		// The editor sets the widget's own position and display, so the
		// caller's node goes in a wrapper and keeps its layout. The editor
		// also measures the widget to place it: give it the row's exact height.
		this.widgetDomNode = $('.nexus-inline-zone-widget');
		this.widgetDomNode.style.height = `${options.interactiveHeightInPx}px`;
		options.interactiveDomNode.style.boxSizing = 'border-box';
		options.interactiveDomNode.style.height = '100%';
		append(this.widgetDomNode, options.interactiveDomNode);

		const domNode = $('.nexus-inline-zone');
		const marginDomNode = $('.nexus-inline-zone-margin');
		const rowSpacer = () => {
			const spacer = $('.nexus-inline-zone-row');
			spacer.style.height = `${options.interactiveHeightInPx}px`;
			return spacer;
		};
		if (this.rowAtTop) {
			append(domNode, rowSpacer());
			append(marginDomNode, rowSpacer());
		}
		if (options.display) {
			append(domNode, options.display.domNode);
			if (options.display.marginDomNode) {
				append(marginDomNode, options.display.marginDomNode);
			}
		}
		if (!this.rowAtTop) {
			append(domNode, rowSpacer());
			append(marginDomNode, rowSpacer());
		}

		editor.changeViewZones(accessor => {
			this.zoneId = accessor.addZone({
				afterLineNumber: options.afterLineNumber,
				heightInPx: options.interactiveHeightInPx + (options.display?.heightInPx ?? 0),
				minWidthInPx: options.display?.minWidthInPx,
				domNode,
				marginDomNode,
				showInHiddenAreas: true,
				suppressMouseDown: false,
			});
		});
		editor.addContentWidget(this);

		this._register(model.onDidChangeContent(() => editor.layoutContentWidget(this)));
		this._register({
			dispose: () => {
				editor.removeContentWidget(this);
				const zoneId = this.zoneId;
				this.zoneId = undefined;
				if (zoneId) {
					editor.changeViewZones(accessor => accessor.removeZone(zoneId));
				}
				this.anchor.clear();
			}
		});
	}

	getId(): string {
		return this.id;
	}

	getDomNode(): HTMLElement {
		return this.widgetDomNode;
	}

	getPosition(): IContentWidgetPosition | null {
		if (!this.rowAtTop) {
			return { position: { lineNumber: 1, column: 1 }, preference: [ContentWidgetPositionPreference.ABOVE] };
		}
		const range = this.anchor.getRange(0);
		if (!range) {
			return null;
		}
		return { position: { lineNumber: range.startLineNumber, column: 1 }, preference: [ContentWidgetPositionPreference.BELOW] };
	}
}
