/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { TestAccessibilityService } from '../../../../../platform/accessibility/test/common/testAccessibilityService.js';
import { NexusChatMotionContribution } from '../../browser/nexusChatMotion.js';

suite('NexusChatMotion', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	class MotionOnAccessibilityService extends TestAccessibilityService {
		override isMotionReduced(): boolean { return false; }
	}

	function pill(label: string): HTMLElement {
		const element = document.createElement('div');
		element.className = 'chat-attached-context-attachment';
		element.setAttribute('aria-label', label);
		element.textContent = label;
		element.style.width = '80px';
		element.style.height = '18px';
		return element;
	}

	function mountComposer(): { root: HTMLElement; pills: HTMLElement } {
		const root = document.createElement('div');
		root.className = 'monaco-workbench monaco-enable-motion';
		const input = document.createElement('div');
		input.className = 'interactive-input-part';
		const pills = document.createElement('div');
		pills.className = 'chat-attached-context';
		input.appendChild(pills);
		root.appendChild(input);
		document.body.appendChild(root);
		store.add({ dispose: () => root.remove() });
		return { root, pills };
	}

	test('animates a context pill that is added after the composer is already showing', () => {
		const { pills } = mountComposer();
		pills.appendChild(pill('Attached file, a.ts'));
		const motion = store.add(new NexusChatMotionContribution(new MotionOnAccessibilityService()));
		assert.strictEqual(pills.children[0].classList.contains('nexus-pill-enter'), false, 'restored pills stay still');

		pills.appendChild(pill('Attached file, b.ts'));
		motion.sync();
		assert.strictEqual(pills.children[1].classList.contains('nexus-pill-enter'), true);
	});

	test('leaves a ghost when a context pill is removed', () => {
		const { pills } = mountComposer();
		pills.appendChild(pill('Attached file, a.ts'));
		const motion = store.add(new NexusChatMotionContribution(new MotionOnAccessibilityService()));
		pills.children[0].remove();
		motion.sync();
		const ghosts = document.querySelectorAll('.nexus-pill-exit-ghost');
		assert.strictEqual(ghosts.length, 1);
		ghosts[0].remove();
	});

	test('skips pill motion when reduced motion is on', () => {
		const { pills } = mountComposer();
		pills.appendChild(pill('Attached file, a.ts'));
		const motion = store.add(new NexusChatMotionContribution(new TestAccessibilityService()));
		pills.appendChild(pill('Attached file, b.ts'));
		motion.sync();
		assert.strictEqual(pills.children[1].classList.contains('nexus-pill-enter'), false);
		pills.children[1].remove();
		motion.sync();
		assert.strictEqual(document.querySelectorAll('.nexus-pill-exit-ghost').length, 0);
	});
});
