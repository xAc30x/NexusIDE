/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { IObservable, observableValue } from '../../../../base/common/observable.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const INexusAgentsUi = createDecorator<INexusAgentsUi>('nexusAgentsUi');

export interface INexusAgentsUi {
	readonly _serviceBrand: undefined;
	readonly grillFolder: URI | undefined;
	readonly boardFolder: IObservable<URI | undefined>;
	setGrillFolder(folder: URI | undefined): void;
	setBoardFolder(folder: URI | undefined): void;
	onPlanWritten(): Promise<void>;
	openFolder(): Promise<void>;
	showBoard(): Promise<void>;
	startNewProject(): Promise<URI | undefined>;
	completeNewProject(folder: URI | undefined): Promise<void>;
	delegate(moduleTitle: string, taskId: string): Promise<void>;
	delegateModule(moduleId: string): Promise<void>;
	approveTaskDone(taskId: string): Promise<void>;
	approveModuleDone(moduleId: string): Promise<void>;
	stop(taskId: string): Promise<void>;
	reviewFollowUp(moduleTitle: string, taskId: string): Promise<void>;
	restartGrill(): Promise<void>;
	bind(handlers: {
		onPlanWritten(): Promise<void>;
		openFolder(): Promise<void>;
		showBoard(): Promise<void>;
		startNewProject(): Promise<URI | undefined>;
		completeNewProject(folder: URI | undefined): Promise<void>;
		delegate(moduleTitle: string, taskId: string): Promise<void>;
		delegateModule(moduleId: string): Promise<void>;
		approveTaskDone(taskId: string): Promise<void>;
		approveModuleDone(moduleId: string): Promise<void>;
		stop(taskId: string): Promise<void>;
		reviewFollowUp(moduleTitle: string, taskId: string): Promise<void>;
		restartGrill(): Promise<void>;
	}): void;
}

export class NexusAgentsUi implements INexusAgentsUi {
	declare readonly _serviceBrand: undefined;

	grillFolder: URI | undefined;
	readonly boardFolder = observableValue<URI | undefined>('nexusAgentsBoardFolder', undefined);

	private afterWrite: () => Promise<void> = async () => { };
	private onOpenFolder: () => Promise<void> = async () => { };
	private onShowBoard: () => Promise<void> = async () => { };
	private onStartNewProject: () => Promise<URI | undefined> = async () => undefined;
	private onCompleteNewProject: (folder: URI | undefined) => Promise<void> = async () => { };
	private onDelegate: (moduleTitle: string, taskId: string) => Promise<void> = async () => { };
	private onDelegateModule: (moduleId: string) => Promise<void> = async () => { };
	private onApproveTask: (taskId: string) => Promise<void> = async () => { };
	private onApproveModule: (moduleId: string) => Promise<void> = async () => { };
	private onStop: (taskId: string) => Promise<void> = async () => { };
	private onFollowUp: (moduleTitle: string, taskId: string) => Promise<void> = async () => { };
	private onRestart: () => Promise<void> = async () => { };

	bind(handlers: {
		onPlanWritten(): Promise<void>;
		openFolder(): Promise<void>;
		showBoard(): Promise<void>;
		startNewProject(): Promise<URI | undefined>;
		completeNewProject(folder: URI | undefined): Promise<void>;
		delegate(moduleTitle: string, taskId: string): Promise<void>;
		delegateModule(moduleId: string): Promise<void>;
		approveTaskDone(taskId: string): Promise<void>;
		approveModuleDone(moduleId: string): Promise<void>;
		stop(taskId: string): Promise<void>;
		reviewFollowUp(moduleTitle: string, taskId: string): Promise<void>;
		restartGrill(): Promise<void>;
	}): void {
		this.afterWrite = () => handlers.onPlanWritten();
		this.onOpenFolder = () => handlers.openFolder();
		this.onShowBoard = () => handlers.showBoard();
		this.onStartNewProject = () => handlers.startNewProject();
		this.onCompleteNewProject = folder => handlers.completeNewProject(folder);
		this.onDelegate = (moduleTitle, taskId) => handlers.delegate(moduleTitle, taskId);
		this.onDelegateModule = moduleId => handlers.delegateModule(moduleId);
		this.onApproveTask = taskId => handlers.approveTaskDone(taskId);
		this.onApproveModule = moduleId => handlers.approveModuleDone(moduleId);
		this.onStop = taskId => handlers.stop(taskId);
		this.onFollowUp = (moduleTitle, taskId) => handlers.reviewFollowUp(moduleTitle, taskId);
		this.onRestart = () => handlers.restartGrill();
	}

	setGrillFolder(folder: URI | undefined): void {
		this.grillFolder = folder;
	}

	setBoardFolder(folder: URI | undefined): void {
		this.boardFolder.set(folder, undefined);
	}

	onPlanWritten(): Promise<void> {
		return this.afterWrite();
	}

	openFolder(): Promise<void> {
		return this.onOpenFolder();
	}

	showBoard(): Promise<void> {
		return this.onShowBoard();
	}

	startNewProject(): Promise<URI | undefined> {
		return this.onStartNewProject();
	}

	completeNewProject(folder: URI | undefined): Promise<void> {
		return this.onCompleteNewProject(folder);
	}

	delegate(moduleTitle: string, taskId: string): Promise<void> {
		return this.onDelegate(moduleTitle, taskId);
	}

	delegateModule(moduleId: string): Promise<void> {
		return this.onDelegateModule(moduleId);
	}

	approveTaskDone(taskId: string): Promise<void> {
		return this.onApproveTask(taskId);
	}

	approveModuleDone(moduleId: string): Promise<void> {
		return this.onApproveModule(moduleId);
	}

	stop(taskId: string): Promise<void> {
		return this.onStop(taskId);
	}

	reviewFollowUp(moduleTitle: string, taskId: string): Promise<void> {
		return this.onFollowUp(moduleTitle, taskId);
	}

	restartGrill(): Promise<void> {
		return this.onRestart();
	}
}
