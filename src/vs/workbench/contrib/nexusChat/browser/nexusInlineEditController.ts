/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { EditorAction2, EditorContributionInstantiation, registerEditorContribution } from '../../../../editor/browser/editorExtensions.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../editor/common/core/range.js';
import { IEditorContribution, IEditorDecorationsCollection } from '../../../../editor/common/editorCommon.js';
import { EditorContextKeys } from '../../../../editor/common/editorContextKeys.js';
import { ITextModel, TrackedRangeStickiness } from '../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../editor/common/model/textModel.js';
import { localize, localize2 } from '../../../../nls.js';
import { registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IAIService } from '../../../../platform/ai/common/ai.js';
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { WorkspaceTrustContext } from '../../workspace/common/workspace.js';
import { IInlineDiffPlan, planInlineDiff } from '../common/nexusInlineDiffPlan.js';
import { buildInlineEditPrompt, extractInlineEditCode, getInlineEditTarget, IInlineEditTarget, validateInlineEditInstruction } from '../common/nexusInlineEdit.js';
import { requestInlineEdit } from '../common/nexusInlineEditRequest.js';
import { NexusInlineDiff } from './nexusInlineDiff.js';
import { NexusInlineEditPrompt } from './nexusInlineEditPrompt.js';

export const NEXUS_INLINE_EDIT_START = 'nexus.inlineEdit.start';
export const NEXUS_INLINE_EDIT_ACCEPT = 'nexus.inlineEdit.accept';
export const NEXUS_INLINE_EDIT_CANCEL = 'nexus.inlineEdit.cancel';

/** The Ctrl+K box or a red/green diff is showing in this editor. */
export const CTX_NEXUS_INLINE_EDIT_ACTIVE = new RawContextKey<boolean>('nexusInlineEditActive', false, localize('nexusInlineEditActive', "Whether a NexusIDE inline edit is open in the editor"));
/** A red/green diff waits for Accept or Reject in this editor. */
export const CTX_NEXUS_INLINE_EDIT_DIFF = new RawContextKey<boolean>('nexusInlineEditDiffVisible', false, localize('nexusInlineEditDiffVisible', "Whether a NexusIDE inline edit diff is waiting for Accept or Reject"));

export const NEXUS_INLINE_EDIT_KEYBINDING = KeyMod.CtrlCmd | KeyCode.KeyK;

/**
 * Where Ctrl+K starts an inline edit: typing in a writable file of a trusted
 * folder. Ctrl+K is the first key of many two-key shortcuts (Ctrl+K Ctrl+C
 * and so on); everywhere else those behave as before, and they stay in the
 * Command Palette.
 */
export const NEXUS_INLINE_EDIT_WHEN = ContextKeyExpr.and(
	EditorContextKeys.editorTextFocus,
	EditorContextKeys.writable,
	EditorContextKeys.editorSimpleInput.negate(),
	WorkspaceTrustContext.IsTrusted,
);

/**
 * The resolver picks the last matching binding in weight order, so the
 * Ctrl+K weight must be above every default Ctrl+K two-key shortcut,
 * including those of extensions. A user's own keybindings.json still wins.
 */
export const NEXUS_INLINE_EDIT_WEIGHT = KeybindingWeight.ExternalExtension + 1;

const pendingLinesDecoration = ModelDecorationOptions.register({
	description: 'nexus-inline-edit-pending',
	stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
});

interface IInlineEditRequestState {
	readonly store: DisposableStore;
	readonly target: IInlineEditTarget;
	/** Follows the selected lines when lines above them are added or removed. */
	readonly pending: IEditorDecorationsCollection;
	readonly cts: CancellationTokenSource;
	readonly model: ITextModel;
}

/**
 * Runs the Ctrl+K inline edit in one editor: the prompt box, the request to
 * Claude in `edit` mode, and the red/green diff. Claude gets no tools and
 * never writes to disk; only Accept changes the editor's text.
 */
export class NexusInlineEditController extends Disposable implements IEditorContribution {

	static readonly ID = 'editor.contrib.nexusInlineEdit';

	static get(editor: ICodeEditor): NexusInlineEditController | null {
		return editor.getContribution<NexusInlineEditController>(NexusInlineEditController.ID);
	}

