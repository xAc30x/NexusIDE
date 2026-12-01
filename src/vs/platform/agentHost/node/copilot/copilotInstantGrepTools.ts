/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Tool, ToolResultObject } from '@microsoft/copilot-sdk';
import { getErrorMessage } from '../../../../base/common/errors.js';
import { URI } from '../../../../base/common/uri.js';
import type { IInstantGrepService } from '../instantGrep/instantGrepService.js';
import { InstantGrepToolText } from '../instantGrep/instantGrepToolDefinitions.js';

export interface ICopilotInstantGrepContext {
	roots(): readonly URI[];
	/** The repository of the session's worktree, whose trust the worktree inherits. */
	readonly worktreeRepository?: URI;
}

/**
 * Disk override for the runtime's built-in grep and glob. Virtual sessions
 * keep their own filesystem tools; this is the one Instant Grep path.
 */
export function createCopilotInstantGrepTools(instantGrep: IInstantGrepService, context: ICopilotInstantGrepContext): [grep: Tool<unknown>, glob: Tool<unknown>] {
	const run = async (kind: 'grep' | 'glob', args: Record<string, unknown>): Promise<ToolResultObject> => {
		try {
			const result = await instantGrep.search(kind, context.roots(), args, { worktreeRepository: context.worktreeRepository });
			return { resultType: 'success', textResultForLlm: result.text };
		} catch (error) {
			const message = getErrorMessage(error);
			return { resultType: 'failure', textResultForLlm: message, error: message };
		}
	};

	return [{
		name: 'grep',
		description: InstantGrepToolText.grep('glob'),
		parameters: {
			type: 'object',
			properties: {
				pattern: { type: 'string', description: InstantGrepToolText.pattern },
				paths: {
					anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
					description: 'Directories or files to search. Defaults to the working directory.',
				},
				glob: { type: 'string', description: InstantGrepToolText.include },
				'-i': { type: 'boolean', description: InstantGrepToolText.ignoreCase },
			},
			required: ['pattern'],
			additionalProperties: false,
		},
		overridesBuiltInTool: true,
		skipPermission: true,
		defer: 'auto',
		handler: (args: unknown) => run('grep', record(args)),
	}, {
		name: 'glob',
		description: InstantGrepToolText.glob('grep'),
		parameters: {
			type: 'object',
			properties: {
				pattern: { type: 'string', description: InstantGrepToolText.globPattern },
				paths: {
					anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
					description: 'Directories to search. Defaults to the working directory.',
				},
			},
			required: ['pattern'],
			additionalProperties: false,
		},
		overridesBuiltInTool: true,
		skipPermission: true,
		defer: 'auto',
		handler: (args: unknown) => run('glob', record(args)),
	}];
}

function record(args: unknown): Record<string, unknown> {
	return args && typeof args === 'object' ? args as Record<string, unknown> : {};
}
