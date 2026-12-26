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

/** Which column a narrow window shows, and which page of the middle column. */
export type Position = { column: 'views' | 'items' | 'detail'; page: number }

declare module 'claude-code' {
	interface PluginState {
		'issue-board': {
			snapshot: Shaped<Snapshot | null>
			choice: Shaped<Choice>
			load: Shaped<LoadState>
			position: Shaped<Position>
		}
	}
}
