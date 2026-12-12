/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../../base/common/buffer.js';
import { URI } from '../../../../../../base/common/uri.js';
import { mock } from '../../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { CommandsRegistry } from '../../../../../../platform/commands/common/commands.js';
import { IFileService } from '../../../../../../platform/files/common/files.js';
import { createInMemoryFileService } from '../../../../../../platform/files/test/common/inMemoryFileService.js';
import { TestInstantiationService } from '../../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { INotificationService } from '../../../../../../platform/notification/common/notification.js';
import { IQuickInputService } from '../../../../../../platform/quickinput/common/quickInput.js';
import { IWorkspaceContextService } from '../../../../../../platform/workspace/common/workspace.js';
import { IPathService } from '../../../../../services/path/common/pathService.js';
import { IEditorService } from '../../../../../services/editor/common/editorService.js';
import { TestPathService } from '../../../../../test/browser/workbenchTestServices.js';
import { getCursorHookCreateCommandId, isHookResourceInWorkspace, NEW_CURSOR_HOOK_COMMAND_ID, NEW_CURSOR_USER_HOOK_COMMAND_ID, registerHookActions } from '../../../browser/promptSyntax/hookActions.js';

suite('Cursor hook create command preference', () => {
	test('Customizations Hooks create prefers Cursor project and user hooks', () => {
		assert.strictEqual(getCursorHookCreateCommandId(false), NEW_CURSOR_HOOK_COMMAND_ID);
		assert.strictEqual(getCursorHookCreateCommandId(true), NEW_CURSOR_USER_HOOK_COMMAND_ID);
	});
});

suite('hookActions', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('restricts hook resources to the selected workspace folder', () => {
		const firstWorkspace = URI.file('/workspace/first');
		const secondWorkspace = URI.file('/workspace/second');
		const firstFolder = { uri: firstWorkspace, name: 'First', index: 0, toResource: (path: string) => URI.joinPath(firstWorkspace, path) };
		const secondFolder = { uri: secondWorkspace, name: 'Second', index: 1, toResource: (path: string) => URI.joinPath(secondWorkspace, path) };
		const workspaceService = new class extends mock<IWorkspaceContextService>() {
			override getWorkspaceFolder(resource: URI) {
				return resource.path.startsWith(firstWorkspace.path) ? firstFolder : resource.path.startsWith(secondWorkspace.path) ? secondFolder : null;
			}
		}();

		assert.deepStrictEqual({
			first: isHookResourceInWorkspace(URI.joinPath(firstWorkspace, '.github/hooks/hooks.json'), firstWorkspace, workspaceService),
			second: isHookResourceInWorkspace(URI.joinPath(secondWorkspace, '.github/hooks/hooks.json'), firstWorkspace, workspaceService),
			unscoped: isHookResourceInWorkspace(URI.joinPath(secondWorkspace, '.github/hooks/hooks.json'), undefined, workspaceService),
		}, {
			first: true,
			second: false,
			unscoped: true,
		});
	});
});

