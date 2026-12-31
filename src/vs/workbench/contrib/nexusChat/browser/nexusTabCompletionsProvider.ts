/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Range } from '../../../../editor/common/core/range.js';
import {
	InlineCompletion,
	InlineCompletionContext,
	InlineCompletionEndOfLifeReason,
	InlineCompletionEndOfLifeReasonKind,
	InlineCompletions,
	InlineCompletionsDisposeReason,
	InlineCompletionsProvider,
	LifetimeSummary,
} from '../../../../editor/common/languages.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../editor/common/services/languageFeatures.js';
import { localize } from '../../../../nls.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import {
	buildTabAcceptedEdit,
	clipTabContext,
	clipTabSuffix,
	cursorTabWorkspaceRoots,
	ITabAcceptedEdit,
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

interface INexusTabInlineCompletion extends InlineCompletion {
	readonly insertText: string;
	readonly range: Range;
	readonly nexusAfterTabEdit?: ITabAcceptedEdit;
	readonly nexusWorkspaceFolder?: string;
	readonly nexusWorkspaceRoots?: readonly string[];
	readonly nexusResource?: string;
}

export class NexusTabCompletionsProvider implements InlineCompletionsProvider<InlineCompletions<INexusTabInlineCompletion>> {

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
	): Promise<InlineCompletions<INexusTabInlineCompletion> | undefined> {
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
		const workspaceFolder = folder?.uri.scheme === Schemas.file ? folder.uri.fsPath : undefined;
		const workspaceRoots = cursorTabWorkspaceRoots(
			workspaceFolder,
			this._workspaceContextService.getWorkspace().folders
				.filter(candidate => candidate.uri.scheme === Schemas.file)
				.map(candidate => candidate.uri.fsPath),
		);

		const result = await this._agentHostService.requestTabCompletion({
			resource: model.uri.toString(),
			languageId: model.getLanguageId(),
			prefix,
			suffix,
			workspaceFolder,
			workspaceRoots,
		}, token);

		if (token.isCancellationRequested || !result.insertText) {
			return undefined;
		}

		const range = Range.fromPositions(position, position);
		const oldLine = model.getLineContent(position.lineNumber);
		const edit = buildTabAcceptedEdit({
			insertText: result.insertText,
			startLineNumber: range.startLineNumber,
			startColumn: range.startColumn,
			endLineNumber: range.endLineNumber,
			endColumn: range.endColumn,
			replacedText: '',
			oldLine,
		});

		return {
			items: [{
				insertText: result.insertText,
				range,
				nexusAfterTabEdit: edit,
				nexusWorkspaceFolder: workspaceFolder,
				nexusWorkspaceRoots: workspaceRoots,
				nexusResource: model.uri.toString(),
			}],
		};
	}

	handleEndOfLifetime(
		_completions: InlineCompletions<INexusTabInlineCompletion>,
		item: INexusTabInlineCompletion,
		reason: InlineCompletionEndOfLifeReason<INexusTabInlineCompletion>,
		_lifetimeSummary: LifetimeSummary,
	): void {
		if (reason.kind !== InlineCompletionEndOfLifeReasonKind.Accepted) {
			return;
		}
		if (!item.nexusAfterTabEdit || !item.nexusResource || !this._agentHostService.reportTabFileEdit) {
			return;
		}
		void this._agentHostService.reportTabFileEdit({
			resource: item.nexusResource,
			workspaceFolder: item.nexusWorkspaceFolder,
			workspaceRoots: item.nexusWorkspaceRoots,
			edits: [item.nexusAfterTabEdit],
		});
	}

	disposeInlineCompletions(_completions: InlineCompletions<INexusTabInlineCompletion>, _reason: InlineCompletionsDisposeReason): void { }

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
