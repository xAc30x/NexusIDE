/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename, dirname, isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI, UriComponents } from '../../../../base/common/uri.js';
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
 * Next unused destination for a plan save. An existing `plan.md` stays;
 * the copy lands at `plan-2.md`, then `plan-3.md`, and so on.
 */
export async function allocateUniqueWorkspacePlanUri(
	fileService: IFileService,
	workspaceFolder: URI,
	planUri: URI,
	folderName: string = CURSOR_PLANS_SOURCE_FOLDER,
): Promise<URI> {
	const preferred = getWorkspacePlanUri(workspaceFolder, planUri, folderName);
	if (!await fileService.exists(preferred)) {
		return preferred;
	}
	const fileName = basename(preferred);
	const stem = fileName.toLowerCase().endsWith('.md') ? fileName.slice(0, -3) : fileName;
	const folder = dirname(preferred);
	for (let n = 2; n < 10000; n++) {
		const candidate = joinPath(folder, `${stem}-${n}.md`);
		if (!await fileService.exists(candidate)) {
			return candidate;
		}
	}
	throw new Error(`Could not find a free plan file name for ${fileName}`);
}

/**
 * Latest plan file URI from chat response parts, walking newest first.
 */
export function findLatestPlanUriFromResponseParts(
	responses: readonly (readonly { readonly kind?: string; readonly planUri?: UriComponents }[])[],
): URI | undefined {
	for (let i = responses.length - 1; i >= 0; i--) {
		const parts = responses[i];
		for (let j = parts.length - 1; j >= 0; j--) {
			const part = parts[j];
			if (part.kind === 'planReview' && part.planUri) {
				return URI.revive(part.planUri);
			}
		}
	}
	return undefined;
}

/**
 * Copy a plan file into the workspace plans folder. No-op when the source
 * is already under `.cursor/plans` or `.nexuside/plans` in the same folder.
 * Never overwrites an existing plan: a colliding name becomes `plan-2.md`.
 */
export async function savePlanToWorkspace(
	fileService: IFileService,
	planUri: URI,
	workspaceFolder: URI,
	folderName: string = CURSOR_PLANS_SOURCE_FOLDER,
): Promise<URI> {
	const preferred = getWorkspacePlanUri(workspaceFolder, planUri, folderName);
	if (isEqual(planUri, preferred) || (isInWorkspacePlansFolder(planUri) && isEqual(dirname(planUri), dirname(preferred)))) {
		return planUri;
	}
	const target = await allocateUniqueWorkspacePlanUri(fileService, workspaceFolder, planUri, folderName);
	const content = await fileService.readFile(planUri);
	await fileService.createFolder(dirname(target));
	await fileService.writeFile(target, content.value);
	return target;
}
