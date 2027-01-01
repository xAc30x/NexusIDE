/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../../base/common/uri.js';
import { basename, dirname } from '../../../../../../base/common/resources.js';
import { PromptFileSource, PromptsType } from '../promptTypes.js';
import { PromptsStorage } from '../service/promptsService.js';
import { compareIgnoreCase } from '../../../../../../base/common/strings.js';

/**
 * File extension for the reusable prompt files.
 */
export const PROMPT_FILE_EXTENSION = '.prompt.md';

/**
 * File extension for the reusable instruction files.
 */
export const INSTRUCTION_FILE_EXTENSION = '.instructions.md';

/**
 * File extension for the modes files.
 */
export const LEGACY_MODE_FILE_EXTENSION = '.chatmode.md';

/**
 * File extension for the agent files.
 */
export const AGENT_FILE_EXTENSION = '.agent.md';

/**
 * Skill file name (case insensitive).
 */
export const SKILL_FILENAME = 'SKILL.md';

/**
 * Check if a filename is a skill file (case insensitive).
 */
export function isSkillFilename(filename: string): boolean {
	return compareIgnoreCase(filename, SKILL_FILENAME) === 0;
}

/**
 * Regex for valid skill names: lowercase alphanumeric and hyphens only.
 */
export const VALID_SKILL_NAME_REGEX = /^[a-z0-9-]+$/;

/**
 * AGENT file name
 */
export const AGENT_MD_FILENAME = 'AGENTS.md';

/**
 * Claude file name.
 */
export const CLAUDE_MD_FILENAME = 'CLAUDE.md';

/**
 * Claude local file name.
 */
export const CLAUDE_LOCAL_MD_FILENAME = 'CLAUDE.local.md';

/**
 * Claude configuration folder name.
 */
export const CLAUDE_CONFIG_FOLDER = '.claude';

/**
 * Copilot configuration folder name.
 */
export const COPILOT_CONFIG_FOLDER = '.copilot';

/**
 * Copilot custom instructions file name.
 */
export const COPILOT_CUSTOM_INSTRUCTIONS_FILENAME = 'copilot-instructions.md';

/**
 * Voice customization file name.
 */
export const VOICE_INSTRUCTIONS_FILENAME = 'voice.md';

/**
 * Dictation customization file name.
 */
export const DICTATION_INSTRUCTIONS_FILENAME = 'dictation.md';

/**
 * GitHub configuration folder name.
 */
export const GITHUB_CONFIG_FOLDER = '.github';

/**
 * Default reusable prompt files source folder.
 */
export const PROMPT_DEFAULT_SOURCE_FOLDER = '.github/prompts';

/**
 * Cursor project slash-command prompts (`/name` from `.cursor/commands/*.md`).
 */
export const CURSOR_COMMANDS_SOURCE_FOLDER = '.cursor/commands';

/**
 * NexusIDE project slash-command prompts (Cursor-compatible layout).
 */
export const NEXUS_COMMANDS_SOURCE_FOLDER = '.nexuside/commands';

/**
 * Default reusable instructions files source folder.
 */
export const INSTRUCTIONS_DEFAULT_SOURCE_FOLDER = '.github/instructions';

/**
 * Default modes source folder.
 */
export const LEGACY_MODE_DEFAULT_SOURCE_FOLDER = '.github/chatmodes';

/**
 * Agents folder.
 */
export const AGENTS_SOURCE_FOLDER = '.github/agents';

/**
 * Claude agents folder.
 */
export const CLAUDE_AGENTS_SOURCE_FOLDER = '.claude/agents';

/**
 * Copilot user agents folder.
 */
export const COPILOT_USER_AGENTS_SOURCE_FOLDER = '~/.copilot/agents';

/**
 * Cursor project custom agents (`.cursor/agents/*.md`).
 */
export const CURSOR_AGENTS_SOURCE_FOLDER = '.cursor/agents';

/**
 * Cursor user custom agents under the home directory.
 */
export const CURSOR_USER_AGENTS_SOURCE_FOLDER = '~/.cursor/agents';

