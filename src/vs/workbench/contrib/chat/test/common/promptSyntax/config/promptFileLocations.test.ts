/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../../base/test/common/utils.js';
import { AGENTS_SOURCE_FOLDER, CLAUDE_AGENTS_SOURCE_FOLDER, CODEX_SKILLS_SOURCE_FOLDER, CODEX_USER_SKILLS_SOURCE_FOLDER, COPILOT_USER_AGENTS_SOURCE_FOLDER, CURSOR_AGENTS_SOURCE_FOLDER, CURSOR_COMMANDS_SOURCE_FOLDER, CURSOR_HOOKS_FILE, CURSOR_RULES_SOURCE_FOLDER, CURSOR_SKILLS_SOURCE_FOLDER, CURSOR_USER_AGENTS_SOURCE_FOLDER, CURSOR_USER_HOOKS_FILE, CURSOR_USER_RULES_SOURCE_FOLDER, CURSOR_USER_SKILLS_SOURCE_FOLDER, DEFAULT_AGENT_SOURCE_FOLDERS, DEFAULT_HOOK_FILE_PATHS, DEFAULT_INSTRUCTIONS_SOURCE_FOLDERS, DEFAULT_PROMPT_SOURCE_FOLDERS, DEFAULT_SKILL_SOURCE_FOLDERS, getAgentFileExtensionForFolder, getCleanPromptName, getInstructionsCreateAgentHint, getInstructionsCreateFileName, getInstructionsCreateKind, getInstructionsFileExtensionForFolder, getPromptFileType, isPromptOrInstructionsFile, isSkillFilename, MDC_FILE_EXTENSION, NEXUS_AGENTS_SOURCE_FOLDER, NEXUS_COMMANDS_SOURCE_FOLDER, NEXUS_HOOKS_FILE, NEXUS_RULES_SOURCE_FOLDER, NEXUS_SKILLS_SOURCE_FOLDER, NEXUS_USER_AGENTS_SOURCE_FOLDER, NEXUS_USER_RULES_SOURCE_FOLDER, NEXUS_USER_SKILLS_SOURCE_FOLDER, PROMPT_DEFAULT_SOURCE_FOLDER } from '../../../../common/promptSyntax/config/promptFileLocations.js';
import { PromptsType } from '../../../../common/promptSyntax/promptTypes.js';