	private readonly session = this._register(new MutableDisposable<DisposableStore>());
	private prompt: NexusInlineEditPrompt | undefined;
	private request: IInlineEditRequestState | undefined;
	private diff: NexusInlineDiff | undefined;
	private readonly ctxActive: IContextKey<boolean>;
	private readonly ctxDiff: IContextKey<boolean>;

	constructor(
		private readonly editor: ICodeEditor,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IAgentHostService private readonly agentHostService: IAgentHostService,
		@IAIService private readonly aiService: IAIService,
		@INotificationService private readonly notificationService: INotificationService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
	) {
		super();
		this.ctxActive = CTX_NEXUS_INLINE_EDIT_ACTIVE.bindTo(contextKeyService);
		this.ctxDiff = CTX_NEXUS_INLINE_EDIT_DIFF.bindTo(contextKeyService);
	}

	/** Opens the prompt box for the selected lines, or the cursor line. */
	start(): void {
		if (this.session.value) {
			if (this.prompt) {
				this.prompt.focus();
			}
			return;
		}
		const model = this.editor.getModel();
		const selection = this.editor.getSelection();
		if (!model || !selection) {
			return;
		}
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted()) {
			this.notificationService.info(localize('nexusInlineEdit.untrusted', "Inline edit is turned off in Restricted Mode. Trust this folder to use it."));
			return;
		}
		if (this.editor.getOption(EditorOption.readOnly)) {
			this.notificationService.info(localize('nexusInlineEdit.readOnly', "This file is read-only, so it cannot be edited."));
			return;
		}
		const targetResult = getInlineEditTarget(model, selection);
		if (!targetResult.ok) {
			this.notificationService.warn(targetResult.error);
			return;
		}
		const target = targetResult.target;

		const store = new DisposableStore();
		this.session.value = store;
		this.ctxActive.set(true);
		store.add({ dispose: () => { this.ctxActive.reset(); this.ctxDiff.reset(); this.prompt = undefined; this.diff = undefined; } });

		const pending: IEditorDecorationsCollection = this.editor.createDecorationsCollection([{
			range: new Range(target.startLineNumber, 1, target.endLineNumber, model.getLineMaxColumn(target.endLineNumber)),
			options: pendingLinesDecoration,
		}]);
		store.add({ dispose: () => pending.clear() });

		const prompt = this.prompt = store.add(new NexusInlineEditPrompt(this.editor, target.startLineNumber - 1));
		// Closing the session cancels a request that is still running.
		const cts = new CancellationTokenSource();
		store.add({ dispose: () => cts.dispose(true) });
		this.request = { store, target, pending, cts, model };
		store.add({ dispose: () => this.request = undefined });
		store.add(this.editor.onDidChangeModel(() => this.close()));
		store.add(prompt.onDidCancel(() => this.close()));
		store.add(prompt.onDidSubmit(value => void this.submit(value)));
		prompt.focus();
	}

	/**
	 * Sends the request typed in the prompt box and shows Claude's answer as
	 * a diff. Problems are shown in the box, which stays open to try again.
	 */
	async submit(value: string): Promise<void> {
		const request = this.request;
		const prompt = this.prompt;
		if (!request || !prompt) {
			return;
		}
		const { store, target, pending, cts, model } = request;
		const instruction = validateInlineEditInstruction(value);
		if (!instruction.ok) {
			prompt.setReady(instruction.error, true);
			return;
		}
		prompt.setBusy(localize('nexusInlineEdit.busy', "Asking Claude... (Escape to cancel)"));
		const reply = await requestInlineEdit(this.agentHostService, this.aiService, {
			resource: model.uri,
			languageId: model.getLanguageId(),
			prompt: buildInlineEditPrompt(target, instruction.instruction, model.getLanguageId()),
		}, cts.token);
		if (cts.token.isCancellationRequested || this.session.value !== store) {
			return;
		}
		if (!reply.ok) {
			prompt.setReady(reply.error, true);
			return;
		}
		const code = extractInlineEditCode(reply.value);
		if (code === undefined) {
			prompt.setReady(localize('nexusInlineEdit.noCode', "Claude's reply had no code. Try again or reword the request."), true);
			return;
		}
		const range = pending.getRange(0);
		const lines = range ? model.getValueInRange(new Range(range.startLineNumber, 1, range.endLineNumber, model.getLineMaxColumn(range.endLineNumber))) : undefined;
		if (!range || lines?.replace(/\r\n?/g, '\n') !== target.selection) {
			this.close();
			this.notificationService.info(localize('nexusInlineEdit.changed', "The selected lines changed while Claude was working, so the suggestion was dropped. Press Ctrl+K to try again."));
			return;
		}
		const plan = planInlineDiff(range.startLineNumber, target.selection.split('\n'), code);
		if (!plan) {
			prompt.setReady(localize('nexusInlineEdit.noChange', "Claude suggested no changes."), false);
			return;
		}
		this.showDiff(store, range.startLineNumber, range.endLineNumber, code, plan);
	}

	/** Accepts the diff that is showing. */
	accept(): void {
		this.diff?.accept();
	}

	/** Rejects the diff, or closes the prompt and cancels its request. */
	close(): void {
		const diff = this.diff;
		if (diff?.isPending) {
			diff.reject();
		}
		this.session.clear();
	}

	private showDiff(store: DisposableStore, startLineNumber: number, endLineNumber: number, code: string, plan: IInlineDiffPlan): void {
		this.prompt?.dispose();
		this.prompt = undefined;
		const diff = this.diff = store.add(this.instantiationService.createInstance(NexusInlineDiff, this.editor, { startLineNumber, endLineNumber }, code, plan));
		this.ctxDiff.set(true);
		store.add(diff.onDidResolve(() => {
			if (this.session.value === store) {
				this.session.clear();
			}
			this.editor.focus();
		}));
	}
}