/**
 * NexusIDE project custom agents (Cursor-compatible layout).
 */
export const NEXUS_AGENTS_SOURCE_FOLDER = '.nexuside/agents';

/**
 * NexusIDE user custom agents under the home directory.
 */
export const NEXUS_USER_AGENTS_SOURCE_FOLDER = '~/.nexuside/agents';

/**
 * Claude rules folder.
 */
export const CLAUDE_RULES_SOURCE_FOLDER = '.claude/rules';

/**
 * Cursor project rules folder (`.mdc` / `.md` with alwaysApply / globs frontmatter).
 */
export const CURSOR_RULES_SOURCE_FOLDER = '.cursor/rules';

/**
 * Cursor user rules folder under the home directory.
 */
export const CURSOR_USER_RULES_SOURCE_FOLDER = '~/.cursor/rules';

/**
 * NexusIDE project rules folder (Cursor-compatible `.mdc` / `.md` layout).
 */
export const NEXUS_RULES_SOURCE_FOLDER = '.nexuside/rules';

/**
 * NexusIDE user rules folder under the home directory.
 */
export const NEXUS_USER_RULES_SOURCE_FOLDER = '~/.nexuside/rules';

/**
 * Legacy single-file Cursor rules at the workspace root.
 */
export const CURSOR_RULES_FILENAME = '.cursorrules';

/**
 * Cursor / Open Plugins rule file extension.
 */
export const MDC_FILE_EXTENSION = '.mdc';

/**
 * Hooks folder.
 */
export const HOOKS_SOURCE_FOLDER = '.github/hooks';

/**
 * Subset of {@link PromptFileSource} values that can appear on folder-based
 * prompt source configurations (excludes extension/plugin-only sources).
 */
export type PromptFolderSource = Exclude<PromptFileSource, PromptFileSource.ExtensionContribution | PromptFileSource.ExtensionAPI | PromptFileSource.Plugin>;

/**
 * Prompt source folder path with source and storage type.
 */
export interface IPromptSourceFolder {
	readonly path: string;
	readonly source: PromptFolderSource;
	readonly storage: PromptsStorage.local | PromptsStorage.user;
}

/**
 * Resolved prompt folder with source and storage type.
 */
export interface IResolvedPromptSourceFolder {
	readonly uri: URI;
	readonly searchRoot: URI; // matches the URI when no glob pattern is used
	readonly filePattern: string | undefined; // the part of the path with the glob pattern, or undefined if no glob pattern is used
	readonly source: PromptFolderSource;
	readonly storage: PromptsStorage.local | PromptsStorage.user;
	/**
	 * The original path string before resolution (e.g., '~/.copilot/agents' or '.github/agents').
	 * Used for display purposes.
	 */
	readonly displayPath?: string;
	/**
	 * Whether this is a default location (vs user-configured).
	 */
	readonly isDefault?: boolean;
}

/**
 * Cursor project agent skills (`.cursor/skills/<name>/SKILL.md`).
 */
export const CURSOR_SKILLS_SOURCE_FOLDER = '.cursor/skills';

/**
 * NexusIDE project agent skills (Cursor-compatible layout).
 */
export const NEXUS_SKILLS_SOURCE_FOLDER = '.nexuside/skills';

/**
 * Cursor user-home agent skills.
 */
export const CURSOR_USER_SKILLS_SOURCE_FOLDER = '~/.cursor/skills';

/**
 * NexusIDE user-home agent skills.
 */
export const NEXUS_USER_SKILLS_SOURCE_FOLDER = '~/.nexuside/skills';

/**
 * Codex project skills (Cursor loads these for compatibility).
 */
export const CODEX_SKILLS_SOURCE_FOLDER = '.codex/skills';

/**
 * Codex user-home skills (Cursor loads these for compatibility).
 */
export const CODEX_USER_SKILLS_SOURCE_FOLDER = '~/.codex/skills';

/**
 * All default skill source folders (both workspace and user home).
 */
