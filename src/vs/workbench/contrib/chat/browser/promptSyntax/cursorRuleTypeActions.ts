/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { ICodeEditorService } from '../../../../../editor/browser/services/codeEditorService.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { EditOperation } from '../../../../../editor/common/core/editOperation.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { ResourceContextKey } from '../../../../common/contextkeys.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { CHAT_CATEGORY } from '../actions/chatActions.js';
import { applyCursorRuleModeToContent, CursorRuleApplyMode, getCursorRuleApplyMode } from '../../common/promptSyntax/cursorRuleApplyMode.js';
import { isInCursorRulesFolder } from '../../common/promptSyntax/config/promptFileLocations.js';
import { evaluateApplyToPattern } from '../../common/promptSyntax/promptFileParser.js';
import { IPromptsService } from '../../common/promptSyntax/service/promptsService.js';

/** Command palette: change Always Apply / Auto / Agent Requested / Manual on a Cursor rule. */
export const SET_CURSOR_RULE_TYPE_COMMAND_ID = 'workbench.action.chat.setCursorRuleType';

type ModePick = IQuickPickItem & { mode: CursorRuleApplyMode };

const cursorRuleEditorWhen = ContextKeyExpr.or(
	ResourceContextKey.Extension.isEqualTo('.mdc'),
	ContextKeyExpr.regex(ResourceContextKey.Path.key, /[/\\]\.cursor[/\\]rules[/\\]/i),
	ContextKeyExpr.regex(ResourceContextKey.Path.key, /[/\\]\.nexuside[/\\]rules[/\\]/i),
);

class SetCursorRuleTypeAction extends Action2 {
	constructor() {
		super({
			id: SET_CURSOR_RULE_TYPE_COMMAND_ID,
			title: localize2('commands.setCursorRuleType.title', "Set Cursor Rule Type..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			menu: [
				{
					id: MenuId.EditorTitle,
					group: 'navigation',
					order: 10,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, cursorRuleEditorWhen),
				},
				{
					id: MenuId.EditorContext,
					group: '1_modification',
					order: 10,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, cursorRuleEditorWhen),
				},
			],
		});
	}

	public override async run(accessor: ServicesAccessor): Promise<void> {
		const codeEditorService = accessor.get(ICodeEditorService);
		const quickInputService = accessor.get(IQuickInputService);
		const notificationService = accessor.get(INotificationService);
		const promptsService = accessor.get(IPromptsService);

		const editor = codeEditorService.getActiveCodeEditor() ?? codeEditorService.getFocusedCodeEditor();
		if (!editor || !editor.hasModel()) {
			notificationService.error(localize('commands.setCursorRuleType.noEditor', "Open a Cursor rule (`.mdc` under `.cursor/rules`) to change its type."));
			return;
		}

		const model = editor.getModel();
		if (!isCursorRuleResource(model.uri)) {
			notificationService.error(localize('commands.setCursorRuleType.notCursorRule', "The active file is not a Cursor or NexusIDE rules file."));
			return;
		}

		const parsed = promptsService.getParsedPromptFile(model);
		const pattern = evaluateApplyToPattern(parsed.header, 'cursor');
		const headerDescription = parsed.header?.description;
		const current = getCursorRuleApplyMode(pattern, headerDescription);

		const picks: ModePick[] = [
			{ mode: 'always', label: localize('commands.setCursorRuleType.always', "Always Apply"), description: localize('commands.setCursorRuleType.alwaysDesc', "Include in every chat"), picked: current === 'always' },
			{ mode: 'auto', label: localize('commands.setCursorRuleType.auto', "Auto Attached"), description: localize('commands.setCursorRuleType.autoDesc', "Attach when matching globs are in context"), picked: current === 'auto' },
			{ mode: 'agent', label: localize('commands.setCursorRuleType.agent', "Agent Requested"), description: localize('commands.setCursorRuleType.agentDesc', "Agent may include based on description"), picked: current === 'agent' },
			{ mode: 'manual', label: localize('commands.setCursorRuleType.manual', "Manual"), description: localize('commands.setCursorRuleType.manualDesc', "Only when @-mentioned or attached"), picked: current === 'manual' },
		];

		const picked = await quickInputService.pick(picks, {
			placeHolder: localize('commands.setCursorRuleType.placeholder', "Select how this Cursor rule applies"),
			activeItem: picks.find(p => p.mode === current),
		});
		if (!picked) {
			return;
		}

		let globs: string | undefined;
		let nextDescription: string | undefined;
		if (picked.mode === 'auto') {
			const existingGlobs = parsed.header?.globs?.join(', ') || (pattern && pattern !== '**' ? pattern : undefined);
			globs = await quickInputService.input({
				prompt: localize('commands.setCursorRuleType.globsPrompt', "Globs for Auto Attached (comma-separated)"),
				value: existingGlobs ?? '**/*',
				placeHolder: '**/*.ts, src/**',
			});
			if (globs === undefined) {
				return;
			}
			globs = globs.trim() || '**/*';
		} else if (picked.mode === 'agent') {
			nextDescription = await quickInputService.input({
				prompt: localize('commands.setCursorRuleType.descriptionPrompt', "Description for Agent Requested (when the agent should include this rule)"),
				value: typeof headerDescription === 'string' ? headerDescription : '',
				placeHolder: localize('commands.setCursorRuleType.descriptionPlaceholder', "e.g. Apply when reviewing pull requests"),
			});
			if (nextDescription === undefined) {
				return;
			}
			nextDescription = nextDescription.trim() || localize('commands.setCursorRuleType.descriptionDefault', "Agent-requested rule");
		}

		rewriteCursorRuleMode(model, picked.mode, globs, nextDescription);
	}
}

function isCursorRuleResource(uri: URI): boolean {
	if (uri.path.toLowerCase().endsWith('.mdc')) {
		return true;
	}
	return isInCursorRulesFolder(uri);
}

function rewriteCursorRuleMode(model: ITextModel, mode: CursorRuleApplyMode, globs?: string, description?: string): void {
	const next = applyCursorRuleModeToContent(model.getValue(), mode, { globs, description });
	const fullRange = model.getFullModelRange();
	model.pushStackElement();
	model.pushEditOperations(null, [EditOperation.replaceMove(
		new Range(fullRange.startLineNumber, fullRange.startColumn, fullRange.endLineNumber, fullRange.endColumn),
		next,
	)], () => null);
	model.pushStackElement();
}

export function registerCursorRuleTypeActions(): DisposableStore {
	const store = new DisposableStore();
	store.add(registerAction2(SetCursorRuleTypeAction));
	return store;
}