suite('New Cursor Hook command', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const workspaceRoot = URI.file('/workspace');
	const hookFileUri = URI.joinPath(workspaceRoot, '.cursor', 'hooks.json');
	const expectedContent = '{\n\t"version": 1,\n\t"hooks": {}\n}\n';

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, hookFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IQuickInputService, {});
		instantiationService.stub(INotificationService, { error: () => undefined } as any);
		instantiationService.stub(IWorkspaceContextService, {
			getWorkspace: () => ({ id: 'test', folders: [{ uri: workspaceRoot, name: 'workspace', index: 0 }] }),
		} as any);
		store.add(registerHookActions());
		return { instantiationService, fileService };
	}

	test('creates .cursor/hooks.json starter and opens it', async () => {
		const { instantiationService, fileService } = setup();
		let openedUri: URI | undefined;
		instantiationService.stub(IEditorService, {
			openEditor: async input => {
				openedUri = (input as { resource: URI }).resource;
				return undefined;
			},
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedUri?.toString(), hookFileUri.toString());
		assert.strictEqual((await fileService.readFile(hookFileUri)).value.toString(), expectedContent);
	});

	test('reopens existing .cursor/hooks.json without overwriting', async () => {
		const { instantiationService, fileService } = setup();
		const existing = '{\n\t"version": 1,\n\t"hooks": {\n\t\t"stop": [{ "command": "./keep.sh" }]\n\t}\n}\n';
		await fileService.createFolder(URI.joinPath(workspaceRoot, '.cursor'));
		await fileService.writeFile(hookFileUri, VSBuffer.fromString(existing));

		let openedUri: URI | undefined;
		instantiationService.stub(IEditorService, {
			openEditor: async input => {
				openedUri = (input as { resource: URI }).resource;
				return undefined;
			},
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedUri?.toString(), hookFileUri.toString());
		assert.strictEqual((await fileService.readFile(hookFileUri)).value.toString(), existing);
	});

	test('honors workspaceFolder and openEditor options from Customizations', async () => {
		const { instantiationService, fileService } = setup();
		const otherRoot = URI.file('/other-workspace');
		const otherHook = URI.joinPath(otherRoot, '.cursor', 'hooks.json');
		let openedViaOption: URI | undefined;
		let openedViaEditor = false;
		instantiationService.stub(IEditorService, {
			openEditor: async () => {
				openedViaEditor = true;
				return undefined;
			},
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, {
			workspaceFolder: otherRoot,
			openEditor: async (resource: URI) => {
				openedViaOption = resource;
			},
		});

		assert.strictEqual(openedViaOption?.toString(), otherHook.toString());
		assert.strictEqual(openedViaEditor, false);
		assert.strictEqual((await fileService.readFile(otherHook)).value.toString(), expectedContent);
	});
});

suite('New Cursor User Hook command', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();
	const userHome = URI.file('/home/user');
	const hookFileUri = URI.joinPath(userHome, '.cursor', 'hooks.json');
	const expectedContent = '{\n\t"version": 1,\n\t"hooks": {}\n}\n';

	function setup() {
		const instantiationService = store.add(new TestInstantiationService());
		const fileService = createInMemoryFileService(store, hookFileUri.scheme);
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IPathService, new TestPathService(userHome));
		instantiationService.stub(IQuickInputService, {
			pick: async (items: readonly { file: URI }[]) => items[0],
		});
		instantiationService.stub(INotificationService, { error: () => undefined } as any);
		instantiationService.stub(IWorkspaceContextService, {
			getWorkspace: () => ({ id: 'test', folders: [] }),
		} as any);
		store.add(registerHookActions());
		return { instantiationService, fileService };
	}

	test('creates ~/.cursor/hooks.json starter without a workspace', async () => {
		const { instantiationService, fileService } = setup();
		let openedUri: URI | undefined;
		instantiationService.stub(IEditorService, {
			openEditor: async input => {
				openedUri = (input as { resource: URI }).resource;
				return undefined;
			},
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedUri?.toString(), hookFileUri.toString());
		assert.strictEqual((await fileService.readFile(hookFileUri)).value.toString(), expectedContent);
	});

	test('reopens existing ~/.cursor/hooks.json without overwriting', async () => {
		const { instantiationService, fileService } = setup();
		const existing = '{\n\t"version": 1,\n\t"hooks": {\n\t\t"stop": [{ "command": "./keep.sh" }]\n\t}\n}\n';
		await fileService.createFolder(URI.joinPath(userHome, '.cursor'));
		await fileService.writeFile(hookFileUri, VSBuffer.fromString(existing));

		let openedUri: URI | undefined;
		instantiationService.stub(IEditorService, {
			openEditor: async input => {
				openedUri = (input as { resource: URI }).resource;
				return undefined;
			},
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler);

		assert.strictEqual(openedUri?.toString(), hookFileUri.toString());
		assert.strictEqual((await fileService.readFile(hookFileUri)).value.toString(), existing);
	});

	test('preferCursorDefault skips location picker for Customizations user create', async () => {
		const { instantiationService, fileService } = setup();
		let pickCalled = false;
		instantiationService.stub(IQuickInputService, {
			pick: async () => {
				pickCalled = true;
				return undefined;
			},
		});
		let openedViaOption: URI | undefined;
		instantiationService.stub(IEditorService, {
			openEditor: async () => undefined,
		} as any);

		const command = CommandsRegistry.getCommand(NEW_CURSOR_USER_HOOK_COMMAND_ID)!;
		await instantiationService.invokeFunction(command.handler, {
			preferCursorDefault: true,
			openEditor: async (resource: URI) => {
				openedViaOption = resource;
			},
		});

		assert.strictEqual(pickCalled, false);
		assert.strictEqual(openedViaOption?.toString(), hookFileUri.toString());
		assert.strictEqual((await fileService.readFile(hookFileUri)).value.toString(), expectedContent);
	});
});
