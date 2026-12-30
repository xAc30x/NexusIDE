/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../../base/common/uri.js';
import { upcastPartial } from '../../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { VSBuffer } from '../../../../../../base/common/buffer.js';
import { Schemas } from '../../../../../../base/common/network.js';
import { TestInstantiationService } from '../../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IFileService } from '../../../../../../platform/files/common/files.js';
import { createInMemoryFileService } from '../../../../../../platform/files/test/common/inMemoryFileService.js';
import { INotificationService, INotificationHandle, Severity } from '../../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../../platform/opener/common/opener.js';
import { IWorkspaceContextService } from '../../../../../../platform/workspace/common/workspace.js';
import { IChatWidget, IChatWidgetService } from '../../../browser/chat.js';
import { findCurrentPlanUri, SavePlanToWorkspaceAction } from '../../../browser/actions/savePlanToWorkspaceActions.js';
import { IChatResponseViewModel, isResponseVM } from '../../../common/model/chatViewModel.js';

suite('SavePlanToWorkspaceAction', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function widgetWithPlan(planUri: URI | undefined): IChatWidget {
		return upcastPartial<IChatWidget>({
			viewModel: upcastPartial<NonNullable<IChatWidget['viewModel']>>({
				getItems: () => [upcastPartial<IChatResponseViewModel>({
					setVote: () => { },
					response: {
						value: planUri
							? [{ kind: 'planReview' as const, title: 'Plan', content: '# Plan', actions: [], canProvideFeedback: false, planUri }]
							: [{ kind: 'markdownContent' as const, content: { value: '' } }],
						getMarkdown: () => '',
						getFinalResponse: () => '',
						toString: () => '',
					},
				})],
			}),
		});
	}

	function workspaceWithFolder(): IWorkspaceContextService {
		const folder = URI.file('/workspace');
		return upcastPartial<IWorkspaceContextService>({
			getWorkspace: () => ({ id: 'workspace', uri: folder, folders: [{ uri: folder, name: 'workspace', index: 0, toResource: relative => URI.joinPath(folder, relative) }] }),
		});
	}

	test('findCurrentPlanUri reads the latest plan review from the last focused chat', () => {
		const planUri = URI.file('/tmp/session/plan.md');
		const widget = widgetWithPlan(planUri);
		assert.ok(isResponseVM(widget.viewModel!.getItems()[0]));
		const found = findCurrentPlanUri(upcastPartial<IChatWidgetService>({
			lastFocusedWidget: widget,
			getAllWidgets: () => [widget],
		}));
		assert.strictEqual(found?.toString(), planUri.toString());
	});

	test('command palette with no plan tells the user there is no plan to save', async () => {
		const messages: { severity?: Severity; message: string }[] = [];
		const instantiationService = store.add(new TestInstantiationService());
		instantiationService.stub(IFileService, createInMemoryFileService(store, Schemas.file));
		instantiationService.stub(IWorkspaceContextService, workspaceWithFolder());
		instantiationService.stub(IOpenerService, upcastPartial<IOpenerService>({ open: async () => true }));
		instantiationService.stub(IChatWidgetService, upcastPartial<IChatWidgetService>({
			lastFocusedWidget: undefined,
			getAllWidgets: () => [],
		}));
		instantiationService.stub(INotificationService, upcastPartial<INotificationService>({
			notify: notification => {
				messages.push({ severity: notification.severity, message: String(notification.message) });
				return upcastPartial<INotificationHandle>({});
			},
			info: message => {
				messages.push({ message: String(message) });
				return upcastPartial<INotificationHandle>({});
			},
		}));

		const result = await instantiationService.invokeFunction(accessor => new SavePlanToWorkspaceAction().run(accessor));
		assert.strictEqual(result, undefined);
		assert.deepStrictEqual(messages, [{ severity: Severity.Warning, message: 'There is no plan to save.' }]);
	});

	test('saving reports the unique name actually written', async () => {
		const fileService = createInMemoryFileService(store, Schemas.file);
		const source = URI.file('/tmp/session/plan.md');
		await fileService.writeFile(source, VSBuffer.fromString('# New\n'));
		await fileService.writeFile(URI.file('/workspace/.cursor/plans/plan.md'), VSBuffer.fromString('# Old\n'));
		const opened: string[] = [];
		const infos: string[] = [];
		const instantiationService = store.add(new TestInstantiationService());
		instantiationService.stub(IFileService, fileService);
		instantiationService.stub(IWorkspaceContextService, workspaceWithFolder());
		instantiationService.stub(IOpenerService, upcastPartial<IOpenerService>({
			open: async resource => {
				opened.push(URI.isUri(resource) ? resource.toString() : String(resource));
				return true;
			},
		}));
		instantiationService.stub(IChatWidgetService, upcastPartial<IChatWidgetService>({
			lastFocusedWidget: widgetWithPlan(source),
			getAllWidgets: () => [],
		}));
		instantiationService.stub(INotificationService, upcastPartial<INotificationService>({
			info: message => {
				infos.push(String(message));
				return upcastPartial<INotificationHandle>({});
			},
		}));

		const saved = await instantiationService.invokeFunction(accessor => new SavePlanToWorkspaceAction().run(accessor));
		assert.strictEqual(saved?.toString(), URI.file('/workspace/.cursor/plans/plan-2.md').toString());
		assert.deepStrictEqual(opened, [URI.file('/workspace/.cursor/plans/plan-2.md').toString()]);
		assert.deepStrictEqual(infos, ['Saved plan as plan-2.md.']);
		assert.strictEqual((await fileService.readFile(URI.file('/workspace/.cursor/plans/plan.md'))).value.toString(), '# Old\n');
	});
});
