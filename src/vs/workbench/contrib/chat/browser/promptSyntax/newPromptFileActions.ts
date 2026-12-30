/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { getCodeEditor, ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { SnippetController2 } from '../../../../../editor/contrib/snippet/browser/snippetController2.js';
import { SnippetParser } from '../../../../../editor/contrib/snippet/browser/snippetParser.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService, NeverShowAgainScope, Severity } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { getLanguageIdForPromptsType, PromptsType, Target } from '../../common/promptSyntax/promptTypes.js';
import { IUserDataSyncEnablementService, SyncResource } from '../../../../../platform/userDataSync/common/userDataSync.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { CONFIGURE_SYNC_COMMAND_ID } from '../../../../services/userDataSync/common/userDataSync.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { CHAT_CATEGORY } from '../actions/chatActions.js';
import { askForPromptFileName } from './pickers/askForPromptName.js';
import { askForPromptSourceFolder } from './pickers/askForPromptSourceFolder.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { CURSOR_AGENTS_SOURCE_FOLDER, CURSOR_RULES_SOURCE_FOLDER, CURSOR_SKILLS_SOURCE_FOLDER, CURSOR_USER_AGENTS_SOURCE_FOLDER, CURSOR_USER_RULES_SOURCE_FOLDER, CURSOR_USER_SKILLS_SOURCE_FOLDER, getAgentFileExtensionForFolder, getCleanPromptName, getInstructionsFileExtensionForFolder, isInCursorAgentsFolder, MDC_FILE_EXTENSION, NEXUS_AGENTS_SOURCE_FOLDER, NEXUS_RULES_SOURCE_FOLDER, NEXUS_SKILLS_SOURCE_FOLDER, NEXUS_USER_AGENTS_SOURCE_FOLDER, NEXUS_USER_RULES_SOURCE_FOLDER, NEXUS_USER_SKILLS_SOURCE_FOLDER, SKILL_FILENAME, VALID_SKILL_NAME_REGEX } from '../../common/promptSyntax/config/promptFileLocations.js';
import { type CursorRuleApplyMode, getCursorRuleApplyModeLabel } from '../../common/promptSyntax/cursorRuleApplyMode.js';
import { PromptsStorage } from '../../common/promptSyntax/service/promptsService.js';
import { getTarget } from '../../common/promptSyntax/languageProviders/promptFileAttributes.js';

/**
 * Options to override the default folder-picker and editor-open behaviour
 * of the new-prompt-file actions. The agentic editor passes these to open
 * files in the embedded editor and pre-resolve the target folder.
 */
export interface INewPromptOptions {
	readonly targetFolder?: URI;
	readonly targetStorage?: PromptsStorage;
	readonly openFile?: (uri: URI) => Promise<ICodeEditor | undefined>;
	/**
	 * Override the file extension (e.g. `.md` for Claude rules instead of
	 * `.instructions.md`). When set, the name picker uses this extension
	 * instead of the default for the prompt type.
	 */
	readonly fileExtension?: string;
	/**
	 * Cursor project/user rule apply mode for `.mdc` frontmatter when creating
	 * under `.cursor/rules` (or NexusIDE rules). Picked by New Cursor Rule…
	 */
	readonly cursorRuleApplyMode?: CursorRuleApplyMode;
	/** Auto Attached `globs` when creating a Cursor rule (comma-separated). */
	readonly cursorRuleGlobs?: string;
	/** Agent Requested `description` when creating a Cursor rule. */
	readonly cursorRuleDescription?: string;
}

class AbstractNewPromptFileAction extends Action2 {

	constructor(id: string, title: string, private readonly type: PromptsType) {
		super({
			id,
			title,
			f1: false,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const logService = accessor.get(ILogService);
		const openerService = accessor.get(IOpenerService);
		const commandService = accessor.get(ICommandService);
		const notificationService = accessor.get(INotificationService);
		const userDataSyncEnablementService = accessor.get(IUserDataSyncEnablementService);
		const editorService = accessor.get(IEditorService);
		const fileService = accessor.get(IFileService);
		const instaService = accessor.get(IInstantiationService);

		let folderUri: URI;
		let storage: string;
		if (options?.targetFolder) {
			folderUri = options.targetFolder;
			storage = options.targetStorage ?? PromptsStorage.local;
		} else {
			const selectedFolder = await instaService.invokeFunction(askForPromptSourceFolder, this.type);
			if (!selectedFolder) {
				return;
			}
			folderUri = selectedFolder.uri;
			storage = selectedFolder.storage;
		}

		const fileExtension = options?.fileExtension
			?? (this.type === PromptsType.instructions ? getInstructionsFileExtensionForFolder(folderUri) : undefined)
			?? (this.type === PromptsType.agent ? getAgentFileExtensionForFolder(folderUri) : undefined);
		const fileName = await instaService.invokeFunction(askForPromptFileName, this.type, folderUri, undefined, fileExtension);
		if (!fileName) {
			return;
		}
		// create the prompt file

		await fileService.createFolder(folderUri);

		const promptUri = URI.joinPath(folderUri, fileName);
		const contentSnippet = getDefaultContentSnippet(this.type, getCleanPromptName(promptUri), getTarget(this.type, promptUri), promptUri, options?.cursorRuleApplyMode, options?.cursorRuleGlobs, options?.cursorRuleDescription);
		// Write the template before open so non-text openers still get Cursor/Claude/default content.
		await fileService.createFile(promptUri, VSBuffer.fromString(SnippetParser.asInsertText(contentSnippet)));

		let editor: ICodeEditor | null | undefined;
		if (options?.openFile) {
			editor = await options.openFile(promptUri);
		} else {
			await openerService.open(promptUri);
			editor = getCodeEditor(editorService.activeTextEditorControl);
		}
		if (editor && editor.hasModel() && isEqual(editor.getModel().uri, promptUri)) {
			SnippetController2.get(editor)?.apply([{
				range: editor.getModel().getFullModelRange(),
				template: contentSnippet,
			}]);
		}

		if (storage !== 'user') {
			return;
		}

		// due to PII concerns, synchronization of the 'user' reusable prompts
		// is disabled by default, but we want to make that fact clear to the user
		// hence after a 'user' prompt is create, we check if the synchronization
		// was explicitly configured before, and if it wasn't, we show a suggestion
		// to enable the synchronization logic in the Settings Sync configuration

		const isConfigured = userDataSyncEnablementService
			.isResourceEnablementConfigured(SyncResource.Prompts);
		const isSettingsSyncEnabled = userDataSyncEnablementService.isEnabled();

		// if prompts synchronization has already been configured before or
		// if settings sync service is currently disabled, nothing to do
		if ((isConfigured === true) || (isSettingsSyncEnabled === false)) {
			return;
		}

		// show suggestion to enable synchronization of the user prompts and instructions to the user
		notificationService.prompt(
			Severity.Info,
			localize(
				'workbench.command.prompts.create.user.enable-sync-notification',
				"Do you want to backup and sync your user prompt, instruction and custom agent files with Setting Sync?'",
			),
			[
				{
					label: localize('enable.capitalized', "Enable"),
					run: () => {
						commandService.executeCommand(CONFIGURE_SYNC_COMMAND_ID)
							.catch((error) => {
								logService.error(`Failed to run '${CONFIGURE_SYNC_COMMAND_ID}' command: ${error}.`);
							});
					},
				},
				{
					label: localize('learnMore.capitalized', "Learn More"),
					run: () => {
						openerService.open(URI.parse('https://aka.ms/vscode-settings-sync-help'));
					},
				},
			],
			{
				neverShowAgain: {
					id: 'workbench.command.prompts.create.user.enable-sync-notification',
					scope: NeverShowAgainScope.PROFILE,
				},
			},
		);
	}
}

export interface ICursorRuleContentSnippetOptions {
	readonly globs?: string;
	readonly description?: string;
}

/** Cursor `.mdc` template for the selected Settings → Rules apply mode. */
export function getCursorRuleContentSnippet(mode: CursorRuleApplyMode = 'always', options?: ICursorRuleContentSnippetOptions): string {
	const tip = `<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->`;
	const body = `\${1:Provide project context and coding guidelines for the agent.}`;
	const descriptionPlaceholder = options?.description?.trim()
		? options.description.trim()
		: undefined;
	switch (mode) {
		case 'always':
			return [
				`---`,
				`description: \${2:Describe what this rule covers}`,
				`alwaysApply: true`,
				`---`,
				``,
				tip,
				``,
				body,
			].join('\n');
		case 'auto': {
			const globsValue = options?.globs?.trim() || '**/*';
			return [
				`---`,
				`description: \${2:Describe what this rule covers}`,
				`globs: ${globsValue}`,
				`---`,
				``,
				tip,
				``,
				body,
			].join('\n');
		}
		case 'agent': {
			const descriptionValue = descriptionPlaceholder
				?? 'Describe when the agent should include this rule';
			const descriptionLine = descriptionPlaceholder
				? `description: ${descriptionValue}`
				: `description: \${2:${descriptionValue}}`;
			return [
				`---`,
				descriptionLine,
				`---`,
				``,
				tip,
				``,
				body,
			].join('\n');
		}
		case 'manual':
			return [
				`---`,
				`---`,
				``,
				tip,
				``,
				body,
			].join('\n');
		default: {
			const _exhaustive: never = mode;
			return _exhaustive;
		}
	}
}

function getDefaultContentSnippet(promptType: PromptsType, name: string | undefined, target: Target, uri?: URI, cursorRuleApplyMode?: CursorRuleApplyMode, cursorRuleGlobs?: string, cursorRuleDescription?: string): string {
	switch (promptType) {
		case PromptsType.prompt:
			return [
				`---`,
				`name: ${name ?? '${1:prompt-name}'}`,
				`description: \${2:Describe when to use this prompt}`,
				`---`,
				``,
				`<!-- Tip: Use /create-prompt in chat to generate content with agent assistance -->`,
				``,
				`\${3:Define the prompt content here. You can include instructions, examples, and any other relevant information to guide the AI's responses.}`,
			].join('\n');
		case PromptsType.instructions:
			if (target === Target.Claude) {
				return [
					`---`,
					`description: \${1:Describe when these instructions should be loaded}`,
					`paths:`,
					`. - "src/**/*.ts"`,
					`---`,
					``,
					`<!-- Tip: Use /create-instructions in chat to generate content with agent assistance -->`,
					``,
					`\${2:Provide coding guidelines that AI should follow when generating code, answering questions, or reviewing changes.}`,
				].join('\n');
			} else if (target === Target.Cursor) {
				return getCursorRuleContentSnippet(cursorRuleApplyMode ?? 'always', {
					globs: cursorRuleGlobs,
					description: cursorRuleDescription,
				});
			} else {
				return [
					`---`,
					`description: \${1:Describe when these instructions should be loaded by the agent based on task context}`,
					`# applyTo: '\${1|**,**/*.ts|}' # when provided, instructions will automatically be added to the request context when the pattern matches an attached file`,
					`---`,
					``,
					`<!-- Tip: Use /create-instructions in chat to generate content with agent assistance -->`,
					``,
					`\${2:Provide project context and coding guidelines that AI should follow when generating code, answering questions, or reviewing changes.}`,
				].join('\n');
			}
		case PromptsType.agent:
			if (uri && isInCursorAgentsFolder(uri)) {
				return [
					`---`,
					`name: ${name ?? '${1:agent-name}'}`,
					`description: \${2:Describe what this custom agent does and when to use it.}`,
					`---`,
					``,
					`<!-- Tip: Use /create-agent in chat to generate content with agent assistance -->`,
					``,
					`\${3:Define the agent's behavior and instructions.}`,
				].join('\n');
			}
			if (target === Target.Claude) {
				return [
					`---`,
					`name: ${name ?? '${1:agent-name}'}`,
					`description: \${2:Describe what this custom agent does and when to use it.}`,
					`tools: Read, Grep, Glob, Bash # specify the tools this agent can use. If not set, all enabled tools are allowed.`,
					`---`,
					``,
					`<!-- Tip: Use /create-agent in chat to generate content with agent assistance -->`,
					``,
					`\${4:Define what this custom agent does, including its behavior, capabilities, and any specific instructions for its operation.}`,
				].join('\n');
			} else {
				return [
					`---`,
					`name: ${name ?? '${1:agent-name}'}`,
					`description: \${2:Describe what this custom agent does and when to use it.}`,
					`argument-hint: \${3:The inputs this agent expects, e.g., "a task to implement" or "a question to answer".}`,
					`# tools: ['vscode', 'execute', 'read', 'agent', 'edit', 'search', 'web', 'todo'] # specify the tools this agent can use. If not set, all enabled tools are allowed.`,
					`---`,
					``,
					`<!-- Tip: Use /create-agent in chat to generate content with agent assistance -->`,
					``,
					`\${4:Define what this custom agent does, including its behavior, capabilities, and any specific instructions for its operation.}`,
				].join('\n');
			}
		case PromptsType.skill:
			return [
				`---`,
				`name: ${name ?? '${1:skill-name}'}`,
				`description: \${2:Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.}`,
				`---`,
				``,
				`<!-- Tip: Use /create-skill in chat to generate content with agent assistance -->`,
				``,
				`\${3:Define the functionality provided by this skill, including detailed instructions and examples}`,
			].join('\n');
		default:
			throw new Error(`Unsupported prompt type: ${promptType}`);
	}
}



export const NEW_PROMPT_COMMAND_ID = 'workbench.command.new.prompt';
export const NEW_INSTRUCTIONS_COMMAND_ID = 'workbench.command.new.instructions';
export const NEW_AGENT_COMMAND_ID = 'workbench.command.new.agent';
export const NEW_SKILL_COMMAND_ID = 'workbench.command.new.skill';
/** Cursor-shaped project rule (`.cursor/rules/*.mdc`). */
export const NEW_CURSOR_RULE_COMMAND_ID = 'workbench.command.new.cursorRule';
export const NEW_CURSOR_USER_RULE_COMMAND_ID = 'workbench.command.new.cursorUserRule';
/** Cursor-shaped project skill (`.cursor/skills/<name>/SKILL.md`). */
export const NEW_CURSOR_SKILL_COMMAND_ID = 'workbench.command.new.cursorSkill';
/** Cursor-shaped user skill (`~/.cursor/skills/<name>/SKILL.md`). */
export const NEW_CURSOR_USER_SKILL_COMMAND_ID = 'workbench.command.new.cursorUserSkill';
/** Cursor-shaped project custom agent (`.cursor/agents/*.md`). */
export const NEW_CURSOR_AGENT_COMMAND_ID = 'workbench.command.new.cursorAgent';
/** Cursor-shaped user custom agent (`~/.cursor/agents/*.md`). */
export const NEW_CURSOR_USER_AGENT_COMMAND_ID = 'workbench.command.new.cursorUserAgent';

/** Customizations → Agents create prefers Cursor project/user agent commands. */
export function getCursorAgentCreateCommandId(isUser: boolean): string {
	return isUser ? NEW_CURSOR_USER_AGENT_COMMAND_ID : NEW_CURSOR_AGENT_COMMAND_ID;
}

/** Customizations → Skills create prefers Cursor project/user skill commands. */
export function getCursorSkillCreateCommandId(isUser: boolean): string {
	return isUser ? NEW_CURSOR_USER_SKILL_COMMAND_ID : NEW_CURSOR_SKILL_COMMAND_ID;
}

class NewPromptFileAction extends AbstractNewPromptFileAction {
	constructor() {
		super(NEW_PROMPT_COMMAND_ID, localize('commands.new.prompt.local.title', "New Prompt File..."), PromptsType.prompt);
	}
}

class NewInstructionsFileAction extends AbstractNewPromptFileAction {
	constructor() {
		super(NEW_INSTRUCTIONS_COMMAND_ID, localize('commands.new.instructions.local.title', "New Instructions File..."), PromptsType.instructions);
	}
}

class NewAgentFileAction extends AbstractNewPromptFileAction {
	constructor() {
		super(NEW_AGENT_COMMAND_ID, localize('commands.new.agent.local.title', "New Custom Agent..."), PromptsType.agent);
	}
}

class NewSkillFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_SKILL_COMMAND_ID,
			title: localize('commands.new.skill.local.title', "New Skill File..."),
			f1: false,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const openerService = accessor.get(IOpenerService);
		const editorService = accessor.get(IEditorService);
		const fileService = accessor.get(IFileService);
		const instaService = accessor.get(IInstantiationService);
		const quickInputService = accessor.get(IQuickInputService);

		let folderUri: URI;
		if (options?.targetFolder) {
			folderUri = options.targetFolder;
		} else {
			const selectedFolder = await instaService.invokeFunction(askForPromptSourceFolder, PromptsType.skill);
			if (!selectedFolder) {
				return;
			}
			folderUri = selectedFolder.uri;
		}

		// Ask for skill name (will be the folder name)
		// Per agentskills.io/specification: name must be 1-64 chars, lowercase alphanumeric + hyphens,
		// no leading/trailing hyphens, no consecutive hyphens, must match folder name
		const skillName = await quickInputService.input({
			prompt: localize('commands.new.skill.name.prompt', "Enter a name for the skill (lowercase letters, numbers, and hyphens only)"),
			placeHolder: localize('commands.new.skill.name.placeholder', "e.g., pdf-processing, data-analysis"),
			validateInput: async (value) => {
				if (!value || !value.trim()) {
					return localize('commands.new.skill.name.required', "Skill name is required");
				}
				const name = value.trim();
				if (name.length > 64) {
					return localize('commands.new.skill.name.tooLong', "Skill name must be 64 characters or less");
				}
				// Per spec: lowercase alphanumeric and hyphens only
				if (!VALID_SKILL_NAME_REGEX.test(name)) {
					return localize('commands.new.skill.name.invalidChars', "Skill name may only contain lowercase letters, numbers, and hyphens");
				}
				if (name.startsWith('-') || name.endsWith('-')) {
					return localize('commands.new.skill.name.hyphenEdge', "Skill name must not start or end with a hyphen");
				}
				if (name.includes('--')) {
					return localize('commands.new.skill.name.consecutiveHyphens', "Skill name must not contain consecutive hyphens");
				}
				return undefined;
			}
		});

		if (!skillName) {
			return;
		}

		const trimmedName = skillName.trim();

		// Create the skill folder and SKILL.md file
		const skillFolder = URI.joinPath(folderUri, trimmedName);
		await fileService.createFolder(skillFolder);

		const skillFileUri = URI.joinPath(skillFolder, SKILL_FILENAME);
		const template = getDefaultContentSnippet(PromptsType.skill, trimmedName, Target.Undefined);
		await fileService.createFile(skillFileUri, VSBuffer.fromString(SnippetParser.asInsertText(template)));

		let editor: ICodeEditor | null | undefined;
		if (options?.openFile) {
			editor = await options.openFile(skillFileUri);
		} else {
			await openerService.open(skillFileUri);
			editor = getCodeEditor(editorService.activeTextEditorControl);
		}
		if (editor && editor.hasModel() && isEqual(editor.getModel().uri, skillFileUri)) {
			SnippetController2.get(editor)?.apply([{
				range: editor.getModel().getFullModelRange(),
				template,
			}]);
		}
	}
}

class NewUntitledPromptFileAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.command.new.untitled.prompt',
			title: localize2('commands.new.untitled.prompt.title', "New Untitled Prompt File"),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
		});
	}

	public override async run(accessor: ServicesAccessor) {
		const editorService = accessor.get(IEditorService);

		const languageId = getLanguageIdForPromptsType(PromptsType.prompt);

		const input = await editorService.openEditor({
			resource: undefined,
			languageId,
			options: {
				pinned: true
			}
		});
		const type = PromptsType.prompt;

		const editor = getCodeEditor(editorService.activeTextEditorControl);
		if (editor && editor.hasModel()) {
			SnippetController2.get(editor)?.apply([{
				range: editor.getModel().getFullModelRange(),
				template: getDefaultContentSnippet(type, undefined, Target.Undefined),
			}]);
		}

		return input;
	}
}

