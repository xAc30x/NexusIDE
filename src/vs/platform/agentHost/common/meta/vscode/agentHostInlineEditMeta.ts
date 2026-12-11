/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InitializeResult } from '../../state/protocol/common/commands.js';

export const AgentHostInlineEditCapabilityMetaKey = 'vscode.inlineEdit';

/** Whether the host advertises the VS Code-only Ctrl+K inline edit request. */
export function supportsAgentHostInlineEdit(result: InitializeResult | undefined): boolean {
	return result?._meta?.[AgentHostInlineEditCapabilityMetaKey] === true;
}
