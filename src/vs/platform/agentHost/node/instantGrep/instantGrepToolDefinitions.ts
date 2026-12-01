/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolDefinition } from '../../common/state/protocol/state.js';

/** Model-facing texts of the Grep and Glob tools, shared by Copilot, Claude and Codex. */
export const InstantGrepToolText = {
	grep: (globName: string) => `Search file contents with a regular expression in ripgrep syntax. Use ${globName} for file names.`,
	glob: (grepName: string) => `Find files by glob pattern. Use for file names and paths; use ${grepName} for contents.`,
	pattern: 'Regular expression to match, in ripgrep syntax. Lookaround and backreferences are supported.',
	include: 'Only search files matching this glob, relative to the working directory. A pattern without / also matches file names at any depth (*.ts); a leading ! excludes (!*.test.ts).',
	ignoreCase: 'Case-insensitive search.',
	globPattern: 'Glob pattern relative to the working directory, for example src/**/*.ts. A pattern without / also matches file names at any depth; a leading ! excludes.',
	grepPath: 'Directory or file to search. Defaults to the working directory.',
	globPath: 'Directory to search. Defaults to the working directory.',
} as const;

/** Codex dynamic tools. The handler is the Instant Grep service. */
export const instantGrepToolDefinitions: readonly ToolDefinition[] = [{
	name: 'grep',
	description: InstantGrepToolText.grep('glob'),
	inputSchema: {
		type: 'object',
		properties: {
			pattern: { type: 'string', description: InstantGrepToolText.pattern },
			path: { type: 'string', description: InstantGrepToolText.grepPath },
			glob: { type: 'string', description: InstantGrepToolText.include },
			'-i': { type: 'boolean', description: InstantGrepToolText.ignoreCase },
		},
		required: ['pattern'],
	},
}, {
	name: 'glob',
	description: InstantGrepToolText.glob('grep'),
	inputSchema: {
		type: 'object',
		properties: {
			pattern: { type: 'string', description: InstantGrepToolText.globPattern },
			path: { type: 'string', description: InstantGrepToolText.globPath },
		},
		required: ['pattern'],
	},
}];
