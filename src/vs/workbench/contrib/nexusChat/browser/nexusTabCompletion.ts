/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Position } from '../../../../editor/common/core/position.js';
import { InlineCompletion, InlineCompletionContext, InlineCompletions, InlineCompletionsProvider } from '../../../../editor/common/languages.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../editor/common/services/languageFeatures.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { buildTabCompletionPrompt, isIgnoredTabPath, parseTabCompletionReply, tabSuggestionFromReply } from '../common/nexusTabCompletion.js';

export class NexusTabCompletionContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusTabCompletion';

	constructor(
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@IAgentHostService agentHostService: IAgentHostService,
		@IWorkspaceTrustManagementService workspaceTrustManagementService: IWorkspaceTrustManagementService,
	) {
		super();
		this._register(languageFeaturesService.inlineCompletionsProvider.register({ pattern: '**' }, new NexusTabCompletionProvider(agentHostService, workspaceTrustManagementService)));
	}
}

class NexusTabCompletionProvider implements InlineCompletionsProvider {

	constructor(
		private readonly agentHostService: IAgentHostService,
		private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
	) { }

	async provideInlineCompletions(model: ITextModel, position: Position, _context: InlineCompletionContext, token: CancellationToken): Promise<InlineCompletions> {
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted() || model.isTooLargeForTokenization() || isIgnoredTabPath(model.uri.path)) {
			return { items: [] };
		}
		if (!this.agentHostService.requestInlineEdit) {
			return { items: [] };
		}
		const result = await this.agentHostService.requestInlineEdit({
			resource: model.uri.toString(),
			languageId: model.getLanguageId(),
			prompt: buildTabCompletionPrompt(model, position),
			kind: 'completion',
		}, token);
		if (token.isCancellationRequested || !result.text) {
			return { items: [] };
		}
		const parsed = parseTabCompletionReply(result.text);
		const suggestion = parsed ? tabSuggestionFromReply(model, position, parsed) : undefined;
		if (!suggestion) {
			return { items: [] };
		}
		const item: InlineCompletion = {
			insertText: suggestion.insertText,
			range: suggestion.range,
			isInlineEdit: suggestion.isInlineEdit,
			showInlineEditMenu: suggestion.isInlineEdit,
		};
		return { items: [item], enableForwardStability: true };
	}

	disposeInlineCompletions(): void { }
}