type CursorRuleModePick = IQuickPickItem & { mode: CursorRuleApplyMode };

type CursorRuleCreateDetails = {
	readonly mode: CursorRuleApplyMode;
	readonly globs?: string;
	readonly description?: string;
};

/** Cursor Settings → Rules type picker when creating a new `.mdc` rule. */
async function askForCursorRuleApplyMode(quickInputService: IQuickInputService): Promise<CursorRuleApplyMode | undefined> {
	const picks: CursorRuleModePick[] = [
		{ mode: 'always', label: getCursorRuleApplyModeLabel('always'), description: localize('commands.new.cursorRule.alwaysDesc', "Include in every chat"), picked: true },
		{ mode: 'auto', label: getCursorRuleApplyModeLabel('auto'), description: localize('commands.new.cursorRule.autoDesc', "Attach when matching globs are in context") },
		{ mode: 'agent', label: getCursorRuleApplyModeLabel('agent'), description: localize('commands.new.cursorRule.agentDesc', "Agent may include based on description") },
		{ mode: 'manual', label: getCursorRuleApplyModeLabel('manual'), description: localize('commands.new.cursorRule.manualDesc', "Only when @-mentioned or attached") },
	];
	const picked = await quickInputService.pick(picks, {
		placeHolder: localize('commands.new.cursorRule.typePlaceholder', "Select how this Cursor rule applies"),
		activeItem: picks[0],
	});
	return picked?.mode;
}

