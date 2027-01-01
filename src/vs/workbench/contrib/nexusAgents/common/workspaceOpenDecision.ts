/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type WorkspaceOpenAction =
	| { readonly kind: 'leaveLayout' }
	| { readonly kind: 'explainRestricted' }
	| { readonly kind: 'openAgentsAndGrill'; readonly folderIndex: number }
	| { readonly kind: 'resumeBoard' }
	| { readonly kind: 'needFolder' };

export interface IFolderPlanPresence {
	readonly hasPlan: boolean;
}

/**
 * Opening an existing folder never starts a Project grill. A new project starts
 * from New Project. Restricted Mode never writes a plan.
 */
export function decideEditorWorkspaceOpen(trusted: boolean, folders: readonly IFolderPlanPresence[]): WorkspaceOpenAction {
	if (folders.length === 0 || trusted || folders.every(folder => folder.hasPlan)) {
		return { kind: 'leaveLayout' };
	}
	return { kind: 'explainRestricted' };
}

export function decideAgentsWindowOpen(trusted: boolean, folders: readonly IFolderPlanPresence[]): WorkspaceOpenAction {
	if (folders.length === 0) {
		return { kind: 'needFolder' };
	}
	if (!trusted && folders.some(folder => !folder.hasPlan)) {
		return { kind: 'explainRestricted' };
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
