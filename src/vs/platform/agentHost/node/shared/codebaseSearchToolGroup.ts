/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { basename, relativePath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { SessionConfigKey } from '../../common/sessionConfigKeys.js';
import { isWorktreeUnderRepository } from '../../common/worktreePaths.js';
import type { AgentHostStateManager } from '../agentHostStateManager.js';
import type { CodebaseIndexFolderOutcome, IAgentHostCodebaseIndexService, ICodebaseSearchFolder, ICodebaseSearchHit } from '../codebaseIndex/codebaseIndexService.js';
import type { IServerToolGroup } from './agentServerToolHost.js';

export const CODEBASE_SEARCH_TOOL_NAME = 'codebase_search';

const DEFAULT_RESULTS = 10;
const MAX_RESULTS = 30;
/** The most lines of one result returned to the agent; it can read the rest of the file itself. */
const MAX_SNIPPET_LINES = 40;

export interface ICodebaseSearchToolAccessor {
	readonly index: IAgentHostCodebaseIndexService;
	/** The folders a chat works in; the chat's own subset when it has one, else the session's. */
	getFolders(session: URI, chat: URI | undefined): readonly ICodebaseSearchFolder[];
}

/**
 * The folders a chat works in, each with the folder whose trust applies: a worktree of an isolated session inherits
 * the trust of its repository, matching `resolveAgentHostSessionTrustFolders`.
 */
export function getCodebaseSearchFolders(stateManager: Pick<AgentHostStateManager, 'getSessionState' | 'getChatState'>, session: URI, chat: URI | undefined): ICodebaseSearchFolder[] {
	const sessionState = stateManager.getSessionState(session.toString());
	const directories = (chat && stateManager.getChatState(chat.toString())?.workingDirectories) ?? sessionState?.workingDirectories ?? [];
	const project = sessionState?.config?.values[SessionConfigKey.Isolation] === 'worktree' && sessionState.project?.uri ? URI.parse(sessionState.project.uri) : undefined;
	return directories.map(directory => {
		const folder = URI.parse(directory);
		return { folder, trustRoot: project && isWorktreeUnderRepository(folder, project) ? project : undefined };
	});
}

export function createCodebaseSearchToolGroup(accessor?: ICodebaseSearchToolAccessor): IServerToolGroup {
	return {
		definitions: [{
			name: CODEBASE_SEARCH_TOOL_NAME,
			title: 'Codebase Search',
			description: 'Search the code in the working folders by meaning rather than exact text: describe what you are looking for in words or name a symbol, such as "where are session working directories resolved" or "parseConfig". Returns the best-matching functions, classes and code regions with file paths, line ranges and current text. Use it to find where something is implemented before reading files; use grep or a text search tool instead for an exact string or regular expression. The index is local, skips ignored and generated files, and may still be building, which the result says.',
			inputSchema: {
				type: 'object',
				properties: {
					query: { type: 'string', description: 'What to find, in words or as a symbol name.' },
					path: { type: 'string', description: 'Optional folder, relative to a working folder, to search within, such as "src/server".' },
					maxResults: { type: 'number', description: `How many results to return, from 1 to ${MAX_RESULTS}. Defaults to ${DEFAULT_RESULTS}.` },
				},
				required: ['query'],
			},
			// Deferred like other server tools (AGENTS.md I9): tool search finds it by this description.
		}],
		isEnabled: () => accessor?.index.isEnabled() === true,
		isEnabledForSession: (_tool, session) => accessor?.getFolders(URI.parse(session), undefined).length !== 0,
		getDisplay: (_tool, args) => {
			const query = getQuery(args) ?? '';
			return {
				displayName: localize('codebaseSearch.name', "Codebase Search"),
				invocationMessage: localize('codebaseSearch.invocation', "Searching the codebase for \"{0}\"", query),
				pastTenseMessage: localize('codebaseSearch.complete', "Searched the codebase for \"{0}\"", query),
			};
		},
		execute: async (_stateManager, context, _tool, args) => {
			const query = getQuery(args);
			if (!accessor || !query) {
				throw new Error('codebase_search needs a non-empty "query" string.');
			}
			const record = args as { path?: unknown; maxResults?: unknown };
			const limit = typeof record.maxResults === 'number' ? Math.min(MAX_RESULTS, Math.max(1, Math.floor(record.maxResults))) : DEFAULT_RESULTS;
			const pathPrefix = typeof record.path === 'string' && record.path.trim() ? normalizePathPrefix(record.path) : undefined;
			const folders = accessor.getFolders(URI.parse(context.sessionUri), URI.parse(context.chatUri));
			const result = await accessor.index.search(folders, query, limit, pathPrefix);
			return formatSearchResult(query, result.hits, result.folders, folders.length > 1);
		},
	};
}

function getQuery(args: unknown): string | undefined {
	const query = args && typeof args === 'object' ? (args as { query?: unknown }).query : undefined;
	return typeof query === 'string' && query.trim() ? query.trim() : undefined;
}

function normalizePathPrefix(path: string): string {
	const normalized = path.trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '');
	return normalized ? normalized + '/' : '';
}

