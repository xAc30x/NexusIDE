/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/nexusInlineDiff.css';
import { $, addDisposableListener, append, EventType, getWindow } from '../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { InputBox } from '../../../../base/browser/ui/inputbox/inputBox.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { localize } from '../../../../nls.js';
import { defaultInputBoxStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { NexusInlineZone } from './nexusInlineZone.js';

const PROMPT_HEIGHT_PX = 64;
const PROMPT_MAX_WIDTH_PX = 640;

/**
 * The small box Ctrl+K opens above the selected lines: one input for the
 * request and one status line. Enter submits, Escape cancels. It never
 * touches the file.
 */
export class NexusInlineEditPrompt extends Disposable {

	private readonly _onDidSubmit = this._register(new Emitter<string>());
	readonly onDidSubmit: Event<string> = this._onDidSubmit.event;

	private readonly _onDidCancel = this._register(new Emitter<void>());
	readonly onDidCancel: Event<void> = this._onDidCancel.event;

	private readonly input: InputBox;
	private readonly status: HTMLElement;
	private busy = false;

	constructor(private readonly editor: ICodeEditor, afterLineNumber: number) {
		super();
		const domNode = $('.nexus-inline-edit-prompt');
		this.input = this._register(new InputBox(append(domNode, $('.nexus-inline-edit-input')), undefined, {
			placeholder: localize('nexusInlineEdit.placeholder', "Describe the change (Enter to send, Escape to cancel)"),
			ariaLabel: localize('nexusInlineEdit.ariaLabel', "Inline edit request"),
			inputBoxStyles: defaultInputBoxStyles,
		}));
		this.status = append(domNode, $('.nexus-inline-edit-status'));
		this.status.setAttribute('aria-live', 'polite');

		this._register(addDisposableListener(this.input.inputElement, EventType.KEY_DOWN, e => {
			const event = new StandardKeyboardEvent(e);
			if (event.keyCode === KeyCode.Enter && !this.busy) {
				event.preventDefault();
				event.stopPropagation();
				this._onDidSubmit.fire(this.input.value);
			} else if (event.keyCode === KeyCode.Escape) {
				event.preventDefault();
				event.stopPropagation();
				this._onDidCancel.fire();
			}
		}));

		this._register(new NexusInlineZone(editor, {
			afterLineNumber,
			// Matches the fixed sizes in media/nexusInlineDiff.css: borders 2,
			// padding 8, input 26 plus its 2px border, status 20, plus 6 spare.
			interactiveDomNode: domNode,
			interactiveHeightInPx: PROMPT_HEIGHT_PX,
		}));
		const updateWidth = () => {
			const layout = editor.getLayoutInfo();
			domNode.style.width = `${Math.max(200, Math.min(PROMPT_MAX_WIDTH_PX, layout.contentWidth - layout.verticalScrollbarWidth - 8))}px`;
		};
		updateWidth();
		this._register(editor.onDidLayoutChange(updateWidth));
	}

	/** Focuses the input once the editor has attached the box. */
	focus(): void {
		const targetWindow = getWindow(this.editor.getDomNode());
		const handle = targetWindow.setTimeout(() => this.input.focus(), 0);
		this._register({ dispose: () => targetWindow.clearTimeout(handle) });
	}

	/** While busy the input is read-only and Enter does nothing; Escape still cancels. */
	setBusy(message: string): void {
		this.busy = true;
		this.input.inputElement.readOnly = true;
		this.setStatus(message, false);
	}

	/** Shows a message and lets the user edit and send the request again. */
	setReady(message: string, isError: boolean): void {
		this.busy = false;
		this.input.inputElement.readOnly = false;
		this.setStatus(message, isError);
		this.input.focus();
	}

	get value(): string {
		return this.input.value;
	}

	private setStatus(message: string, isError: boolean): void {
		this.status.textContent = message;
		this.status.classList.toggle('error', isError);
	}
}
