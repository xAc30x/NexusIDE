/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { SnippetController2 } from '../../../../../../editor/contrib/snippet/browser/snippetController2.js';
import { createTestCodeEditor } from '../../../../../../editor/test/browser/testCodeEditor.js';
import { createTextModel } from '../../../../../../editor/test/common/testTextModel.js';
import { CommandsRegistry } from '../../../../../../platform/commands/common/commands.js';
import { IFileService } from '../../../../../../platform/files/common/files.js';
import { createInMemoryFileService } from '../../../../../../platform/files/test/common/inMemoryFileService.js';
import { TestInstantiationService } from '../../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IOpenerService } from '../../../../../../platform/opener/common/opener.js';
import { IQuickInputService } from '../../../../../../platform/quickinput/common/quickInput.js';
import { IEditorService } from '../../../../../services/editor/common/editorService.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { ILogService, NullLogService } from '../../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../../platform/notification/common/notification.js';
import { TestNotificationService } from '../../../../../../platform/notification/test/common/testNotificationService.js';
import { IUserDataSyncEnablementService } from '../../../../../../platform/userDataSync/common/userDataSync.js';
import { IWorkspaceContextService, toWorkspaceFolder } from '../../../../../../platform/workspace/common/workspace.js';
import { Workspace } from '../../../../../../platform/workspace/test/common/testWorkspace.js';
import { TestContextService } from '../../../../../test/common/workbenchTestServices.js';
import { IPathService } from '../../../../../services/path/common/pathService.js';
import { getAgentFileExtensionForFolder } from '../../../common/promptSyntax/config/promptFileLocations.js';
import { getCursorAgentCreateCommandId, getCursorSkillCreateCommandId, INewPromptOptions, NEW_AGENT_COMMAND_ID, NEW_CURSOR_AGENT_COMMAND_ID, NEW_CURSOR_RULE_COMMAND_ID, NEW_CURSOR_USER_RULE_COMMAND_ID, NEW_CURSOR_SKILL_COMMAND_ID, NEW_CURSOR_USER_AGENT_COMMAND_ID, NEW_CURSOR_USER_SKILL_COMMAND_ID, NEW_INSTRUCTIONS_COMMAND_ID, NEW_SKILL_COMMAND_ID, registerNewPromptFileActions } from '../../../browser/promptSyntax/newPromptFileActions.js';
import { getTarget } from '../../../common/promptSyntax/languageProviders/promptFileAttributes.js';
import { PromptsType, Target } from '../../../common/promptSyntax/promptTypes.js';
import { TestPathService } from '../../../../../test/browser/workbenchTestServices.js';

suite('New Cursor User Rule command', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const userHome = URI.file('/home/user');
	const ruleFileUri = URI.joinPath(userHome, '.cursor/rules/style.mdc');
	const expectedContent = [
		'---',
		'description: Describe what this rule covers',
		'alwaysApply: true',
		'---',
		'',
		'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
		'',
		'Provide project context and coding guidelines for the agent.',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, ruleFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, {
			input: async () => ' style ',
			// First pick: apply mode; second: folder. Always return items[0].
			pick: async (items: any) => (Array.isArray(items) ? items[0] : undefined),
		});
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ILogService, new NullLogService());
		instantiationService.stub(INotificationService, new TestNotificationService());
		instantiationService.stub(IPathService, new TestPathService(userHome));
		instantiationService.stub(ICommandService, {
			executeCommand: async (id, args) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		});
		instantiationService.stub(IUserDataSyncEnablementService, {
			isResourceEnablementConfigured: () => true,
			isEnabled: () => false,
		});
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to ~/.cursor/rules and writes Cursor .mdc frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), ruleFileUri.toString());
				openedContent = (await fileService.readFile(ruleFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_RULE_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
	});
});

