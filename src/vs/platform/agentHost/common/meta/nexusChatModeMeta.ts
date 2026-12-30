/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Session `_meta` key for the NexusIDE chat mode picker value that is not
 * already expressed as a Claude permission mode (Plan uses `permissionMode`).
 * Alternate hosts may ignore this key.
 */
export const NEXUS_CHAT_MODE_META_KEY = 'nexus.chatMode';

/** Builtin mode ids NexusIDE may persist on a session for host contributions. */
export type NexusPersistedChatMode = 'debug';

export function readNexusChatMode(source: { readonly _meta?: Record<string, unknown> } | undefined): NexusPersistedChatMode | undefined {
	const value = source?._meta?.[NEXUS_CHAT_MODE_META_KEY];
	return value === 'debug' ? 'debug' : undefined;
}

/**
 * Returns a metadata patch for Debug mode. Clearing uses an explicit
 * `undefined` value so callers that merge into existing `_meta` overwrite a
 * previous `'debug'` mark instead of leaving it untouched.
 */
export function withNexusChatMode(meta: Record<string, unknown> | undefined, mode: NexusPersistedChatMode | undefined): Record<string, unknown> {
	return {
		...(meta ?? {}),
		[NEXUS_CHAT_MODE_META_KEY]: mode,
	};
}
