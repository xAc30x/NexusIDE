/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Change, Item, Move, Priority, View } from '../types'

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

export const MOVES: readonly { value: Move; label: string }[] = [
	{ value: 'backlog', label: 'Backlog' },
	{ value: 'todo-agent', label: 'Todo (Agent)' },
	{ value: 'todo-human', label: 'Todo (Human)' },
	{ value: 'in-progress', label: 'In Progress' },
	{ value: 'in-review', label: 'In Review' },
	{ value: 'done', label: 'Done' },
]

export const PRIORITIES: readonly { value: Priority; label: string }[] = [
	{ value: 'high', label: 'High' },
	{ value: 'medium', label: 'Medium' },
	{ value: 'low', label: 'Low' },
	{ value: 'none', label: 'None' },
]

const STATUS_LABELS = ['needs-triage', 'ready-for-agent', 'ready-for-human', 'in-progress', 'in-review']
const PRIORITY_LABELS = ['priority-high', 'priority-medium', 'priority-low']

// Backlog is the absence of a status label. Done closes the issue instead.
const LABEL_OF_MOVE: Record<Exclude<Move, 'done'>, string | undefined> = {
	'backlog': undefined,
	'todo-agent': 'ready-for-agent',
	'todo-human': 'ready-for-human',
	'in-progress': 'in-progress',
	'in-review': 'in-review',
}

export function moveOf(item: Item): Move {
	switch (statusOf(item)) {
		case 'Done': return 'done'
		case 'In Review': return 'in-review'
		case 'In Progress': return 'in-progress'
		case 'Todo': return workerOf(item) === 'Human' ? 'todo-human' : 'todo-agent'
		default: return 'backlog'
	}
}

/** The highest priority label wins. */
export function priorityOf(item: Item): Priority {
	return PRIORITIES.find(one => item.labels.includes(`priority-${one.value}`))?.value ?? 'none'
}

/** What GitHub is asked to set on an issue. A field left out stays as it is. */
export type Patch = { state?: 'open' | 'closed'; state_reason?: 'completed' | 'reopened'; labels?: string[] }

/** The request that makes the change, or undefined when the issue is already so. */
export function patchFor(item: Item, change: Change): Patch | undefined {
	if (change.kind === 'priority') {
		if (priorityOf(item) === change.to) return undefined
		return { labels: swap(item.labels, PRIORITY_LABELS, change.to === 'none' ? undefined : `priority-${change.to}`) }
	}
	if (moveOf(item) === change.to) return undefined
	if (change.to === 'done') return { state: 'closed', state_reason: 'completed' }

	const labels = swap(item.labels, STATUS_LABELS, LABEL_OF_MOVE[change.to])
	return item.isOpen ? { labels } : { state: 'open', state_reason: 'reopened', labels }
}

/** Takes out the labels of one family and puts in the wanted one. Others stay. */
function swap(labels: readonly string[], family: readonly string[], wanted: string | undefined): string[] {
	const others = labels.filter(label => !family.includes(label))
	return wanted === undefined ? others : [...others, wanted]
}

function byPriority(a: Item, b: Item): number {
	const rank = (item: Item) => PRIORITIES.findIndex(one => one.value === priorityOf(item))
	return rank(a) - rank(b)
}

/** The view's groups that hold anything, in order. Issues go by priority, then newest first. */
export function groupsOf(items: readonly Item[], view: View): Group[] {
	return GROUPS[view]
		.map(status => ({ status, items: items.filter(item => statusOf(item) === status) }))
		.map(group => (view === 'pulls' ? group : { ...group, items: group.items.sort(byPriority) }))
		.filter(group => group.items.length > 0)
}