suite('New Cursor Rule command', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const workspaceRoot = URI.file('/workspace');
	const ruleFileUri = URI.joinPath(workspaceRoot, '.cursor/rules/style.mdc');
	const expectedContent = [
		'---',
		'description: Describe what this rule covers',
		'alwaysApply: true',
		'---',
		'',
		'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
		'',
		'Provide project context and coding guidelines for the agent.',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, ruleFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, {
			input: async () => ' style ',
			// pick: any — QuickInput overloads are not assignable to a narrow stub.
			pick: async (items: any) => {
				const list = Array.isArray(items) ? items : [];
				return list.find((item: { mode?: string }) => item.mode === 'always') ?? list[0];
			},
		});
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ILogService, new NullLogService());
		instantiationService.stub(INotificationService, new TestNotificationService());
		instantiationService.stub(ICommandService, {
			executeCommand: async (id, args) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		});
		instantiationService.stub(IUserDataSyncEnablementService, {
			isResourceEnablementConfigured: () => true,
			isEnabled: () => false,
		});
		instantiationService.stub(IWorkspaceContextService, new TestContextService(new Workspace('test', [toWorkspaceFolder(workspaceRoot)])));
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to .cursor/rules and writes Cursor .mdc frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), ruleFileUri.toString());
				openedContent = (await fileService.readFile(ruleFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_RULE_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
	});
});

suite('New Cursor rule file', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const targetFolder = URI.file('/workspace/.cursor/rules');
	const ruleFileUri = URI.joinPath(targetFolder, 'style.mdc');
	const expectedContent = [
		'---',
		'description: Describe what this rule covers',
		'alwaysApply: true',
		'---',
		'',
		'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
		'',
		'Provide project context and coding guidelines for the agent.',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, ruleFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, { input: async () => ' style ' });
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ILogService, new NullLogService());
		instantiationService.stub(INotificationService, new TestNotificationService());
		instantiationService.stub(ICommandService, { executeCommand: async () => undefined });
		instantiationService.stub(IUserDataSyncEnablementService, {
			isResourceEnablementConfigured: () => true,
			isEnabled: () => false,
		});
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('getTarget reports Cursor for .cursor/rules paths', () => {
		assert.strictEqual(getTarget(PromptsType.instructions, ruleFileUri), Target.Cursor);
		assert.strictEqual(getTarget(PromptsType.instructions, URI.file('/workspace/.nexuside/rules/nest.mdc')), Target.Cursor);
	});

	test('creates .mdc with Cursor Always Apply frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), ruleFileUri.toString());
				openedContent = (await fileService.readFile(ruleFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_INSTRUCTIONS_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, { targetFolder, cursorRuleApplyMode: 'always' } satisfies INewPromptOptions);

		assert.strictEqual(openedContent, expectedContent);
	});

	test('creates .mdc with Auto Attached globs frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				openedContent = (await fileService.readFile(resource as URI)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_INSTRUCTIONS_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, {
			targetFolder,
			cursorRuleApplyMode: 'auto',
			cursorRuleGlobs: '**/*.ts, src/**',
		} satisfies INewPromptOptions);

		assert.strictEqual(openedContent, [
			'---',
			'description: Describe what this rule covers',
			'globs: **/*.ts, src/**',
			'---',
			'',
			'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
			'',
			'Provide project context and coding guidelines for the agent.',
		].join('\n'));
	});

	test('creates .mdc with Agent Requested description frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				openedContent = (await fileService.readFile(resource as URI)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_INSTRUCTIONS_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, {
			targetFolder,
			cursorRuleApplyMode: 'agent',
			cursorRuleDescription: 'Apply when reviewing pull requests',
		} satisfies INewPromptOptions);

		assert.strictEqual(openedContent, [
			'---',
			'description: Apply when reviewing pull requests',
			'---',
			'',
			'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
			'',
			'Provide project context and coding guidelines for the agent.',
		].join('\n'));
	});

	test('creates .mdc with Manual empty frontmatter', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				openedContent = (await fileService.readFile(resource as URI)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_INSTRUCTIONS_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, { targetFolder, cursorRuleApplyMode: 'manual' } satisfies INewPromptOptions);

		assert.strictEqual(openedContent, [
			'---',
			'---',
			'',
			'<!-- Tip: Use /create-rule in chat to generate content with agent assistance -->',
			'',
			'Provide project context and coding guidelines for the agent.',
		].join('\n'));
	});
});