/** The result text: why a folder had no results, the index's progress, then each hit with the file's current lines. */
export async function formatSearchResult(query: string, hits: readonly ICodebaseSearchHit[], folders: ReadonlyArray<{ readonly folder: URI; readonly outcome: CodebaseIndexFolderOutcome }>, multiRoot: boolean): Promise<string> {
	const notes: string[] = [];
	for (const { folder, outcome } of folders) {
		const name = basename(folder);
		switch (outcome.kind) {
			case 'disabled':
				notes.push(`The codebase index is turned off (setting chat.agentHost.codebaseIndex.enabled), so ${name} was not searched.`);
				break;
			case 'untrusted':
				notes.push(`${name} is not a trusted folder, so it is not indexed. Ask the user to trust it to search it.`);
				break;
			case 'unsupported':
				notes.push(`${name} is not a local folder, so it is not indexed.`);
				break;
			case 'searched':
				if (outcome.status.indexing) {
					notes.push(`The index of ${name} is still building (${outcome.status.indexedFiles} of ${outcome.status.totalFiles} files), so results may be incomplete.`);
				}
				if (outcome.status.truncated) {
					notes.push(`${name} has more files than the index limit (${outcome.status.totalFiles}), so results are partial.`);
				}
				break;
		}
	}
	if (hits.length === 0) {
		return [...notes, `No results for "${query}". Try other words, or a text search for an exact string.`].join('\n');
	}
	const sections = [...notes, `${hits.length} results for "${query}":`];
	for (const hit of hits) {
		const file = URI.joinPath(hit.folder, hit.relativePath);
		const label = multiRoot ? `${basename(hit.folder)}/${hit.relativePath}` : relativePath(hit.folder, file) ?? hit.relativePath;
		const endLine = Math.min(hit.endLine, hit.startLine + MAX_SNIPPET_LINES - 1);
		const snippet = await readLines(file, hit.startLine, endLine);
		const more = endLine < hit.endLine ? `\n… ${hit.endLine - endLine} more lines` : '';
		const extension = hit.relativePath.slice(hit.relativePath.lastIndexOf('.') + 1);
		sections.push(`\n${label}:${hit.startLine}-${hit.endLine}${hit.symbol ? ` (${hit.symbol})` : ''}\n\`\`\`${extension}\n${snippet ?? '(the file can no longer be read)'}\n\`\`\`${more}`);
	}
	return sections.join('\n');
}

async function readLines(file: URI, startLine: number, endLine: number): Promise<string | undefined> {
	try {
		const content = await fs.promises.readFile(file.fsPath, 'utf8');
		return content.split(/\r\n|\r|\n/).slice(startLine - 1, endLine).join('\n');
	} catch {
		return undefined;
	}
}
