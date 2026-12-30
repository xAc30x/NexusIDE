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
	delegate(moduleTitle: string, taskId: string): Promise<void>;
	stop(taskId: string): Promise<void>;
	reviewFollowUp(moduleTitle: string, taskId: string): Promise<void>;
	restartGrill(): Promise<void>;
	bind(handlers: {
		onPlanWritten(): Promise<void>;
		delegate(moduleTitle: string, taskId: string): Promise<void>;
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
	private onDelegate: (moduleTitle: string, taskId: string) => Promise<void> = async () => { };
	private onStop: (taskId: string) => Promise<void> = async () => { };
	private onFollowUp: (moduleTitle: string, taskId: string) => Promise<void> = async () => { };
	private onRestart: () => Promise<void> = async () => { };

	bind(handlers: {
		onPlanWritten(): Promise<void>;
		delegate(moduleTitle: string, taskId: string): Promise<void>;
		stop(taskId: string): Promise<void>;
		reviewFollowUp(moduleTitle: string, taskId: string): Promise<void>;
		restartGrill(): Promise<void>;
	}): void {
		this.afterWrite = () => handlers.onPlanWritten();
		this.onDelegate = (moduleTitle, taskId) => handlers.delegate(moduleTitle, taskId);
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

	delegate(moduleTitle: string, taskId: string): Promise<void> {
		return this.onDelegate(moduleTitle, taskId);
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