suite('Cursor agent create command preference', () => {
	test('Customizations Agents create prefers Cursor project and user commands', () => {
		assert.strictEqual(getCursorAgentCreateCommandId(false), NEW_CURSOR_AGENT_COMMAND_ID);
		assert.strictEqual(getCursorAgentCreateCommandId(true), NEW_CURSOR_USER_AGENT_COMMAND_ID);
	});
});

suite('Cursor skill create command preference', () => {
	test('Customizations Skills create prefers Cursor project and user commands', () => {
		assert.strictEqual(getCursorSkillCreateCommandId(false), NEW_CURSOR_SKILL_COMMAND_ID);
		assert.strictEqual(getCursorSkillCreateCommandId(true), NEW_CURSOR_USER_SKILL_COMMAND_ID);
	});
});


suite('New Cursor User Skill', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const userHome = URI.file('/home/user');
	const skillFileUri = URI.joinPath(userHome, '.cursor/skills', 'review-diff', 'SKILL.md');
	const expectedContent = [
		'---',
		'name: review-diff',
		'description: Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.',
		'---',
		'',
		'<!-- Tip: Use /create-skill in chat to generate content with agent assistance -->',
		'',
		'Define the functionality provided by this skill, including detailed instructions and examples',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, skillFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, {
			input: async () => ' review-diff ',
			pick: async (items: any) => items[0],
		});
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(IPathService, new TestPathService(userHome));
		instantiationService.stub(ICommandService, {
			executeCommand: async (id: string, args?: unknown) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		} as any);
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to ~/.cursor/skills and writes SKILL.md', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), skillFileUri.toString());
				openedContent = (await fileService.readFile(skillFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_SKILL_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
	});
});

suite('New Cursor User Agent', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const userHome = URI.file('/home/user');
	const agentFileUri = URI.joinPath(userHome, '.cursor/agents/reviewer.md');
	const expectedContent = [
		'---',
		'name: reviewer',
		'description: Describe what this custom agent does and when to use it.',
		'---',
		'',
		'<!-- Tip: Use /create-agent in chat to generate content with agent assistance -->',
		'',
		`Define the agent's behavior and instructions.`,
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, agentFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, {
			input: async () => ' reviewer ',
			pick: async (items: any) => items[0],
		});
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ILogService, new NullLogService());
		instantiationService.stub(INotificationService, new TestNotificationService());
		instantiationService.stub(IPathService, new TestPathService(userHome));
		instantiationService.stub(ICommandService, {
			executeCommand: async (id: string, args?: unknown) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		} as any);
		instantiationService.stub(IUserDataSyncEnablementService, {
			isResourceEnablementConfigured: () => true,
			isEnabled: () => false,
		} as any);
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to ~/.cursor/agents and writes plain .md Cursor agent body', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), agentFileUri.toString());
				openedContent = (await fileService.readFile(agentFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_AGENT_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
	});
});

suite('New Cursor Skill', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const workspaceRoot = URI.file('/workspace');
	const skillFileUri = URI.joinPath(workspaceRoot, '.cursor/skills', 'review-diff', 'SKILL.md');
	const expectedContent = [
		'---',
		'name: review-diff',
		'description: Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.',
		'---',
		'',
		'<!-- Tip: Use /create-skill in chat to generate content with agent assistance -->',
		'',
		'Define the functionality provided by this skill, including detailed instructions and examples',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, skillFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, { input: async () => ' review-diff ' });
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ICommandService, {
			executeCommand: async (id: string, args?: unknown) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		} as any);
		instantiationService.stub(IWorkspaceContextService, {
			getWorkspace: () => ({ id: 'test', folders: [{ uri: workspaceRoot, name: 'workspace', index: 0 }] }),
		} as any);
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to .cursor/skills and writes SKILL.md', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), skillFileUri.toString());
				openedContent = (await fileService.readFile(skillFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_SKILL_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
		assert.ok(CommandsRegistry.getCommand(NEW_SKILL_COMMAND_ID));
	});
});

