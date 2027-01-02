/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/nexusMotion.css';
import { getWindows, onDidRegisterWindow } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { IAccessibilityService } from '../../../../platform/accessibility/common/accessibility.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { diffPillMotionKeys, pillMotionKeys } from '../common/nexusPillMotion.js';

const PILL_ENTER_CLASS = 'nexus-pill-enter';
const PILL_EXIT_GHOST_CLASS = 'nexus-pill-exit-ghost';
const SURFACE_ENTER_CLASS = 'nexus-surface-enter';
const DIFF_ENTER_CLASS = 'nexus-diff-enter';
const EXIT_MS = 160;

const COMPOSER_PILL_CONTAINERS = '.interactive-input-part .chat-attached-context, .chat-inline-attachment .chat-attached-context';
const WORKING_SET_LISTS = '.chat-editing-session-list';

interface ITrackedItem {
	readonly key: string;
	readonly rect: DOMRect;
	readonly clone: HTMLElement;
	readonly ownerDocument: Document;
}

/**
 * Plays the short add/remove motion for composer context pills, Agent review
 * diffs, and the working set. Upstream rebuilds those nodes on every change,
 * so this contribution watches the live DOM and never edits the chat UI.
 */
export class NexusChatMotionContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusChatMotion';

	private readonly pills = new WeakMap<HTMLElement, readonly ITrackedItem[]>();
	private readonly seenPills = new WeakSet<HTMLElement>();
	private readonly workingSets = new WeakMap<HTMLElement, readonly ITrackedItem[]>();
	private readonly seenWorkingSets = new WeakSet<HTMLElement>();
	private readonly editorsWithDiffs = new WeakSet<HTMLElement>();
	private readonly seenOverlays = new WeakSet<HTMLElement>();
	private readonly seenWorkingSetSurfaces = new WeakSet<HTMLElement>();
	private readonly animations = this._register(new DisposableStore());
	private scheduled = false;

	constructor(
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
	) {
		super();
		this._register(Event.runAndSubscribe(onDidRegisterWindow, ({ window, disposables }) => {
			const observer = new MutationObserver(() => this.schedule());
			observer.observe(window.document.body, { childList: true, subtree: true });
			disposables.add({ dispose: () => observer.disconnect() });
		}, { window: mainWindow, disposables: this._store }));
		this._register(this.accessibilityService.onDidChangeReducedMotion(() => this.schedule()));
		this.sync();
	}

	/** Re-scan after a test or a caller mutates the composer without waiting for the observer. */
	sync(): void {
		for (const { window } of getWindows()) {
			this.syncPills(window.document);
			this.syncWorkingSets(window.document);
			this.syncDiffSurfaces(window.document);
		}
	}

	private schedule(): void {
		if (this.scheduled) {
			return;
		}
		this.scheduled = true;
		queueMicrotask(() => {
			this.scheduled = false;
			if (!this._store.isDisposed) {
				this.sync();
			}
		});
	}

	private motionEnabled(): boolean {
		return !this.accessibilityService.isMotionReduced();
	}

	private syncPills(targetDocument: Document): void {
		// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
		for (const container of targetDocument.querySelectorAll<HTMLElement>(COMPOSER_PILL_CONTAINERS)) {
			// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
			this.syncTracked(container, Array.from(container.querySelectorAll<HTMLElement>(':scope > .chat-attached-context-attachment')), this.pills, this.seenPills, true);
		}
	}

	private syncWorkingSets(targetDocument: Document): void {
		// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
		for (const list of targetDocument.querySelectorAll<HTMLElement>(WORKING_SET_LISTS)) {
			// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
			this.syncTracked(list, Array.from(list.querySelectorAll<HTMLElement>('.monaco-list-row')), this.workingSets, this.seenWorkingSets, false);
		}
	}

	private syncTracked(
		container: HTMLElement,
		elements: readonly HTMLElement[],
		store: WeakMap<HTMLElement, readonly ITrackedItem[]>,
		seen: WeakSet<HTMLElement>,
		animateEnter: boolean,
	): void {
		const labels = elements.map(element => element.getAttribute('aria-label') || element.textContent?.trim() || '');
		const keys = pillMotionKeys(labels);
		const current = elements.map((element, index) => ({
			key: keys[index],
			rect: element.getBoundingClientRect(),
			clone: element.cloneNode(true) as HTMLElement,
			ownerDocument: element.ownerDocument,
		}));
		const previous = seen.has(container) ? store.get(container) : undefined;
		seen.add(container);
		store.set(container, current);

		if (!this.motionEnabled()) {
			return;
		}

		const diff = diffPillMotionKeys(previous?.map(item => item.key), keys);
		if (animateEnter) {
			for (const key of diff.added) {
				const index = keys.indexOf(key);
				const element = elements[index];
				if (element) {
					this.playEnter(element, PILL_ENTER_CLASS);
				}
			}
		}
		if (previous) {
			for (const key of diff.removed) {
				const item = previous.find(candidate => candidate.key === key);
				if (item) {
					this.playExitGhost(item);
				}
			}
		}
	}

	private syncDiffSurfaces(targetDocument: Document): void {
		if (!this.motionEnabled()) {
			return;
		}

		// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
		for (const overlay of targetDocument.querySelectorAll<HTMLElement>('.chat-editor-overlay-widget')) {
			if (!this.seenOverlays.has(overlay)) {
				this.seenOverlays.add(overlay);
				this.playEnter(overlay, SURFACE_ENTER_CLASS);
			}
		}

		// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
		for (const surface of targetDocument.querySelectorAll<HTMLElement>('.chat-editing-session-container')) {
			if (!this.seenWorkingSetSurfaces.has(surface)) {
				this.seenWorkingSetSurfaces.add(surface);
				this.playEnter(surface, SURFACE_ENTER_CLASS);
			}
		}

		const editors = new Set<HTMLElement>();
		// eslint-disable-next-line eslint-js/no-restricted-syntax -- Upstream chat owns these nodes; this contribution only observes them.
		for (const zone of targetDocument.querySelectorAll<HTMLElement>('.chat-editing-original-zone')) {
			const editor = zone.closest<HTMLElement>('.monaco-editor');
			if (!editor) {
				continue;
			}
			editors.add(editor);
			if (!this.editorsWithDiffs.has(editor)) {
				this.playEnter(zone, DIFF_ENTER_CLASS);
			}
		}
		for (const editor of editors) {
			this.editorsWithDiffs.add(editor);
		}
	}

	private playEnter(element: HTMLElement, className: string): void {
		element.classList.remove(className);
		// Restart the animation if the same node is reused.
		void element.offsetWidth;
		element.classList.add(className);
		const store = this.animations.add(new DisposableStore());
		const done = () => {
			element.classList.remove(className);
			store.dispose();
		};
		store.add(addAnimationEnd(element, done));
		const handle = setTimeout(done, EXIT_MS + 40);
		store.add({ dispose: () => clearTimeout(handle) });
	}

	private playExitGhost(item: ITrackedItem): void {
		if (item.rect.width === 0 && item.rect.height === 0) {
			return;
		}
		const ghost = item.clone;
		ghost.classList.add(PILL_EXIT_GHOST_CLASS);
		ghost.classList.remove(PILL_ENTER_CLASS);
		ghost.style.left = `${item.rect.left}px`;
		ghost.style.top = `${item.rect.top}px`;
		ghost.style.width = `${item.rect.width}px`;
		ghost.style.height = `${item.rect.height}px`;
		ghost.setAttribute('aria-hidden', 'true');
		item.ownerDocument.body.appendChild(ghost);
		const store = this.animations.add(new DisposableStore());
		const remove = () => {
			ghost.remove();
			store.dispose();
		};
		store.add(addAnimationEnd(ghost, remove));
		const handle = setTimeout(remove, EXIT_MS + 40);
		store.add({ dispose: () => { clearTimeout(handle); ghost.remove(); } });
	}
}

function addAnimationEnd(element: HTMLElement, listener: () => void): { dispose(): void } {
	element.addEventListener('animationend', listener);
	return { dispose: () => element.removeEventListener('animationend', listener) };
}

registerWorkbenchContribution2(NexusChatMotionContribution.ID, NexusChatMotionContribution, WorkbenchPhase.AfterRestored);
