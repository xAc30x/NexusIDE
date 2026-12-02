/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { NEXUS_LEGACY_AGENTS_STORAGE_KEY, NexusLegacyAgentsStorageCleanup } from '../../common/nexusLegacyAgentsStorage.js';

suite('NexusLegacyAgentsStorageCleanup', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('removes the old Agents window data and leaves other keys alone, also when run again', () => {
		const storageService = store.add(new TestStorageService());
		storageService.store(NEXUS_LEGACY_AGENTS_STORAGE_KEY, '{"conversations":[]}', StorageScope.APPLICATION, StorageTarget.MACHINE);
		storageService.store('nexus.other', 'kept', StorageScope.APPLICATION, StorageTarget.MACHINE);

		new NexusLegacyAgentsStorageCleanup(storageService);
		new NexusLegacyAgentsStorageCleanup(storageService);

		assert.deepStrictEqual({
			legacy: storageService.get(NEXUS_LEGACY_AGENTS_STORAGE_KEY, StorageScope.APPLICATION),
			other: storageService.get('nexus.other', StorageScope.APPLICATION),
		}, {
			legacy: undefined,
			other: 'kept',
		});
	});
});
