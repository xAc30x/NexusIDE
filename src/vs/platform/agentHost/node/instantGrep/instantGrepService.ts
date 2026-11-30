/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import type { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../instantiation/common/instantiation.js';
import { ILogService } from '../../../log/common/log.js';
import { IAgentConfigurationService } from '../agentConfigurationService.js';
import { AgentHostCodebaseIndexGlobalIgnoreConfigKey, AgentHostWorkspaceTrustConfigKey, InstantGrepIndexRepositoriesConfigKey, platformRootSchema } from '../../common/agentHostSchema.js';
import { isAgentHostWorkspaceTrusted } from '../../common/agentHostWorkspaceTrust.js';
import { isWorktreeUnderRepository } from '../../common/worktreePaths.js';
import { InstantGrepHost, instantGrepRequestFromRecord, type IInstantGrepResult } from './instantGrepHost.js';

export const IInstantGrepService = createDecorator<IInstantGrepService>('agentHostInstantGrepService');

/** The one Grep and Glob implementation that Copilot, Claude and Codex call. */
export interface IInstantGrepService {
	readonly _serviceBrand: undefined;

	/**
	 * Runs a Grep or Glob tool call over the local `roots` with the model's `args`. The index is used when Index
	 * Repositories for Instant Grep is on and every root is trusted; otherwise the direct scan answers.
	 */
	search(kind: 'grep' | 'glob', roots: readonly URI[], args: Record<string, unknown> | undefined, options?: IInstantGrepSearchOptions): Promise<IInstantGrepResult>;
}

export interface IInstantGrepSearchOptions {
	/** The repository of the session's worktree. A root that is a worktree under it inherits its trust. */
	readonly worktreeRepository?: URI;
}

export class InstantGrepService extends Disposable implements IInstantGrepService {

	declare readonly _serviceBrand: undefined;

	private readonly _host: InstantGrepHost;

	constructor(
		@IAgentConfigurationService private readonly _configurationService: IAgentConfigurationService,
		@ILogService logService: ILogService,
	) {
		super();
		this._host = this._register(new InstantGrepHost({
			globalIgnore: () => this._configurationService.getRootValue(platformRootSchema, AgentHostCodebaseIndexGlobalIgnoreConfigKey) ?? [],
			onError: (message, error) => logService.warn(message, error),
		}));
	}

	search(kind: 'grep' | 'glob', roots: readonly URI[], args: Record<string, unknown> | undefined, options?: IInstantGrepSearchOptions): Promise<IInstantGrepResult> {
		const fileRoots = roots.filter(root => root.scheme === Schemas.file);
		const enabled = this._configurationService.getRootValue(platformRootSchema, InstantGrepIndexRepositoriesConfigKey) !== false;
		const trust = this._configurationService.getRootValue(platformRootSchema, AgentHostWorkspaceTrustConfigKey);
		// One untrusted root keeps git and index writes out of the whole call.
		const repository = options?.worktreeRepository;
		const isTrusted = (root: URI) => isAgentHostWorkspaceTrusted(root, trust)
			|| (!!repository && isWorktreeUnderRepository(root, repository) && isAgentHostWorkspaceTrusted(repository, trust));
		const restricted = fileRoots.some(root => !isTrusted(root));
		return this._host.search(instantGrepRequestFromRecord(kind, fileRoots.map(root => root.fsPath), args, enabled, restricted));
	}
}
