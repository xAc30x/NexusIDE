/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type View = 'active' | 'backlog' | 'done' | 'pulls'

export type Item = {
	number: number
	title: string
	body: string
	isBodyCut: boolean
	isOpen: boolean
	isDraft: boolean
	isPull: boolean
	labels: string[]
	author: string
	url: string
	createdAt: string
	updatedAt: string
}

/** The last list that loaded whole. `isCut`: GitHub holds more than we ask for. */
export type Snapshot = { items: Item[]; loadedAt: number; isCut: boolean }

export type Choice = { view: View; selected: number | null }

export type LoadState =
	| { kind: 'idle' }
	| { kind: 'loading' }
	| { kind: 'failed'; reason: string }

export type Move = 'backlog' | 'todo-agent' | 'todo-human' | 'in-progress' | 'in-review' | 'done'

export type Priority = 'high' | 'medium' | 'low' | 'none'

export type Change = { kind: 'status'; to: Move } | { kind: 'priority'; to: Priority }

/** The one edit under way or last refused. `number` is the issue it is about. */
export type EditState =
	| { kind: 'idle' }
	| { kind: 'confirming'; number: number }
	| { kind: 'saving'; number: number }
	| { kind: 'failed'; number: number; reason: string }

/** Which column a narrow window shows, and which page of the middle column. */
export type Position = { column: 'views' | 'items' | 'detail'; page: number }

declare module 'claude-code' {
	interface PluginState {
		'issue-board': {
			snapshot: Shaped<Snapshot | null>
			choice: Shaped<Choice>
			load: Shaped<LoadState>
			position: Shaped<Position>
			edit: Shaped<EditState>
		}
	}
}
