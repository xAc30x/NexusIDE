/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStorageService, StorageScope } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';

/**
 * The application storage key under which the old NexusIDE Agents window kept all of its
 * conversations, projects and automations as one JSON value. That window was replaced by the
 * upstream Agents window (docs/adr/0003-one-engine-upstream-windows.md), so nothing reads the
 * key any more.
 */
export const NEXUS_LEGACY_AGENTS_STORAGE_KEY = 'nexus.agents.document';

/**
 * Removes the old NexusIDE Agents window's data from application storage. Removing a key that is
 * already gone does nothing, so this runs on every start without a marker of its own.
 */
export class NexusLegacyAgentsStorageCleanup implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusLegacyAgentsStorageCleanup';

	constructor(@IStorageService storageService: IStorageService) {
		storageService.remove(NEXUS_LEGACY_AGENTS_STORAGE_KEY, StorageScope.APPLICATION);
	}
}
