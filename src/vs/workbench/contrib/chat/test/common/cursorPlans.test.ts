/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Schemas } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { createInMemoryFileService } from '../../../../../platform/files/test/common/inMemoryFileService.js';
import { CURSOR_PLANS_SOURCE_FOLDER, findLatestPlanUriFromResponseParts, getWorkspacePlanUri, isInWorkspacePlansFolder, NEXUS_PLANS_SOURCE_FOLDER, savePlanToWorkspace } from '../../common/cursorPlans.js';

suite('cursorPlans', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('isInWorkspacePlansFolder detects Cursor and NexusIDE plans paths', () => {
		assert.strictEqual(isInWorkspacePlansFolder(URI.file('/workspace/.cursor/plans/feature.md')), true);
		assert.strictEqual(isInWorkspacePlansFolder(URI.file('/workspace/.nexuside/plans/feature.md')), true);
		assert.strictEqual(isInWorkspacePlansFolder(URI.file('/tmp/session/plan.md')), false);
	});

	test('getWorkspacePlanUri places the plan under .cursor/plans', () => {
		const workspace = URI.file('/workspace');
		const plan = URI.file('/home/user/.cursor/plans/ship-it.md');
		assert.strictEqual(
			getWorkspacePlanUri(workspace, plan).toString(),
			URI.file('/workspace/.cursor/plans/ship-it.md').toString(),
		);
		assert.strictEqual(
			getWorkspacePlanUri(workspace, URI.file('/tmp/plan'), NEXUS_PLANS_SOURCE_FOLDER).toString(),
			URI.file('/workspace/.nexuside/plans/plan.md').toString(),
		);
	});

	test('savePlanToWorkspace copies plan content into the workspace folder', async () => {
		const fileService = createInMemoryFileService(store, Schemas.file);
		const source = URI.file('/tmp/session/plan.md');
		const workspace = URI.file('/workspace');
		await fileService.writeFile(source, VSBuffer.fromString('# Ship it\n\n1. Build\n'));

		const saved = await savePlanToWorkspace(fileService, source, workspace, CURSOR_PLANS_SOURCE_FOLDER);
		assert.strictEqual(saved.toString(), URI.file('/workspace/.cursor/plans/plan.md').toString());
		assert.strictEqual((await fileService.readFile(saved)).value.toString(), '# Ship it\n\n1. Build\n');
	});

	test('savePlanToWorkspace is a no-op when already in the workspace plans folder', async () => {
		const fileService = createInMemoryFileService(store, Schemas.file);
		const existing = URI.file('/workspace/.cursor/plans/plan.md');
		await fileService.writeFile(existing, VSBuffer.fromString('# Existing\n'));

		const saved = await savePlanToWorkspace(fileService, existing, URI.file('/workspace'));
		assert.strictEqual(saved.toString(), existing.toString());
	});

	test('savePlanToWorkspace never overwrites an existing plan of the same name', async () => {
		const fileService = createInMemoryFileService(store, Schemas.file);
		const workspace = URI.file('/workspace');
		const existing = URI.file('/workspace/.cursor/plans/plan.md');
		await fileService.writeFile(existing, VSBuffer.fromString('# Existing plan\n'));
		const source = URI.file('/tmp/session/plan.md');
		await fileService.writeFile(source, VSBuffer.fromString('# New plan\n'));

		const saved = await savePlanToWorkspace(fileService, source, workspace, CURSOR_PLANS_SOURCE_FOLDER);
		assert.strictEqual(saved.toString(), URI.file('/workspace/.cursor/plans/plan-2.md').toString());
		assert.strictEqual((await fileService.readFile(existing)).value.toString(), '# Existing plan\n');
		assert.strictEqual((await fileService.readFile(saved)).value.toString(), '# New plan\n');
	});

	test('findLatestPlanUriFromResponseParts returns the newest plan review URI', () => {
		const older = URI.file('/tmp/old-plan.md');
		const newer = URI.file('/tmp/new-plan.md');
		assert.strictEqual(
			findLatestPlanUriFromResponseParts([
				[{ kind: 'planReview', planUri: older }],
				[{ kind: 'markdownContent' }, { kind: 'planReview', planUri: newer }],
			])?.toString(),
			newer.toString(),
		);
		assert.strictEqual(findLatestPlanUriFromResponseParts([[{ kind: 'markdownContent' }]]), undefined);
	});
});

