/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename, dirname, isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IFileService } from '../../../../platform/files/common/files.js';

/** Cursor project plans folder (Save to Workspace target). */
export const CURSOR_PLANS_SOURCE_FOLDER = '.cursor/plans';

/** NexusIDE project plans folder (Cursor-compatible layout). */
export const NEXUS_PLANS_SOURCE_FOLDER = '.nexuside/plans';

/**
 * True when the URI already lives under a workspace plans folder.
 */
export function isInWorkspacePlansFolder(fileUri: URI): boolean {
	const path = fileUri.path;
	return path.includes('/' + CURSOR_PLANS_SOURCE_FOLDER + '/')
		|| path.includes('/' + NEXUS_PLANS_SOURCE_FOLDER + '/');
}

/**
 * Build the destination URI for saving a plan into the workspace.
 */
export function getWorkspacePlanUri(workspaceFolder: URI, planUri: URI, folderName: string = CURSOR_PLANS_SOURCE_FOLDER): URI {
	const name = basename(planUri);
	const fileName = name.toLowerCase().endsWith('.md') ? name : `${name}.md`;
	return joinPath(workspaceFolder, folderName, fileName);
}

/**
 * Copy a plan file into the workspace plans folder. No-op when the source
 * is already under `.cursor/plans` or `.nexuside/plans` in the same folder.
 */
export async function savePlanToWorkspace(
	fileService: IFileService,
	planUri: URI,
	workspaceFolder: URI,
	folderName: string = CURSOR_PLANS_SOURCE_FOLDER,
): Promise<URI> {
	const target = getWorkspacePlanUri(workspaceFolder, planUri, folderName);
	if (isEqual(planUri, target) || (isInWorkspacePlansFolder(planUri) && isEqual(dirname(planUri), dirname(target)))) {
		return planUri;
	}
	const content = await fileService.readFile(planUri);
	await fileService.createFolder(dirname(target));
	await fileService.writeFile(target, content.value);
	return target;
}