suite('promptFileLocations', function () {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('default instruction folders include Cursor and NexusIDE user rules', () => {
		const paths = DEFAULT_INSTRUCTIONS_SOURCE_FOLDERS.map(folder => folder.path);
		assert.ok(paths.includes(CURSOR_USER_RULES_SOURCE_FOLDER));
		assert.ok(paths.includes(NEXUS_USER_RULES_SOURCE_FOLDER));
	});

	test('default instruction folders prefer Cursor/NexusIDE project rules first', () => {
		assert.deepStrictEqual(
			DEFAULT_INSTRUCTIONS_SOURCE_FOLDERS.slice(0, 2).map(folder => folder.path),
			[CURSOR_RULES_SOURCE_FOLDER, NEXUS_RULES_SOURCE_FOLDER],
		);
	});

	suite('getInstructionsFileExtensionForFolder', () => {
		test('uses .mdc for Cursor and NexusIDE rules folders', () => {
			assert.strictEqual(getInstructionsFileExtensionForFolder(URI.file('/workspace/.cursor/rules')), MDC_FILE_EXTENSION);
			assert.strictEqual(getInstructionsFileExtensionForFolder(URI.file('/workspace/.nexuside/rules')), MDC_FILE_EXTENSION);
			assert.strictEqual(getInstructionsFileExtensionForFolder(URI.file('/home/user/.cursor/rules')), MDC_FILE_EXTENSION);
		});

		test('uses .md for Claude rules folders', () => {
			assert.strictEqual(getInstructionsFileExtensionForFolder(URI.file('/workspace/.claude/rules')), '.md');
		});

		test('uses .instructions.md for Copilot instruction folders', () => {
			assert.strictEqual(getInstructionsFileExtensionForFolder(URI.file('/workspace/.github/instructions')), '.instructions.md');
		});
	});

	suite('getInstructionsCreateKind', () => {
		test('reports cursor for Cursor/NexusIDE rules folders', () => {
			assert.strictEqual(getInstructionsCreateKind(URI.file('/workspace/.cursor/rules')), 'cursor');
			assert.strictEqual(getInstructionsCreateFileName(URI.file('/workspace/.cursor/rules'), 'style'), 'style.mdc');
			assert.ok(getInstructionsCreateAgentHint(URI.file('/workspace/.cursor/rules'), 'style').includes('alwaysApply'));
		});

		test('reports claude for Claude rules folders', () => {
			assert.strictEqual(getInstructionsCreateKind(URI.file('/workspace/.claude/rules')), 'claude');
			assert.strictEqual(getInstructionsCreateFileName(URI.file('/workspace/.claude/rules'), 'style'), 'style.md');
		});

		test('reports default for Copilot instruction folders', () => {
			assert.strictEqual(getInstructionsCreateKind(URI.file('/workspace/.github/instructions')), 'default');
			assert.strictEqual(getInstructionsCreateFileName(URI.file('/workspace/.github/instructions'), 'style'), 'style.instructions.md');
		});
	});

	suite('getPromptFileType', () => {
		test('.prompt.md files', () => {
			const uri = URI.file('/workspace/test.prompt.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.prompt);
		});

		test('.instructions.md files', () => {
			const uri = URI.file('/workspace/test.instructions.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.instructions);
		});

		test('.agent.md files', () => {
			const uri = URI.file('/workspace/test.agent.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.agent);
		});

		test('.chatmode.md files (legacy)', () => {
			const uri = URI.file('/workspace/test.chatmode.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.agent);
		});

		test('.md files in .github/agents/ folder should be recognized as agent files', () => {
			const uri = URI.file('/workspace/.github/agents/demonstrate.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.agent);
		});

		test('README.md in .github/agents/ should NOT be recognized as agent file', () => {
			const uri = URI.file('/workspace/.github/agents/README.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in .github/agents/ subfolder should NOT be recognized as agent files', () => {
			const uri = URI.file('/workspace/.github/agents/subfolder/test.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in .claude/agents/ subfolder should NOT be recognized as agent files', () => {
			const uri = URI.file('/workspace/.claude/agents/subfolder/test.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in ~/.copilot/agents/ subfolder should NOT be recognized as agent files', () => {
			const uri = URI.file('/home/user/.copilot/agents/subfolder/test.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in .claude/agents/ folder should be recognized as agent files', () => {
			const uri = URI.file('/workspace/.claude/agents/demonstrate.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.agent);
		});

		test('README.md in .claude/agents/ should NOT be recognized as agent file', () => {
			const uri = URI.file('/workspace/.claude/agents/README.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in ~/.copilot/agents/ folder should be recognized as agent files', () => {
			const uri = URI.file('/home/user/.copilot/agents/my-agent.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.agent);
		});

		test('README.md in ~/.copilot/agents/ should NOT be recognized as agent file', () => {
			const uri = URI.file('/home/user/.copilot/agents/README.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files outside .github/agents/ should not be recognized as agent files', () => {
			const uri = URI.file('/workspace/test/foo.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in other .github/ subfolders should not be recognized as agent files', () => {
			const uri = URI.file('/workspace/.github/prompts/test.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('.md files in .cursor/commands/ are Cursor slash-command prompts', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/commands/review.md')), PromptsType.prompt);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.nexuside/commands/ship.md')), PromptsType.prompt);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/commands/README.md')), undefined);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/other/review.md')), undefined);
		});

		test('.md files in .cursor/agents/ are Cursor custom agents', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/agents/reviewer.md')), PromptsType.agent);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.nexuside/agents/shipper.md')), PromptsType.agent);
			assert.strictEqual(getPromptFileType(URI.file('/Users/legomushroom/.cursor/agents/reviewer.md')), PromptsType.agent);
			assert.strictEqual(getPromptFileType(URI.file('/Users/legomushroom/.nexuside/agents/shipper.md')), PromptsType.agent);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/agents/README.md')), undefined);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/agents/nested/reviewer.md')), undefined);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/other/reviewer.md')), undefined);
		});

		test('copilot-instructions.md should be recognized as instructions', () => {
			const uri = URI.file('/workspace/.github/copilot-instructions.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.instructions);
		});

		test('.mdc files in .cursor/rules should be recognized as instructions', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/rules/style.mdc')), PromptsType.instructions);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.cursor/rules/nested/api.mdc')), PromptsType.instructions);
		});

		test('.mdc files in ~/.cursor/rules should be recognized as user instructions', () => {
			assert.strictEqual(getPromptFileType(URI.file('/home/user/.cursor/rules/house-style.mdc')), PromptsType.instructions);
			assert.strictEqual(getPromptFileType(URI.file('/home/user/.cursor/rules/nested/api.mdc')), PromptsType.instructions);
		});

		test('.md files in .nexuside/rules should be recognized as instructions', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.nexuside/rules/policy.md')), PromptsType.instructions);
		});

		test('.md files in ~/.nexuside/rules should be recognized as user instructions', () => {
			assert.strictEqual(getPromptFileType(URI.file('/home/user/.nexuside/rules/policy.md')), PromptsType.instructions);
		});

		test('.mdc outside Cursor/Nexus rules folders should return undefined', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/docs/style.mdc')), undefined);
		});

		test('regular .md files should return undefined', () => {
			const uri = URI.file('/workspace/README.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});

		test('SKILL.md (uppercase) should be recognized as skill', () => {
			const uri = URI.file('/workspace/.github/skills/test/SKILL.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.skill);
		});

		test('skill.md (lowercase) should be recognized as skill', () => {
			const uri = URI.file('/workspace/.github/skills/test/skill.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.skill);
		});

		test('Skill.md (mixed case) should be recognized as skill', () => {
			const uri = URI.file('/workspace/.github/skills/test/Skill.md');
			assert.strictEqual(getPromptFileType(uri), PromptsType.skill);
		});

		// Note: getPromptFileType assumes the URI is from a valid prompt source folder.
		// Any .json file returns PromptsType.hook - the caller filters by folder.
		test('any .json file should be recognized as hook', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.github/hooks/hooks.json')), PromptsType.hook);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.github/hooks/custom-hooks.json')), PromptsType.hook);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.claude/settings.json')), PromptsType.hook);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.claude/settings.local.json')), PromptsType.hook);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/any/path/config.json')), PromptsType.hook);
		});

		test('.json files are case insensitive', () => {
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.github/hooks/HOOKS.JSON')), PromptsType.hook);
			assert.strictEqual(getPromptFileType(URI.file('/workspace/.claude/SETTINGS.JSON')), PromptsType.hook);
		});

		test('non-json file in .github/hooks folder should NOT be recognized as hook', () => {
			const uri = URI.file('/workspace/.github/hooks/readme.md');
			assert.strictEqual(getPromptFileType(uri), undefined);
		});
	});

	suite('getCleanPromptName', () => {
		test('removes .prompt.md extension', () => {
			const uri = URI.file('/workspace/test.prompt.md');
			assert.strictEqual(getCleanPromptName(uri), 'test');
		});

		test('removes .instructions.md extension', () => {
			const uri = URI.file('/workspace/test.instructions.md');
			assert.strictEqual(getCleanPromptName(uri), 'test');
		});

		test('removes .agent.md extension', () => {
			const uri = URI.file('/workspace/test.agent.md');
			assert.strictEqual(getCleanPromptName(uri), 'test');
		});

		test('removes .chatmode.md extension (legacy)', () => {
			const uri = URI.file('/workspace/test.chatmode.md');
			assert.strictEqual(getCleanPromptName(uri), 'test');
		});

		test('removes .md extension for files in .github/agents/', () => {
			const uri = URI.file('/workspace/.github/agents/demonstrate.md');
			assert.strictEqual(getCleanPromptName(uri), 'demonstrate');
		});

		test('removes .md extension for Cursor / NexusIDE command files', () => {
			assert.strictEqual(getCleanPromptName(URI.file('/workspace/.cursor/commands/review.md')), 'review');
			assert.strictEqual(getCleanPromptName(URI.file('/workspace/.nexuside/commands/ship.md')), 'ship');
		});

		test('removes .md extension for Cursor / NexusIDE agent files', () => {
			assert.strictEqual(getCleanPromptName(URI.file('/workspace/.cursor/agents/reviewer.md')), 'reviewer');
			assert.strictEqual(getCleanPromptName(URI.file('/workspace/.nexuside/agents/shipper.md')), 'shipper');
		});

		test('removes .md extension for files in .claude/agents/', () => {
			const uri = URI.file('/workspace/.claude/agents/claude-agent.md');
			assert.strictEqual(getCleanPromptName(uri), 'claude-agent');
		});

		test('removes .md extension for files in ~/.copilot/agents/', () => {
			const uri = URI.file('/home/user/.copilot/agents/my-agent.md');
			assert.strictEqual(getCleanPromptName(uri), 'my-agent');
		});

		test('README.md in .github/agents/ should keep .md extension', () => {
			const uri = URI.file('/workspace/.github/agents/README.md');
			assert.strictEqual(getCleanPromptName(uri), 'README.md');
		});

		test('removes .md extension for copilot-instructions.md', () => {
			const uri = URI.file('/workspace/.github/copilot-instructions.md');
			assert.strictEqual(getCleanPromptName(uri), 'copilot-instructions');
		});

		test('removes .mdc extension for Cursor rules', () => {
			assert.strictEqual(getCleanPromptName(URI.file('/workspace/.cursor/rules/style.mdc')), 'style');
		});

		test('keeps .md extension for regular files', () => {
			const uri = URI.file('/workspace/README.md');
			assert.strictEqual(getCleanPromptName(uri), 'README.md');
		});

		test('keeps full filename for files without known extensions', () => {
			const uri = URI.file('/workspace/test.txt');
			assert.strictEqual(getCleanPromptName(uri), 'test.txt');
		});

		test('returns folder name for SKILL.md (uppercase)', () => {
			const uri = URI.file('/workspace/.github/skills/test/SKILL.md');
			assert.strictEqual(getCleanPromptName(uri), 'test');
		});

		test('returns folder name for skill.md (lowercase)', () => {
			const uri = URI.file('/workspace/.github/skills/my-skill/skill.md');
			assert.strictEqual(getCleanPromptName(uri), 'my-skill');
		});

		test('returns folder name for Skill.md (mixed case)', () => {
			const uri = URI.file('/workspace/.github/skills/another-skill/Skill.md');
			assert.strictEqual(getCleanPromptName(uri), 'another-skill');
		});
	});

	suite('isPromptOrInstructionsFile', () => {
		test('SKILL.md files should return true', () => {
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/.github/skills/test/SKILL.md')), true);
		});

		test('skill.md (lowercase) should return true', () => {
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/.claude/skills/myskill/skill.md')), true);
		});

		test('Skill.md (mixed case) should return true', () => {
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/skills/Skill.md')), true);
		});

		test('regular .md files should return false', () => {
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/SKILL2.md')), false);
		});

		// Note: Any .json file returns true because getPromptFileType returns hook for all JSON.
		// The caller is responsible for only passing URIs from valid prompt source folders.
		test('any .json file should return true', () => {
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/.github/hooks/custom-hooks.json')), true);
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/.claude/settings.json')), true);
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/.claude/settings.local.json')), true);
			assert.strictEqual(isPromptOrInstructionsFile(URI.file('/workspace/settings.json')), true);
		});
	});

	suite('isSkillFilename', () => {
		test('SKILL.md (uppercase) should return true', () => {
			assert.strictEqual(isSkillFilename('SKILL.md'), true);
		});

		test('skill.md (lowercase) should return true', () => {
			assert.strictEqual(isSkillFilename('skill.md'), true);
		});

		test('Skill.md (mixed case) should return true', () => {
			assert.strictEqual(isSkillFilename('Skill.md'), true);
		});

		test('other filenames should return false', () => {
			assert.strictEqual(isSkillFilename('README.md'), false);
			assert.strictEqual(isSkillFilename('SKILL.txt'), false);
			assert.strictEqual(isSkillFilename('my-skill.md'), false);
		});
	});

	suite('DEFAULT_HOOK_FILE_PATHS', () => {
		test('includes Cursor and NexusIDE hooks.json paths by default', () => {
			const paths = DEFAULT_HOOK_FILE_PATHS.map(folder => folder.path);
			assert.ok(paths.includes(CURSOR_HOOKS_FILE));
			assert.ok(paths.includes(NEXUS_HOOKS_FILE));
			assert.ok(paths.includes(CURSOR_USER_HOOKS_FILE));
		});
	});

	suite('DEFAULT_PROMPT_SOURCE_FOLDERS', () => {
		test('includes Cursor and NexusIDE command paths by default', () => {
			assert.deepStrictEqual(DEFAULT_PROMPT_SOURCE_FOLDERS.map(folder => folder.path), [
				PROMPT_DEFAULT_SOURCE_FOLDER,
				CURSOR_COMMANDS_SOURCE_FOLDER,
				NEXUS_COMMANDS_SOURCE_FOLDER,
			]);
		});
	});

	suite('DEFAULT_AGENT_SOURCE_FOLDERS', () => {
		test('includes Cursor and NexusIDE agent paths by default', () => {
			assert.deepStrictEqual(DEFAULT_AGENT_SOURCE_FOLDERS.map(folder => folder.path), [
				AGENTS_SOURCE_FOLDER,
				CLAUDE_AGENTS_SOURCE_FOLDER,
				CURSOR_AGENTS_SOURCE_FOLDER,
				NEXUS_AGENTS_SOURCE_FOLDER,
				COPILOT_USER_AGENTS_SOURCE_FOLDER,
				CURSOR_USER_AGENTS_SOURCE_FOLDER,
				NEXUS_USER_AGENTS_SOURCE_FOLDER,
				'~/' + CLAUDE_AGENTS_SOURCE_FOLDER,
			]);
		});
	});

	suite('getAgentFileExtensionForFolder', () => {
		test('returns .md for Cursor, NexusIDE, and Claude agent folders', () => {
			assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.cursor/agents')), '.md');
			assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.nexuside/agents')), '.md');
			assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.claude/agents')), '.md');
			assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.github/agents')), undefined);
		});
	});

	suite('DEFAULT_SKILL_SOURCE_FOLDERS', () => {
		test('includes Cursor, NexusIDE, and Codex skill paths by default', () => {
			const paths = DEFAULT_SKILL_SOURCE_FOLDERS.map(folder => folder.path);
			assert.ok(paths.includes(CURSOR_SKILLS_SOURCE_FOLDER));
			assert.ok(paths.includes(NEXUS_SKILLS_SOURCE_FOLDER));
			assert.ok(paths.includes(CODEX_SKILLS_SOURCE_FOLDER));
			assert.ok(paths.includes(CURSOR_USER_SKILLS_SOURCE_FOLDER));
			assert.ok(paths.includes(NEXUS_USER_SKILLS_SOURCE_FOLDER));
			assert.ok(paths.includes(CODEX_USER_SKILLS_SOURCE_FOLDER));
		});
	});
});
