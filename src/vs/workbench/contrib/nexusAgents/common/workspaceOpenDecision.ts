/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type WorkspaceOpenAction =
	| { readonly kind: 'leaveLayout' }
	| { readonly kind: 'explainRestricted' }
	| { readonly kind: 'openAgentsAndGrill'; readonly folderIndex: number }
	| { readonly kind: 'resumeBoard' };

export interface IFolderPlanPresence {
	readonly hasPlan: boolean;
}

/**
 * Incomplete workspace (missing Project plan) auto-opens the Agents window and
 * Project grill. A present plan leaves layout alone. Restricted Mode never
 * auto-grills or writes a plan.
 */
export function decideEditorWorkspaceOpen(trusted: boolean, folders: readonly IFolderPlanPresence[]): WorkspaceOpenAction {
	if (folders.length === 0) {
		return { kind: 'leaveLayout' };
	}
	const incomplete = folders.findIndex(folder => !folder.hasPlan);
	if (incomplete < 0) {
		return { kind: 'leaveLayout' };
	}
	if (!trusted) {
		return { kind: 'explainRestricted' };
	}
	return { kind: 'openAgentsAndGrill', folderIndex: incomplete };
}

export function decideAgentsWindowOpen(trusted: boolean, folders: readonly IFolderPlanPresence[]): WorkspaceOpenAction {
	if (folders.length === 0) {
		return { kind: 'leaveLayout' };
	}
	const incomplete = folders.findIndex(folder => !folder.hasPlan);
	if (incomplete >= 0) {
		return trusted ? { kind: 'openAgentsAndGrill', folderIndex: incomplete } : { kind: 'explainRestricted' };
	}
	return { kind: 'resumeBoard' };
}

/** After a plan write or Skip, the next incomplete folder in a multi-root workspace. */
export function nextIncompleteFolderIndex(folders: readonly IFolderPlanPresence[], afterIndex: number): number | undefined {
	for (let i = afterIndex + 1; i < folders.length; i++) {
		if (!folders[i].hasPlan) {
			return i;
		}
	}
	for (let i = 0; i <= afterIndex && i < folders.length; i++) {
		if (!folders[i].hasPlan) {
			return i;
		}
	}
	return undefined;
}