/**
 * After apply mode, collect Auto globs / Agent description (Cursor Settings → Rules create).
 * Returns undefined if the user cancels an input step.
 */
async function askForCursorRuleCreateDetails(
	quickInputService: IQuickInputService,
	mode: CursorRuleApplyMode,
	options?: INewPromptOptions,
): Promise<CursorRuleCreateDetails | undefined> {
	if (mode === 'auto') {
		if (options?.cursorRuleGlobs !== undefined) {
			return { mode, globs: options.cursorRuleGlobs.trim() || '**/*' };
		}
		const globs = await quickInputService.input({
			prompt: localize('commands.new.cursorRule.globsPrompt', "Globs for Auto Attached (comma-separated)"),
			value: '**/*',
			placeHolder: '**/*.ts, src/**',
		});
		if (globs === undefined) {
			return undefined;
		}
		return { mode, globs: globs.trim() || '**/*' };
	}
	if (mode === 'agent') {
		if (options?.cursorRuleDescription !== undefined) {
			return { mode, description: options.cursorRuleDescription.trim() || localize('commands.new.cursorRule.descriptionDefault', "Agent-requested rule") };
		}
		const description = await quickInputService.input({
			prompt: localize('commands.new.cursorRule.descriptionPrompt', "Description for Agent Requested (when the agent should include this rule)"),
			value: '',
			placeHolder: localize('commands.new.cursorRule.descriptionPlaceholder', "e.g. Apply when reviewing pull requests"),
		});
		if (description === undefined) {
			return undefined;
		}
		return {
			mode,
			description: description.trim() || localize('commands.new.cursorRule.descriptionDefault', "Agent-requested rule"),
		};
	}
	return { mode };
}

