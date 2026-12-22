/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../../base/common/uri.js';
import { withNexusChatMode, type NexusPersistedChatMode } from '../../../../../../platform/agentHost/common/meta/nexusChatModeMeta.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../../common/contributions.js';
import { IWorkbenchEnvironmentService } from '../../../../../services/environment/common/environmentService.js';
import { IChatWidget, IChatWidgetService } from '../../chat.js';
import { IChatSessionsService, isAgentHostSessionResource } from '../../../common/chatSessionsService.js';
import { nexusChatModeForChatModeChange } from '../../../common/nexusDebugMode.js';

/**
 * Marks Agent Host sessions when the main-window mode picker is on Debug so the
 * host can inject Cursor-shaped debug-loop instructions. The Agents window is
 * unchanged.
 */
export class AgentHostDebugModeSynchronizer extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.agentHostDebugModeSynchronizer';

	private readonly _widgetListeners = this._register(new DisposableMap<IChatWidget>());
	private readonly _previousModeIds = new WeakMap<IChatWidget, string | undefined>();

	constructor(
		@IChatWidgetService private readonly _chatWidgetService: IChatWidgetService,
		@IChatSessionsService private readonly _chatSessionsService: IChatSessionsService,
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
	) {
		super();
		if (environmentService.isSessionsWindow) {
			return;
		}

		for (const widget of this._chatWidgetService.getAllWidgets()) {
			this._attachWidget(widget);
		}
		this._register(this._chatWidgetService.onDidAddWidget(widget => this._attachWidget(widget)));
		this._register(this._chatWidgetService.onDidRemoveWidget(widget => {
			this._previousModeIds.delete(widget);
			this._widgetListeners.deleteAndDispose(widget);
		}));
	}

	private _attachWidget(widget: IChatWidget): void {
		if (this._widgetListeners.has(widget)) {
			return;
		}

		const store = new DisposableStore();
		store.add(widget.input.onDidChangeCurrentChatMode(() => this._sync(widget)));
		store.add(widget.onDidChangeViewModel(() => {
			this._previousModeIds.delete(widget);
			this._sync(widget);
		}));
		this._widgetListeners.set(widget, store);
		this._sync(widget);
	}

	private _sync(widget: IChatWidget): void {
		const sessionResource = widget.viewModel?.sessionResource;
		const nextModeId = widget.input.currentModeObs.get().id;
		const previousModeId = this._previousModeIds.get(widget);
		this._previousModeIds.set(widget, nextModeId);
		if (!sessionResource || !isAgentHostSessionResource(sessionResource)) {
			return;
		}

		const mode = nexusChatModeForChatModeChange(previousModeId, nextModeId);
		if (mode === undefined) {
			return;
		}
		this._apply(sessionResource, mode);
	}

	private _apply(sessionResource: URI, mode: NexusPersistedChatMode | null): void {
		// Merge overwrites the previous value; `undefined` clears Debug for readers.
		this._chatSessionsService.updateChatSessionMetadata(sessionResource, withNexusChatMode(undefined, mode ?? undefined));
	}
}

registerWorkbenchContribution2(AgentHostDebugModeSynchronizer.ID, AgentHostDebugModeSynchronizer, WorkbenchPhase.Eventually);
