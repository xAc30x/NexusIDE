/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Stable keys for a row of context pills. Duplicate labels stay distinct by
 * occurrence, so two files with the same name still count as two pills.
 */
export function pillMotionKeys(labels: readonly string[]): string[] {
	const seen = new Map<string, number>();
	return labels.map(label => {
		const occurrence = seen.get(label) ?? 0;
		seen.set(label, occurrence + 1);
		return `${occurrence}:${label}`;
	});
}

/**
 * Which pills appeared or left since the last render. The first sight of a
 * container (`previous` is `undefined`) is a restore, not a user add, so
 * nothing animates.
 */
export function diffPillMotionKeys(previous: readonly string[] | undefined, current: readonly string[]): { added: readonly string[]; removed: readonly string[] } {
	if (previous === undefined) {
		return { added: [], removed: [] };
	}
	const previousSet = new Set(previous);
	const currentSet = new Set(current);
	return {
		added: current.filter(key => !previousSet.has(key)),
		removed: previous.filter(key => !currentSet.has(key)),
	};
}