/**
 * Creates a Cursor skill under `.cursor/skills/<name>/SKILL.md`.
 */
class NewCursorSkillFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_SKILL_COMMAND_ID,
			title: localize2('commands.new.cursorSkill.title', "New Cursor Skill..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const workspaceService = accessor.get(IWorkspaceContextService);
		const quickInputService = accessor.get(IQuickInputService);

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const folders = workspaceService.getWorkspace().folders;
			if (folders.length === 0) {
				return;
			}
			if (folders.length === 1) {
				targetFolder = URI.joinPath(folders[0].uri, CURSOR_SKILLS_SOURCE_FOLDER);
			} else {
				type FolderPick = IQuickPickItem & { folder: URI };
				const picks: FolderPick[] = folders.flatMap(folder => ([
					{
						label: localize('commands.new.cursorSkill.cursorFolder', "{0}/.cursor/skills", folder.name),
						folder: URI.joinPath(folder.uri, CURSOR_SKILLS_SOURCE_FOLDER),
					},
					{
						label: localize('commands.new.cursorSkill.nexusFolder', "{0}/.nexuside/skills", folder.name),
						folder: URI.joinPath(folder.uri, NEXUS_SKILLS_SOURCE_FOLDER),
					},
				]));
				const picked = await quickInputService.pick(picks, {
					placeHolder: localize('commands.new.cursorSkill.location', "Select a folder for the new Cursor skill"),
				});
				if (!picked) {
					return;
				}
				targetFolder = picked.folder;
			}
		}

		await commandService.executeCommand(NEW_SKILL_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.local,
		} satisfies INewPromptOptions);
	}
}