registerEditorContribution(NexusInlineEditController.ID, NexusInlineEditController, EditorContributionInstantiation.Lazy);

registerAction2(class extends EditorAction2 {
	constructor() {
		super({
			id: NEXUS_INLINE_EDIT_START,
			title: localize2('nexusInlineEdit.start', "Edit Selection with Claude"),
			category: localize2('nexusInlineEdit.category', "NexusIDE"),
			f1: true,
			precondition: ContextKeyExpr.and(EditorContextKeys.writable, WorkspaceTrustContext.IsTrusted),
			keybinding: {
				primary: NEXUS_INLINE_EDIT_KEYBINDING,
				when: NEXUS_INLINE_EDIT_WHEN,
				weight: NEXUS_INLINE_EDIT_WEIGHT,
			},
		});
	}
	runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor): void {
		NexusInlineEditController.get(editor)?.start();
	}
});

registerAction2(class extends EditorAction2 {
	constructor() {
		super({
			id: NEXUS_INLINE_EDIT_ACCEPT,
			title: localize2('nexusInlineEdit.accept', "Accept Inline Edit"),
			category: localize2('nexusInlineEdit.category', "NexusIDE"),
			f1: true,
			precondition: CTX_NEXUS_INLINE_EDIT_DIFF,
			keybinding: {
				primary: KeyMod.CtrlCmd | KeyCode.Enter,
				when: ContextKeyExpr.and(CTX_NEXUS_INLINE_EDIT_DIFF, EditorContextKeys.focus),
				weight: NEXUS_INLINE_EDIT_WEIGHT,
			},
		});
	}
	runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor): void {
		NexusInlineEditController.get(editor)?.accept();
	}
});

registerAction2(class extends EditorAction2 {
	constructor() {
		super({
			id: NEXUS_INLINE_EDIT_CANCEL,
			title: localize2('nexusInlineEdit.cancel', "Reject Inline Edit"),
			category: localize2('nexusInlineEdit.category', "NexusIDE"),
			f1: true,
			precondition: CTX_NEXUS_INLINE_EDIT_ACTIVE,
			keybinding: {
				primary: KeyCode.Escape,
				when: ContextKeyExpr.and(CTX_NEXUS_INLINE_EDIT_ACTIVE, EditorContextKeys.focus),
				// Below the suggest widget's Escape, above the editor's own.
				weight: KeybindingWeight.EditorContrib + 10,
			},
		});
	}
	runEditorCommand(_accessor: ServicesAccessor, editor: ICodeEditor): void {
		NexusInlineEditController.get(editor)?.close();
	}
});