export const DEFAULT_SKILL_SOURCE_FOLDERS: readonly IPromptSourceFolder[] = [
	{ path: '.agents/skills', source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: '.github/skills', source: PromptFileSource.GitHubWorkspace, storage: PromptsStorage.local },
	{ path: '.claude/skills', source: PromptFileSource.ClaudeWorkspace, storage: PromptsStorage.local },
	{ path: CURSOR_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: NEXUS_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: CODEX_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: '~/.agents/skills', source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: '~/.copilot/skills', source: PromptFileSource.CopilotPersonal, storage: PromptsStorage.user },
	{ path: '~/.claude/skills', source: PromptFileSource.ClaudePersonal, storage: PromptsStorage.user },
	{ path: CURSOR_USER_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: NEXUS_USER_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: CODEX_USER_SKILLS_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
];

/**
 * Default instructions source folders.
 * Cursor / NexusIDE rules folders come first so New Instructions defaults to
 * Cursor-shaped `.mdc` create (NexusIDE Cursor-parity).
 */
export const DEFAULT_INSTRUCTIONS_SOURCE_FOLDERS: readonly IPromptSourceFolder[] = [
	{ path: CURSOR_RULES_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: NEXUS_RULES_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: INSTRUCTIONS_DEFAULT_SOURCE_FOLDER, source: PromptFileSource.GitHubWorkspace, storage: PromptsStorage.local },
	{ path: CLAUDE_RULES_SOURCE_FOLDER, source: PromptFileSource.ClaudeWorkspace, storage: PromptsStorage.local },
	{ path: CURSOR_USER_RULES_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: NEXUS_USER_RULES_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: '~/.copilot/instructions', source: PromptFileSource.CopilotPersonal, storage: PromptsStorage.user },
	{ path: '~/' + CLAUDE_RULES_SOURCE_FOLDER, source: PromptFileSource.ClaudePersonal, storage: PromptsStorage.user },
];

/**
 * Default prompt source folders.
 */
export const DEFAULT_PROMPT_SOURCE_FOLDERS: readonly IPromptSourceFolder[] = [
	{ path: PROMPT_DEFAULT_SOURCE_FOLDER, source: PromptFileSource.GitHubWorkspace, storage: PromptsStorage.local },
	{ path: CURSOR_COMMANDS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: NEXUS_COMMANDS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
];

/**
 * Default agent source folders.
 */
export const DEFAULT_AGENT_SOURCE_FOLDERS: readonly IPromptSourceFolder[] = [
	{ path: AGENTS_SOURCE_FOLDER, source: PromptFileSource.GitHubWorkspace, storage: PromptsStorage.local },
	{ path: CLAUDE_AGENTS_SOURCE_FOLDER, source: PromptFileSource.ClaudeWorkspace, storage: PromptsStorage.local },
	{ path: CURSOR_AGENTS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: NEXUS_AGENTS_SOURCE_FOLDER, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: COPILOT_USER_AGENTS_SOURCE_FOLDER, source: PromptFileSource.CopilotPersonal, storage: PromptsStorage.user },
	{ path: CURSOR_USER_AGENTS_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: NEXUS_USER_AGENTS_SOURCE_FOLDER, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: '~/' + CLAUDE_AGENTS_SOURCE_FOLDER, source: PromptFileSource.ClaudePersonal, storage: PromptsStorage.user },
];

/**
 * Cursor project hooks (`/.cursor/hooks.json`).
 */
export const CURSOR_HOOKS_FILE = '.cursor/hooks.json';

/**
 * NexusIDE project hooks (Cursor-compatible layout).
 */
export const NEXUS_HOOKS_FILE = '.nexuside/hooks.json';

/**
 * Cursor user-home hooks.
 */
export const CURSOR_USER_HOOKS_FILE = '~/.cursor/hooks.json';

/**
 * Default hook file paths.
 * Entries can be either a directory or a specific file path (.json)
 */
export const DEFAULT_HOOK_FILE_PATHS: readonly IPromptSourceFolder[] = [
	{ path: '.github/hooks', source: PromptFileSource.GitHubWorkspace, storage: PromptsStorage.local },
	{ path: CURSOR_HOOKS_FILE, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: NEXUS_HOOKS_FILE, source: PromptFileSource.AgentsWorkspace, storage: PromptsStorage.local },
	{ path: '.claude/settings.local.json', source: PromptFileSource.ClaudeWorkspaceLocal, storage: PromptsStorage.local },
	{ path: '.claude/settings.json', source: PromptFileSource.ClaudeWorkspace, storage: PromptsStorage.local },
	{ path: '~/.copilot/hooks', source: PromptFileSource.CopilotPersonal, storage: PromptsStorage.user },
	{ path: CURSOR_USER_HOOKS_FILE, source: PromptFileSource.AgentsPersonal, storage: PromptsStorage.user },
	{ path: '~/.claude/settings.json', source: PromptFileSource.ClaudePersonal, storage: PromptsStorage.user },
];

/**
 * Helper function to check if a file is directly in a known agents folder (not in subfolders).
 */
function isInAgentsFolder(fileUri: URI): boolean {
	const dir = dirname(fileUri).path;
	return dir.endsWith('/' + AGENTS_SOURCE_FOLDER)
		|| dir.endsWith('/' + CLAUDE_AGENTS_SOURCE_FOLDER)
		|| dir.endsWith('/' + CURSOR_AGENTS_SOURCE_FOLDER)
		|| dir.endsWith('/' + NEXUS_AGENTS_SOURCE_FOLDER)
		|| isInCopilotAgentsFolder(fileUri);
}

/**
 * Helper function to check if a file is directly in the .claude/agents/ folder.
 */
export function isInClaudeAgentsFolder(fileUri: URI): boolean {
	const dir = dirname(fileUri).path;
	return dir.endsWith('/' + CLAUDE_AGENTS_SOURCE_FOLDER);
}

/**
 * True when the file lives directly under `.cursor/agents/` or `.nexuside/agents/`.
 */
export function isInCursorAgentsFolder(fileUri: URI): boolean {
	const dir = dirname(fileUri).path;
	return dir.endsWith('/' + CURSOR_AGENTS_SOURCE_FOLDER)
		|| dir.endsWith('/' + NEXUS_AGENTS_SOURCE_FOLDER);
}

/**
 * Helper function to check if a file is directly in the ~/.copilot/agents/ folder.
 */
export function isInCopilotAgentsFolder(fileUri: URI): boolean {
	const dir = dirname(fileUri).path;
	return dir.endsWith(COPILOT_USER_AGENTS_SOURCE_FOLDER.substring(1));
}

/**
 * Helper function to check if a file is inside the .claude/rules/ folder (including subfolders).
 * Claude rules files (.md) in this folder are treated as instruction files.
 */
export function isInClaudeRulesFolder(fileUri: URI): boolean {
	const path = fileUri.path;
	return path.includes('/' + CLAUDE_RULES_SOURCE_FOLDER + '/');
}

/**
 * True when the file lives under `.cursor/rules/` or `.nexuside/rules/` (including nested folders).
 * Those files use Cursor-shaped frontmatter (`alwaysApply`, `globs`) and are treated as instructions.
 */
export function isInCursorRulesFolder(fileUri: URI): boolean {
	const path = fileUri.path;
	return path.includes('/' + CURSOR_RULES_SOURCE_FOLDER + '/')
		|| path.includes('/' + NEXUS_RULES_SOURCE_FOLDER + '/');
}

/**
 * True when the file lives under `.cursor/commands/` or `.nexuside/commands/`
 * (Cursor-shaped slash-command prompts).
 */
export function isInCursorCommandsFolder(fileUri: URI): boolean {
	const path = fileUri.path;
	return path.includes('/' + CURSOR_COMMANDS_SOURCE_FOLDER + '/')
		|| path.includes('/' + NEXUS_COMMANDS_SOURCE_FOLDER + '/');
}

/**
 * Gets the prompt file type from the provided path.
 *
 * Note: This function assumes the URI is already known to be a prompt file
 * (e.g., from a configured prompt source folder). It does not validate that
 * arbitrary URIs are prompt files - for example, any .json file will return
 * PromptsType.hook regardless of its location.
 */
export function getPromptFileType(fileUri: URI): PromptsType | undefined {
	const filename = basename(fileUri);

	if (filename.endsWith(PROMPT_FILE_EXTENSION)) {
		return PromptsType.prompt;
	}

	if (filename.endsWith(INSTRUCTION_FILE_EXTENSION) || (filename === COPILOT_CUSTOM_INSTRUCTIONS_FILENAME)) {
		return PromptsType.instructions;
	}

	if (filename.endsWith(LEGACY_MODE_FILE_EXTENSION) || filename.endsWith(AGENT_FILE_EXTENSION)) {
		return PromptsType.agent;
	}

	if (isSkillFilename(filename)) {
		return PromptsType.skill;
	}

	// Check if it's a .md file in the .github/agents/ folder
	// Exclude README.md to allow documentation files
	if (filename.endsWith('.md') && filename !== 'README.md' && isInAgentsFolder(fileUri)) {
		return PromptsType.agent;
	}

	// Check if it's a .md file inside the .claude/rules/ folder (including subfolders)
	// These are treated as instruction files
	if (filename.endsWith('.md') && filename !== 'README.md' && isInClaudeRulesFolder(fileUri)) {
		return PromptsType.instructions;
	}

	// Cursor / NexusIDE project rules: `.mdc` or `.md` under `.cursor/rules` / `.nexuside/rules`
	if (filename !== 'README.md' && isInCursorRulesFolder(fileUri)
		&& (filename.endsWith(MDC_FILE_EXTENSION) || filename.endsWith('.md'))) {
		return PromptsType.instructions;
	}

	// Cursor / NexusIDE slash commands: plain `.md` under `.cursor/commands` / `.nexuside/commands`
	if (filename.endsWith('.md') && filename !== 'README.md' && isInCursorCommandsFolder(fileUri)) {
		return PromptsType.prompt;
	}

	// Any .json file is treated as a hook file.
	// The caller is responsible for only passing URIs from valid prompt source folders.
	if (filename.toLowerCase().endsWith('.json')) {
		return PromptsType.hook;
	}

	return undefined;
}

/**
 * Check if provided URI points to a file that with prompt file extension.
 */
export function isPromptOrInstructionsFile(fileUri: URI): boolean {
	return getPromptFileType(fileUri) !== undefined;
}

export function getPromptFileExtension(type: PromptsType): string {
	switch (type) {
		case PromptsType.instructions:
			return INSTRUCTION_FILE_EXTENSION;
		case PromptsType.prompt:
			return PROMPT_FILE_EXTENSION;
		case PromptsType.agent:
			return AGENT_FILE_EXTENSION;
		case PromptsType.skill:
			return SKILL_FILENAME;
		case PromptsType.hook:
			return '.json';
		default:
			throw new Error('Unknown prompt type');
	}
}

/**
 * File extension for a new instructions/rules file in {@link folderUri}.
 * Cursor / NexusIDE rules folders use `.mdc`; Claude rules use `.md`;
 * otherwise the Copilot `.instructions.md` default.
 */
export function getInstructionsFileExtensionForFolder(folderUri: URI): string {
	const probe = URI.joinPath(folderUri, 'rule.mdc');
	if (isInCursorRulesFolder(probe)) {
		return MDC_FILE_EXTENSION;
	}
	if (isInClaudeRulesFolder(probe)) {
		return '.md';
	}
	return INSTRUCTION_FILE_EXTENSION;
}

export type InstructionsCreateKind = 'cursor' | 'claude' | 'default';

/** Which instructions/rules template shape to use for files created under {@link folderUri}. */
export function getInstructionsCreateKind(folderUri: URI): InstructionsCreateKind {
	const probe = URI.joinPath(folderUri, 'rule.mdc');
	if (isInCursorRulesFolder(probe)) {
		return 'cursor';
	}
	if (isInClaudeRulesFolder(probe)) {
		return 'claude';
	}
	return 'default';
}

/**
 * Filename (with extension) an agent should create for new instructions in {@link folderUri}.
 */
export function getInstructionsCreateFileName(folderUri: URI, name: string): string {
	return `${name}${getInstructionsFileExtensionForFolder(folderUri)}`;
}

/**
 * Short guidance for an agent creating instructions/rules under {@link folderUri}.
 */
export function getInstructionsCreateAgentHint(folderUri: URI, name: string): string {
	const fileName = getInstructionsCreateFileName(folderUri, name);
	switch (getInstructionsCreateKind(folderUri)) {
		case 'cursor':
			return `Create a file named "${fileName}" with YAML frontmatter (description, alwaysApply, optional globs) and actionable rule content.`;
		case 'claude':
			return `Create a file named "${fileName}" with YAML frontmatter (description, optional paths) and actionable content.`;
		default:
			return `Create a file named "${fileName}" with YAML frontmatter (description, optional applyTo) and actionable content.`;
	}
}

/**
 * Folder-aware extension for a new custom agent file.
 * Cursor / NexusIDE agent folders use plain `.md`.
 */
export function getAgentFileExtensionForFolder(folderUri: URI): string | undefined {
	const probe = URI.joinPath(folderUri, 'agent.md');
	if (isInCursorAgentsFolder(probe)) {
		return '.md';
	}
	if (isInClaudeAgentsFolder(probe)) {
		return '.md';
	}
	return undefined;
}

export function getPromptFileDefaultLocations(type: PromptsType): readonly IPromptSourceFolder[] {
	switch (type) {
		case PromptsType.instructions:
			return DEFAULT_INSTRUCTIONS_SOURCE_FOLDERS;
		case PromptsType.prompt:
			return DEFAULT_PROMPT_SOURCE_FOLDERS;
		case PromptsType.agent:
			return DEFAULT_AGENT_SOURCE_FOLDERS;
		case PromptsType.skill:
			return DEFAULT_SKILL_SOURCE_FOLDERS;
		case PromptsType.hook:
			return DEFAULT_HOOK_FILE_PATHS;
		default:
			throw new Error('Unknown prompt type');
	}
}

export function getSkillFolderName(fileUri: URI): string {
	return basename(dirname(fileUri));
}

/**
 * Gets clean prompt name without file extension.
 */
export function getCleanPromptName(fileUri: URI): string {
	const fileName = basename(fileUri);

	const extensions = [
		PROMPT_FILE_EXTENSION,
		INSTRUCTION_FILE_EXTENSION,
		LEGACY_MODE_FILE_EXTENSION,
		AGENT_FILE_EXTENSION,
		MDC_FILE_EXTENSION,
	];

	for (const ext of extensions) {
		if (fileName.endsWith(ext)) {
			return basename(fileUri, ext);
		}
	}

	if (fileName === COPILOT_CUSTOM_INSTRUCTIONS_FILENAME) {
		return basename(fileUri, '.md');
	}

	// For SKILL.md files (case insensitive), return the parent folder name
	if (isSkillFilename(fileName)) {
		return getSkillFolderName(fileUri);
	}

	// For .md files in .github/agents/ folder, treat them as agent files
	// Exclude README.md to allow documentation files
	if (fileName.endsWith('.md') && fileName !== 'README.md' && isInAgentsFolder(fileUri)) {
		return basename(fileUri, '.md');
	}

	// For .md files in .claude/rules/ folder, treat them as instruction files
	if (fileName.endsWith('.md') && fileName !== 'README.md' && isInClaudeRulesFolder(fileUri)) {
		return basename(fileUri, '.md');
	}

	// For .md files in Cursor / NexusIDE rules folders, treat them as instruction files
	if (fileName.endsWith('.md') && fileName !== 'README.md' && isInCursorRulesFolder(fileUri)) {
		return basename(fileUri, '.md');
	}

	// For .md files in Cursor / NexusIDE command folders, treat them as slash prompts
	if (fileName.endsWith('.md') && fileName !== 'README.md' && isInCursorCommandsFolder(fileUri)) {
		return basename(fileUri, '.md');
	}

	// because we now rely on the `prompt` language ID that can be explicitly
	// set for any document in the editor, any file can be a "prompt" file, so
	// to account for that, we return the full file name including the file
	// extension for all other cases
	return basename(fileUri);
}