/**
 * Creates a Cursor custom agent under `.cursor/agents` (plain `.md`).
 */
class NewCursorAgentFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_AGENT_COMMAND_ID,
			title: localize2('commands.new.cursorAgent.title', "New Cursor Agent..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const workspaceService = accessor.get(IWorkspaceContextService);
		const quickInputService = accessor.get(IQuickInputService);

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const folders = workspaceService.getWorkspace().folders;
			if (folders.length === 0) {
				return;
			}
			if (folders.length === 1) {
				targetFolder = URI.joinPath(folders[0].uri, CURSOR_AGENTS_SOURCE_FOLDER);
			} else {
				type FolderPick = IQuickPickItem & { folder: URI };
				const picks: FolderPick[] = folders.flatMap(folder => ([
					{
						label: localize('commands.new.cursorAgent.cursorFolder', "{0}/.cursor/agents", folder.name),
						folder: URI.joinPath(folder.uri, CURSOR_AGENTS_SOURCE_FOLDER),
					},
					{
						label: localize('commands.new.cursorAgent.nexusFolder', "{0}/.nexuside/agents", folder.name),
						folder: URI.joinPath(folder.uri, NEXUS_AGENTS_SOURCE_FOLDER),
					},
				]));
				const picked = await quickInputService.pick(picks, {
					placeHolder: localize('commands.new.cursorAgent.location', "Select a folder for the new Cursor agent"),
				});
				if (!picked) {
					return;
				}
				targetFolder = picked.folder;
			}
		}

		await commandService.executeCommand(NEW_AGENT_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.local,
			fileExtension: options?.fileExtension ?? '.md',
		} satisfies INewPromptOptions);
	}
}

