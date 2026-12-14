/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InitializeResult } from '../../state/protocol/common/commands.js';

export const AgentHostTabCompletionCapabilityMetaKey = 'vscode.tabCompletion';

/** Whether the host advertises the VS Code-only Tab ghost-text completion request. */
export function supportsAgentHostTabCompletion(result: InitializeResult | undefined): boolean {
	return result?._meta?.[AgentHostTabCompletionCapabilityMetaKey] === true;
}
