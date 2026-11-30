/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import type { IClaudeAgentSdkService } from './claudeAgentSdkService.js';
import { jsonSchemaToZodRawShape } from './clientTools/claudeJsonSchemaToZod.js';
import type { URI } from '../../../../base/common/uri.js';
import type { IInstantGrepService } from '../instantGrep/instantGrepService.js';
import { InstantGrepToolText } from '../instantGrep/instantGrepToolDefinitions.js';

/** In-process MCP server that replaces the Claude SDK's built-in Grep and Glob. */
export const CLAUDE_INSTANT_GREP_MCP_SERVER_NAME = 'instant_grep';

export function claudeInstantGrepAllowList(): string[] {
	return ['Grep', 'Glob'].map(name => `mcp__${CLAUDE_INSTANT_GREP_MCP_SERVER_NAME}__${name}`);
}

const grepSchema = {
	type: 'object' as const,
	properties: {
		pattern: { type: 'string', description: InstantGrepToolText.pattern },
		path: { type: 'string', description: InstantGrepToolText.grepPath },
		glob: { type: 'string', description: InstantGrepToolText.include },
		'-i': { type: 'boolean', description: InstantGrepToolText.ignoreCase },
	},
	required: ['pattern'],
};

const globSchema = {
	type: 'object' as const,
	properties: {
		pattern: { type: 'string', description: InstantGrepToolText.globPattern },
		path: { type: 'string', description: InstantGrepToolText.globPath },
	},
	required: ['pattern'],
};

/**
 * Claude-only bridge onto the Agent Host grep implementation. The SDK builtins
 * are disallowed, so this server is the search the model calls.
 */
export async function buildClaudeInstantGrepMcpServer(
	sdk: IClaudeAgentSdkService,
	instantGrep: IInstantGrepService,
	roots: () => readonly URI[],
): Promise<McpSdkServerConfigWithInstance> {
	const call = async (kind: 'grep' | 'glob', args: Record<string, unknown>) => {
		const result = await instantGrep.search(kind, roots(), args);
		return { content: [{ type: 'text' as const, text: result.text }] };
	};
	const tools = await Promise.all([
		sdk.tool('Grep', InstantGrepToolText.grep('Glob'), jsonSchemaToZodRawShape(grepSchema), async args => call('grep', args as Record<string, unknown>)),
		sdk.tool('Glob', InstantGrepToolText.glob('Grep'), jsonSchemaToZodRawShape(globSchema), async args => call('glob', args as Record<string, unknown>)),
	]);
	return sdk.createSdkMcpServer({ name: CLAUDE_INSTANT_GREP_MCP_SERVER_NAME, tools });
}