/**
 * Creates a Cursor user custom agent under `~/.cursor/agents` (plain `.md`).
 * Optionally offers `~/.nexuside/agents`. Works without a workspace folder.
 */
class NewCursorUserAgentFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_USER_AGENT_COMMAND_ID,
			title: localize2('commands.new.cursorUserAgent.title', "New Cursor User Agent..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const pathService = accessor.get(IPathService);
		const quickInputService = accessor.get(IQuickInputService);

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const userHome = await pathService.userHome();
			const cursorFolder = URI.joinPath(userHome, '.cursor', 'agents');
			const nexusFolder = URI.joinPath(userHome, '.nexuside', 'agents');
			type FolderPick = IQuickPickItem & { folder: URI };
			const picks: FolderPick[] = [
				{
					label: localize('commands.new.cursorUserAgent.cursorFolder', CURSOR_USER_AGENTS_SOURCE_FOLDER),
					folder: cursorFolder,
					description: localize('commands.new.cursorUserAgent.cursorDefault', "Default"),
				},
				{
					label: localize('commands.new.cursorUserAgent.nexusFolder', NEXUS_USER_AGENTS_SOURCE_FOLDER),
					folder: nexusFolder,
				},
			];
			const picked = await quickInputService.pick(picks, {
				placeHolder: localize('commands.new.cursorUserAgent.location', "Select a folder for the new Cursor user agent"),
			});
			if (!picked) {
				return;
			}
			targetFolder = picked.folder;
		}

		await commandService.executeCommand(NEW_AGENT_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.user,
			fileExtension: options?.fileExtension ?? '.md',
		} satisfies INewPromptOptions);
	}
}

