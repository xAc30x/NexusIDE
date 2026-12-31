/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InitializeResult } from '../../state/protocol/common/commands.js';

export const AgentHostWorkspaceOpenCapabilityMetaKey = 'vscode.cursorWorkspaceOpen';

/** Whether the host advertises the VS Code-only Cursor workspaceOpen lifecycle request. */
export function supportsAgentHostWorkspaceOpen(result: InitializeResult | undefined): boolean {
	return result?._meta?.[AgentHostWorkspaceOpenCapabilityMetaKey] === true;
}
