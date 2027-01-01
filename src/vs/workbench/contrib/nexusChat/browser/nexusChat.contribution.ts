/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { NexusLegacyAgentsStorageCleanup } from '../common/nexusLegacyAgentsStorage.js';
import './nexusInlineEditController.js';
import './nexusChatKeybindings.js';
import './nexusTabCompletion.js';
import '../common/nexusChatConfiguration.js';
import { NexusTabCompletionContribution } from './nexusTabCompletion.js';

// The chat in the editor window and the Agents window are upstream's, both on the Agent Host
// (docs/adr/0003-one-engine-upstream-windows.md). This contribution loads the Ctrl+K inline
// edit (nexusInlineEditController.ts), Cursor-shaped Ctrl/Cmd+L Open Chat keybinding,
// the NexusIDE setting defaults, and a cleanup of the storage the old NexusIDE Agents
// window left behind.

registerWorkbenchContribution2(NexusLegacyAgentsStorageCleanup.ID, NexusLegacyAgentsStorageCleanup, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(NexusTabCompletionContribution.ID, NexusTabCompletionContribution, WorkbenchPhase.AfterRestored);
