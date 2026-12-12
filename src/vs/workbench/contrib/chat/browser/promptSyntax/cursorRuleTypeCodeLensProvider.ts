/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { registerEditorFeature } from '../../../../../editor/common/editorFeatures.js';
import { CodeLens, CodeLensList, CodeLensProvider } from '../../../../../editor/common/languages.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../../editor/common/services/languageFeatures.js';
import { localize } from '../../../../../nls.js';
import { isInCursorRulesFolder } from '../../common/promptSyntax/config/promptFileLocations.js';
import { getCursorRuleApplyMode, getCursorRuleApplyModeLabel } from '../../common/promptSyntax/cursorRuleApplyMode.js';
import { evaluateApplyToPattern } from '../../common/promptSyntax/promptFileParser.js';
import { ALL_PROMPTS_LANGUAGE_SELECTOR, getPromptsTypeForLanguageId, PromptsType } from '../../common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../common/promptSyntax/service/promptsService.js';
import { SET_CURSOR_RULE_TYPE_COMMAND_ID } from './cursorRuleTypeActions.js';

/**
 * CodeLens on Cursor / NexusIDE `.mdc` rules showing the current apply mode
 * (Always Apply / Auto Attached / Agent Requested / Manual). Clicking runs
 * {@link SET_CURSOR_RULE_TYPE_COMMAND_ID}.
 */
export class CursorRuleTypeCodeLensProvider extends Disposable implements CodeLensProvider {

	constructor(
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@IPromptsService private readonly promptsService: IPromptsService,
	) {
		super();
		this._register(languageFeaturesService.codeLensProvider.register(ALL_PROMPTS_LANGUAGE_SELECTOR, this));
	}

	provideCodeLenses(model: ITextModel, _token: CancellationToken): CodeLensList | undefined {
		if (!isCursorRuleResource(model.uri)) {
			return undefined;
		}
		const promptType = getPromptsTypeForLanguageId(model.getLanguageId());
		if (promptType !== PromptsType.instructions) {
			return undefined;
		}

		const parsed = this.promptsService.getParsedPromptFile(model);
		const header = parsed.header;
		if (!header) {
			return undefined;
		}

		const pattern = evaluateApplyToPattern(header, 'cursor');
		const mode = getCursorRuleApplyMode(pattern, header.description);
		const label = getCursorRuleApplyModeLabel(mode);
		const range = header.range.collapseToStart();

		const codeLens: CodeLens = {
			range: new Range(range.startLineNumber, range.startColumn, range.startLineNumber, range.startColumn),
			command: {
				title: localize('cursorRuleType.codeLens', "Rule type: {0}", label),
				id: SET_CURSOR_RULE_TYPE_COMMAND_ID,
			},
		};
		return { lenses: [codeLens] };
	}
}

function isCursorRuleResource(uri: URI): boolean {
	if (uri.path.toLowerCase().endsWith('.mdc')) {
		return true;
	}
	return isInCursorRulesFolder(uri);
}

registerEditorFeature(CursorRuleTypeCodeLensProvider);
