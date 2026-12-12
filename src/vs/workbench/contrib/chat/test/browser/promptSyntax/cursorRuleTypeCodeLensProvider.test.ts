/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { createTextModel } from '../../../../../../editor/test/common/testTextModel.js';
import { LanguageFeaturesService } from '../../../../../../editor/common/services/languageFeaturesService.js';
import { CursorRuleTypeCodeLensProvider } from '../../../browser/promptSyntax/cursorRuleTypeCodeLensProvider.js';
import { SET_CURSOR_RULE_TYPE_COMMAND_ID } from '../../../browser/promptSyntax/cursorRuleTypeActions.js';
import { PromptFileParser } from '../../../common/promptSyntax/promptFileParser.js';
import { INSTRUCTIONS_LANGUAGE_ID } from '../../../common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../../common/promptSyntax/service/promptsService.js';

suite('CursorRuleTypeCodeLensProvider', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function createProvider() {
		const parser = new PromptFileParser();
		const promptsService: Pick<IPromptsService, 'getParsedPromptFile'> = {
			getParsedPromptFile: model => parser.parse(model.uri, model.getValue()),
		};
		return store.add(new CursorRuleTypeCodeLensProvider(
			new LanguageFeaturesService(),
			promptsService as IPromptsService,
		));
	}

	test('shows Always Apply CodeLens on Cursor .mdc rules and invokes Set Cursor Rule Type', () => {
		const provider = createProvider();
		const model = store.add(createTextModel(
			['---', 'alwaysApply: true', '---', '', 'Prefer tabs.'].join('\n'),
			INSTRUCTIONS_LANGUAGE_ID,
			undefined,
			URI.file('/workspace/.cursor/rules/style.mdc'),
		));

		const lenses = provider.provideCodeLenses(model, undefined!)?.lenses ?? [];
		assert.strictEqual(lenses.length, 1);
		assert.strictEqual(lenses[0].command?.title, 'Rule type: Always Apply');
		assert.strictEqual(lenses[0].command?.id, SET_CURSOR_RULE_TYPE_COMMAND_ID);
	});

	test('shows Agent Requested for description-only Cursor rules', () => {
		const provider = createProvider();
		const model = store.add(createTextModel(
			['---', 'description: When reviewing PRs', '---', '', 'Review carefully.'].join('\n'),
			INSTRUCTIONS_LANGUAGE_ID,
			undefined,
			URI.file('/workspace/.cursor/rules/review.mdc'),
		));

		const lenses = provider.provideCodeLenses(model, undefined!)?.lenses ?? [];
		assert.strictEqual(lenses[0]?.command?.title, 'Rule type: Agent Requested');
	});

	test('skips non-Cursor instruction files', () => {
		const provider = createProvider();
		const model = store.add(createTextModel(
			['---', 'applyTo: "**"', '---', '', 'General instructions.'].join('\n'),
			INSTRUCTIONS_LANGUAGE_ID,
			undefined,
			URI.file('/workspace/.github/instructions/style.instructions.md'),
		));

		assert.strictEqual(provider.provideCodeLenses(model, undefined!), undefined);
	});
});
