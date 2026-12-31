/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Item, View } from '../types'

export const VIEWS: readonly { id: View; title: string }[] = [
	{ id: 'active', title: 'Active' },
	{ id: 'backlog', title: 'Backlog' },
	{ id: 'done', title: 'Done' },
	{ id: 'pulls', title: 'Pull Requests' },
]

export type Status =
	| 'In Progress' | 'Todo' | 'In Review' | 'Backlog' | 'Done' // issues
	| 'Open' | 'Draft' | 'Closed' // pull requests

// The order of the groups in each view.
const GROUPS: Record<View, readonly Status[]> = {
	active: ['In Progress', 'Todo', 'In Review'],
	backlog: ['Backlog'],
	done: ['Done'],
	pulls: ['Open', 'Draft'],
}

export function statusOf(item: Item): Status {
	if (item.isPull) {
		if (!item.isOpen) return 'Closed'
		return item.isDraft ? 'Draft' : 'Open'
	}
	if (!item.isOpen) return 'Done'
	// needs-triage wins over every other label: nobody has settled the issue yet.
	if (item.labels.includes('needs-triage')) return 'Backlog'
	// The furthest step wins, so a label left behind from an earlier one does no harm.
	if (item.labels.includes('in-review')) return 'In Review'
	if (item.labels.includes('in-progress')) return 'In Progress'
	if (item.labels.includes('ready-for-human') || item.labels.includes('ready-for-agent')) return 'Todo'
	return 'Backlog'
}

/** Who a Todo issue is ready for. An issue marked for both needs a human. */
export function workerOf(item: Item): 'Agent' | 'Human' | undefined {
	if (statusOf(item) !== 'Todo') return undefined
	return item.labels.includes('ready-for-human') ? 'Human' : 'Agent'
}

export type Group = { status: Status; items: Item[] }

/** The view's groups that hold anything, in order. */
export function groupsOf(items: readonly Item[], view: View): Group[] {
	return GROUPS[view]
		.map(status => ({ status, items: items.filter(item => statusOf(item) === status) }))
		.filter(group => group.items.length > 0)
}