/**
 * Creates a Cursor user skill under `~/.cursor/skills/<name>/SKILL.md`.
 * Optionally offers `~/.nexuside/skills`. Works without a workspace folder.
 */
class NewCursorUserSkillFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_USER_SKILL_COMMAND_ID,
			title: localize2('commands.new.cursorUserSkill.title', "New Cursor User Skill..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const pathService = accessor.get(IPathService);
		const quickInputService = accessor.get(IQuickInputService);

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const userHome = await pathService.userHome();
			const cursorFolder = URI.joinPath(userHome, '.cursor', 'skills');
			const nexusFolder = URI.joinPath(userHome, '.nexuside', 'skills');
			type FolderPick = IQuickPickItem & { folder: URI };
			const picks: FolderPick[] = [
				{
					label: localize('commands.new.cursorUserSkill.cursorFolder', CURSOR_USER_SKILLS_SOURCE_FOLDER),
					folder: cursorFolder,
					description: localize('commands.new.cursorUserSkill.cursorDefault', "Default"),
				},
				{
					label: localize('commands.new.cursorUserSkill.nexusFolder', NEXUS_USER_SKILLS_SOURCE_FOLDER),
					folder: nexusFolder,
				},
			];
			const picked = await quickInputService.pick(picks, {
				placeHolder: localize('commands.new.cursorUserSkill.location', "Select a folder for the new Cursor user skill"),
			});
			if (!picked) {
				return;
			}
			targetFolder = picked.folder;
		}

		await commandService.executeCommand(NEW_SKILL_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.user,
		} satisfies INewPromptOptions);
	}
}


/**
 * Creates a Cursor project rule under `.cursor/rules` (`.mdc` + apply-mode frontmatter).
 * Falls back to `.nexuside/rules` when the user picks that destination in multi-root workspaces.
 */
class NewCursorRuleFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_RULE_COMMAND_ID,
			title: localize2('commands.new.cursorRule.title', "New Cursor Rule..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const workspaceService = accessor.get(IWorkspaceContextService);
		const quickInputService = accessor.get(IQuickInputService);

		const cursorRuleApplyMode = options?.cursorRuleApplyMode ?? await askForCursorRuleApplyMode(quickInputService);
		if (!cursorRuleApplyMode) {
			return;
		}
		const details = await askForCursorRuleCreateDetails(quickInputService, cursorRuleApplyMode, options);
		if (!details) {
			return;
		}

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const folders = workspaceService.getWorkspace().folders;
			if (folders.length === 0) {
				return;
			}
			if (folders.length === 1) {
				targetFolder = URI.joinPath(folders[0].uri, CURSOR_RULES_SOURCE_FOLDER);
			} else {
				type FolderPick = IQuickPickItem & { folder: URI };
				const picks: FolderPick[] = folders.flatMap(folder => ([
					{
						label: localize('commands.new.cursorRule.cursorFolder', "{0}/.cursor/rules", folder.name),
						folder: URI.joinPath(folder.uri, CURSOR_RULES_SOURCE_FOLDER),
					},
					{
						label: localize('commands.new.cursorRule.nexusFolder', "{0}/.nexuside/rules", folder.name),
						folder: URI.joinPath(folder.uri, NEXUS_RULES_SOURCE_FOLDER),
					},
				]));
				const picked = await quickInputService.pick(picks, {
					placeHolder: localize('commands.new.cursorRule.location', "Select a folder for the new Cursor rule"),
				});
				if (!picked) {
					return;
				}
				targetFolder = picked.folder;
			}
		}

		await commandService.executeCommand(NEW_INSTRUCTIONS_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.local,
			fileExtension: options?.fileExtension ?? MDC_FILE_EXTENSION,
			cursorRuleApplyMode: details.mode,
			cursorRuleGlobs: details.globs,
			cursorRuleDescription: details.description,
		} satisfies INewPromptOptions);
	}
}