suite('New Cursor Agent', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const workspaceRoot = URI.file('/workspace');
	const agentFileUri = URI.joinPath(workspaceRoot, '.cursor/agents/reviewer.md');
	const expectedContent = [
		'---',
		'name: reviewer',
		'description: Describe what this custom agent does and when to use it.',
		'---',
		'',
		'<!-- Tip: Use /create-agent in chat to generate content with agent assistance -->',
		'',
		`Define the agent's behavior and instructions.`,
	].join('\n');

	test('getAgentFileExtensionForFolder uses .md for Cursor agents', () => {
		assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.cursor/agents')), '.md');
		assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.nexuside/agents')), '.md');
		assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.claude/agents')), '.md');
		assert.strictEqual(getAgentFileExtensionForFolder(URI.file('/workspace/.github/agents')), undefined);
	});

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, agentFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, { input: async () => ' reviewer ' });
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		instantiationService.stub(ILogService, new NullLogService());
		instantiationService.stub(INotificationService, new TestNotificationService());
		instantiationService.stub(ICommandService, {
			executeCommand: async (id: string, args?: unknown) => {
				const command = CommandsRegistry.getCommand(id)!;
				await instantiationService.invokeFunction(command.handler, args);
			},
		} as any);
		instantiationService.stub(IUserDataSyncEnablementService, {
			isResourceEnablementConfigured: () => true,
			isEnabled: () => false,
		} as any);
		instantiationService.stub(IWorkspaceContextService, new TestContextService(new Workspace('test', [toWorkspaceFolder(workspaceRoot)])));
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	test('defaults to .cursor/agents and writes plain .md Cursor agent body', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), agentFileUri.toString());
				openedContent = (await fileService.readFile(agentFileUri)).value.toString();
				return true;
			}
		});

		const command = CommandsRegistry.getCommand(NEW_CURSOR_AGENT_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedContent, expectedContent);
		assert.ok(CommandsRegistry.getCommand(NEW_AGENT_COMMAND_ID));
	});
});

suite('New skill file', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const targetFolder = URI.file('/workspace/.agents/skills');
	const skillFileUri = URI.joinPath(targetFolder, 'test-skill', 'SKILL.md');
	const expectedContent = [
		'---',
		'name: test-skill',
		'description: Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.',
		'---',
		'',
		'<!-- Tip: Use /create-skill in chat to generate content with agent assistance -->',
		'',
		'Define the functionality provided by this skill, including detailed instructions and examples',
	].join('\n');

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, skillFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, { input: async () => ' test-skill ' });
		instantiationService.stub(IEditorService, { activeTextEditorControl: undefined });
		store.add(registerNewPromptFileActions());
		return { instantiationService, fileService };
	}

	async function createSkill(instantiationService: TestInstantiationService, options?: INewPromptOptions) {
		const command = CommandsRegistry.getCommand(NEW_SKILL_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, { targetFolder, ...options });
	}

	test('writes the template before opening in a non-text editor', async () => {
		const { instantiationService, fileService } = setup();
		let openedContent: string | undefined;
		instantiationService.stub(IOpenerService, {
			open: async resource => {
				assert.strictEqual(resource.toString(), skillFileUri.toString());
				openedContent = (await fileService.readFile(skillFileUri)).value.toString();
				return true;
			}
		});

		await createSkill(instantiationService);

		assert.strictEqual(openedContent, expectedContent);
	});

	test('writes the template before calling a custom opener without a code editor', async () => {
		const { instantiationService, fileService } = setup();
		instantiationService.stub(IOpenerService, {});
		let openedContent: string | undefined;

		await createSkill(instantiationService, {
			openFile: async resource => {
				openedContent = (await fileService.readFile(resource)).value.toString();
				return undefined;
			}
		});

		assert.strictEqual(openedContent, expectedContent);
	});

	test('preserves snippet navigation in the embedded code editor', async () => {
		const { instantiationService, fileService } = setup();
		instantiationService.stub(IOpenerService, {});
		const model = store.add(createTextModel('', undefined, undefined, skillFileUri));
		const editor = store.add(createTestCodeEditor(model));
		editor.registerAndInstantiateContribution(SnippetController2.ID, SnippetController2);

		await createSkill(instantiationService, {
			openFile: async resource => {
				model.setValue((await fileService.readFile(resource)).value.toString());
				return editor;
			}
		});

		assert.deepStrictEqual({
			content: model.getValue(),
			selectedText: model.getValueInRange(editor.getSelection()!),
		}, {
			content: expectedContent,
			selectedText: 'Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.',
		});
	});
});
