/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
import { Button, IButtonOptions } from '../../../../../../base/browser/ui/button/button.js';
import { IMarkdownString } from '../../../../../../base/common/htmlContent.js';
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { basename } from '../../../../../../base/common/resources.js';
import { URI } from '../../../../../../base/common/uri.js';
import { IMarkdownRenderer } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IDialogService } from '../../../../../../platform/dialogs/common/dialogs.js';
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
import { localize } from '../../../../../../nls.js';
import { ChatErrorLevel, IChatResponseErrorDetailsConfirmationButton, IChatSendRequestOptions, IChatService } from '../../../common/chatService/chatService.js';
import { ChatModeKind } from '../../../common/constants.js';
import { IChatEditingService } from '../../../common/editing/chatEditingService.js';
import { assertIsResponseVM, IChatErrorDetailsPart, IChatRendererContent } from '../../../common/model/chatViewModel.js';
import { IChatAccessibilityService, IChatWidgetService } from '../../chat.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
import { ChatErrorWidget } from './chatErrorContentPart.js';

const $ = dom.$;

export class ChatErrorConfirmationContentPart extends Disposable implements IChatContentPart {
	public readonly domNode: HTMLElement;

	constructor(
		kind: ChatErrorLevel,
		content: IMarkdownString,
		private readonly errorDetails: IChatErrorDetailsPart,
		confirmationButtons: IChatResponseErrorDetailsConfirmationButton[],
		renderer: IMarkdownRenderer,
		context: IChatContentPartRenderContext,
		@IInstantiationService instantiationService: IInstantiationService,
		@IChatWidgetService chatWidgetService: IChatWidgetService,
		@IChatService chatService: IChatService,
		@IChatAccessibilityService private readonly chatAccessibilityService: IChatAccessibilityService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IDialogService private readonly dialogService: IDialogService,
		@IChatEditingService private readonly chatEditingService: IChatEditingService,
	) {
		super();

		const element = context.element;
		assertIsResponseVM(element);

		this.domNode = $('.chat-error-confirmation');
		this.domNode.append(this._register(new ChatErrorWidget(kind, content, renderer)).domNode);

		const buttonOptions: IButtonOptions = { ...defaultButtonStyles };

		const buttonContainer = dom.append(this.domNode, $('.chat-buttons-container'));
		const buttons: Button[] = [];
		let isRunning = false;
		confirmationButtons.forEach(buttonData => {
			const button = this._register(new Button(buttonContainer, buttonOptions));
			buttons.push(button);
			button.label = buttonData.label;

			this._register(button.onDidClick(async () => {
				if (isRunning) {
					return;
				}
				isRunning = true;
				buttons.forEach(button => button.enabled = false);
				const prompt = buttonData.label;
				const options: IChatSendRequestOptions = buttonData.isSecondary ?
					{ rejectedConfirmationData: [buttonData.data] } :
					{ acceptedConfirmationData: [buttonData.data] };
				try {
					options.agentId = element.agent?.id;
					options.slashCommand = element.slashCommand?.name;
					if (!buttonData.resend) {
						options.confirmation = buttonData.label;
					}
					const widget = chatWidgetService.getWidgetBySessionResource(element.sessionResource);
					Object.assign(options, widget?.getSelectedModelRequestOptions());
					Object.assign(options, widget?.getModeRequestOptions());
					this.chatAccessibilityService.acceptRequest(element.sessionResource);
					if (buttonData.resend) {
						const request = chatService.getSession(element.sessionResource)?.getRequests().find(request => request.id === element.requestId);
						if (!request) {
							throw new Error(`Cannot resend missing chat request: ${element.requestId}`);
						}
						if (!buttonData.preserveRequestId && !await this._confirmRetryEdits(element.sessionResource, element.requestId, widget?.input.currentModeKind)) {
							isRunning = false;
							buttons.forEach(button => button.enabled = true);
							return;
						}
						await chatService.resendRequest(request, options, buttonData.preserveRequestId);
					} else {
						await chatService.sendRequest(element.sessionResource, prompt, options);
					}
				} catch (error) {
					isRunning = false;
					buttons.forEach(button => button.enabled = true);
					throw error;
				}
			}));
		});
	}

	private async _confirmRetryEdits(sessionResource: URI, requestId: string, mode: ChatModeKind | undefined): Promise<boolean> {
		if (mode !== ChatModeKind.Edit && mode !== ChatModeKind.Agent) {
			return true;
		}
		const editingSession = this.chatEditingService.getEditingSession(sessionResource);
		if (!editingSession) {
			return true;
		}
		const entriesModifiedInLastRequest = editingSession.entries.get().filter(entry => entry.lastModifyingRequestId === requestId);
		if (entriesModifiedInLastRequest.length === 0 || this.configurationService.getValue('chat.editing.confirmEditRequestRetry') !== true) {
			return true;
		}
		const confirmation = await this.dialogService.confirm({
			title: localize('chat.retryLast.confirmation.title2', "Do you want to retry your last request?"),
			message: entriesModifiedInLastRequest.length === 1
				? localize('chat.retry.confirmation.message2', "This will undo edits made to {0} since this request.", basename(entriesModifiedInLastRequest[0].modifiedURI))
				: localize('chat.retryLast.confirmation.message2', "This will undo edits made to {0} files in your working set since this request. Do you want to proceed?", entriesModifiedInLastRequest.length),
			primaryButton: localize('chat.retry.confirmation.primaryButton', "Yes"),
			checkbox: { label: localize('chat.retry.confirmation.checkbox', "Don't ask again"), checked: false },
			type: 'info'
		});
		if (!confirmation.confirmed) {
			return false;
		}
		if (confirmation.checkboxChecked) {
			await this.configurationService.updateValue('chat.editing.confirmEditRequestRetry', false);
		}
		await editingSession.restoreSnapshot(requestId, undefined);
		return true;
	}

	hasSameContent(other: IChatRendererContent): boolean {
		return other.kind === this.errorDetails.kind && other.isLast === this.errorDetails.isLast;
	}

	addDisposable(disposable: IDisposable): void {
		this._register(disposable);
	}
}