/**
 * Creates a Cursor user rule under `~/.cursor/rules` (`.mdc` + alwaysApply/globs).
 * Optionally offers `~/.nexuside/rules`. Works without a workspace folder.
 */
class NewCursorUserRuleFileAction extends Action2 {
	constructor() {
		super({
			id: NEW_CURSOR_USER_RULE_COMMAND_ID,
			title: localize2('commands.new.cursorUserRule.title', "New Cursor User Rule..."),
			f1: true,
			precondition: ChatContextKeys.enabled,
			category: CHAT_CATEGORY,
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib
			},
			menu: {
				id: MenuId.CommandPalette,
				when: ChatContextKeys.enabled
			}
		});
	}

	public override async run(accessor: ServicesAccessor, options?: INewPromptOptions) {
		const commandService = accessor.get(ICommandService);
		const pathService = accessor.get(IPathService);
		const quickInputService = accessor.get(IQuickInputService);

		const cursorRuleApplyMode = options?.cursorRuleApplyMode ?? await askForCursorRuleApplyMode(quickInputService);
		if (!cursorRuleApplyMode) {
			return;
		}
		const details = await askForCursorRuleCreateDetails(quickInputService, cursorRuleApplyMode, options);
		if (!details) {
			return;
		}

		let targetFolder = options?.targetFolder;
		if (!targetFolder) {
			const userHome = await pathService.userHome();
			const cursorFolder = URI.joinPath(userHome, '.cursor', 'rules');
			const nexusFolder = URI.joinPath(userHome, '.nexuside', 'rules');
			type FolderPick = IQuickPickItem & { folder: URI };
			const picks: FolderPick[] = [
				{
					label: localize('commands.new.cursorUserRule.cursorFolder', CURSOR_USER_RULES_SOURCE_FOLDER),
					folder: cursorFolder,
					description: localize('commands.new.cursorUserRule.cursorDefault', "Default"),
				},
				{
					label: localize('commands.new.cursorUserRule.nexusFolder', NEXUS_USER_RULES_SOURCE_FOLDER),
					folder: nexusFolder,
				},
			];
			const picked = await quickInputService.pick(picks, {
				placeHolder: localize('commands.new.cursorUserRule.location', "Select a folder for the new Cursor user rule"),
			});
			if (!picked) {
				return;
			}
			targetFolder = picked.folder;
		}

		await commandService.executeCommand(NEW_INSTRUCTIONS_COMMAND_ID, {
			...options,
			targetFolder,
			targetStorage: options?.targetStorage ?? PromptsStorage.user,
			fileExtension: options?.fileExtension ?? MDC_FILE_EXTENSION,
			cursorRuleApplyMode: details.mode,
			cursorRuleGlobs: details.globs,
			cursorRuleDescription: details.description,
		} satisfies INewPromptOptions);
	}
}

export function registerNewPromptFileActions(): DisposableStore {
	const store = new DisposableStore();
	store.add(registerAction2(NewPromptFileAction));
	store.add(registerAction2(NewInstructionsFileAction));
	store.add(registerAction2(NewAgentFileAction));
	store.add(registerAction2(NewSkillFileAction));
	store.add(registerAction2(NewCursorRuleFileAction));
	store.add(registerAction2(NewCursorUserRuleFileAction));
	store.add(registerAction2(NewCursorSkillFileAction));
	store.add(registerAction2(NewCursorUserSkillFileAction));
	store.add(registerAction2(NewCursorAgentFileAction));
	store.add(registerAction2(NewCursorUserAgentFileAction));
	store.add(registerAction2(NewUntitledPromptFileAction));

	return store;
}
