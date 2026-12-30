/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Range } from '../../../../editor/common/core/range.js';
import { InlineCompletionContext, InlineCompletions, InlineCompletionsProvider } from '../../../../editor/common/languages.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../editor/common/services/languageFeatures.js';
import { localize } from '../../../../nls.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import {
	clipTabContext,
	clipTabSuffix,
	NEXUS_TAB_COMPLETIONS_SETTING_ID,
	nexusTabCompletionGateReason,
} from '../../../../platform/agentHost/common/tabCompletion.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'nexus',
	title: localize('nexusConfiguration', "NexusIDE"),
	type: 'object',
	properties: {
		[NEXUS_TAB_COMPLETIONS_SETTING_ID]: {
			type: 'boolean',
			default: true,
			description: localize('nexus.tabCompletions.enabled', "Controls whether NexusIDE Tab ghost-text autocomplete is enabled. Respects workspace trust and .cursorignore / .nexusignore on the Agent Host."),
		},
	},
});

const NEXUS_TAB_GROUP_ID = 'nexus-tab';

export class NexusTabCompletionsProvider implements InlineCompletionsProvider<InlineCompletions> {

	readonly groupId = NEXUS_TAB_GROUP_ID;

	constructor(
		private readonly _agentHostService: IAgentHostService,
		private readonly _configurationService: IConfigurationService,
		private readonly _workspaceTrustService: IWorkspaceTrustManagementService,
		private readonly _workspaceContextService: IWorkspaceContextService,
	) { }

	async provideInlineCompletions(
		model: ITextModel,
		position: Position,
		_context: InlineCompletionContext,
		token: CancellationToken,
	): Promise<InlineCompletions | undefined> {
		const gate = nexusTabCompletionGateReason({
			enabled: this._configurationService.getValue<boolean>(NEXUS_TAB_COMPLETIONS_SETTING_ID) !== false,
			workspaceTrusted: this._workspaceTrustService.isWorkspaceTrusted(),
			// The editor suppresses ghost text in read-only buffers; treat the model as writable here.
			modelWritable: !model.isDisposed(),
		});
		if (gate || token.isCancellationRequested) {
			return undefined;
		}
		if (!this._agentHostService.requestTabCompletion) {
			return undefined;
		}

		const offset = model.getOffsetAt(position);
		const value = model.getValue();
		const prefix = clipTabContext(value.slice(0, offset));
		const suffix = clipTabSuffix(value.slice(offset));
		const folder = this._workspaceContextService.getWorkspaceFolder(model.uri);

		const result = await this._agentHostService.requestTabCompletion({
			resource: model.uri.toString(),
			languageId: model.getLanguageId(),
			prefix,
			suffix,
			workspaceFolder: folder?.uri.scheme === 'file' ? folder.uri.fsPath : undefined,
		}, token);

		if (token.isCancellationRequested || !result.insertText) {
			return undefined;
		}

		return {
			items: [{
				insertText: result.insertText,
				range: Range.fromPositions(position, position),
			}],
		};
	}

	disposeInlineCompletions(): void { }

	toString(): string {
		return 'NexusTabCompletionsProvider';
	}
}

export class NexusTabCompletionsContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusTabCompletions';

	constructor(
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@IAgentHostService agentHostService: IAgentHostService,
		@IConfigurationService configurationService: IConfigurationService,
		@IWorkspaceTrustManagementService workspaceTrustService: IWorkspaceTrustManagementService,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
	) {
		super();
		const provider = new NexusTabCompletionsProvider(
			agentHostService,
			configurationService,
			workspaceTrustService,
			workspaceContextService,
		);
		this._register(languageFeaturesService.inlineCompletionsProvider.register({ pattern: '**' }, provider));
	}
}

registerWorkbenchContribution2(NexusTabCompletionsContribution.ID, NexusTabCompletionsContribution, WorkbenchPhase.AfterRestored);
