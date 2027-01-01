/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { URI } from '../../../../base/common/uri.js';
import { dirname } from '../../../../base/common/resources.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IProjectPlan, legacyProjectPlanUri, parseProjectPlan, projectPlanUri, serializeProjectPlan } from '../common/projectPlan.js';
import { IFolderPlanPresence } from '../common/workspaceOpenDecision.js';

export const IProjectPlanService = createDecorator<IProjectPlanService>('projectPlanService');

export interface IProjectPlanService {
	readonly _serviceBrand: undefined;
	readonly onDidChangePlan: Event<URI>;

	folderPlanPresence(): Promise<IFolderPlanPresence[]>;
	readPlan(folder: URI): Promise<IProjectPlan | undefined>;
	writePlan(folder: URI, plan: IProjectPlan): Promise<void>;
	hasPlan(folder: URI): Promise<boolean>;
}

export class RestrictedPlanWriteError extends Error {
	constructor() {
		super('Project plan writes are blocked while the workspace is in Restricted Mode.');
		this.name = 'RestrictedPlanWriteError';
	}
}

export class ProjectPlanService extends Disposable implements IProjectPlanService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangePlan = this._register(new Emitter<URI>());
	readonly onDidChangePlan = this._onDidChangePlan.event;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
	) {
		super();
		this._register(this.fileService.onDidFilesChange(e => {
			for (const folder of this.workspaceContextService.getWorkspace().folders) {
				if (e.affects(projectPlanUri(folder.uri)) || e.affects(legacyProjectPlanUri(folder.uri))) {
					this._onDidChangePlan.fire(folder.uri);
				}
			}
		}));
	}

	async hasPlan(folder: URI): Promise<boolean> {
		return await this.fileService.exists(projectPlanUri(folder)) || await this.fileService.exists(legacyProjectPlanUri(folder));
	}

	async folderPlanPresence(): Promise<IFolderPlanPresence[]> {
		const folders = this.workspaceContextService.getWorkspace().folders;
		const presence: IFolderPlanPresence[] = [];
		for (const folder of folders) {
			presence.push({ hasPlan: await this.hasPlan(folder.uri) });
		}
		return presence;
	}

	async readPlan(folder: URI): Promise<IProjectPlan | undefined> {
		const uri = projectPlanUri(folder);
		if (await this.fileService.exists(uri)) {
			const content = await this.fileService.readFile(uri);
			return parseProjectPlan(content.value.toString());
		}
		const legacy = legacyProjectPlanUri(folder);
		if (!await this.fileService.exists(legacy)) {
			return undefined;
		}
		const content = await this.fileService.readFile(legacy);
		return parseProjectPlan(content.value.toString());
	}

	async writePlan(folder: URI, plan: IProjectPlan): Promise<void> {
		const uriTrust = await this.workspaceTrustManagementService.getUriTrustInfo(folder);
		if (!this.workspaceTrustManagementService.isWorkspaceTrusted() || !uriTrust.trusted) {
			throw new RestrictedPlanWriteError();
		}
		const uri = projectPlanUri(folder);
		const dir = dirname(uri);
		if (!await this.fileService.exists(dir)) {
			await this.fileService.createFolder(dir);
		}
		await this.fileService.writeFile(uri, VSBuffer.fromString(serializeProjectPlan(plan)));
		this._onDidChangePlan.fire(folder);
	}
}
