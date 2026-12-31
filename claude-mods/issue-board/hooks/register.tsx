/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Change, Choice, EditState, Item, LoadState, Position, Snapshot, View } from '../types'
import { fetchItems, saveChange } from './github'
import { groupsOf, moveOf, MOVES, PRIORITIES, priorityOf, statusOf, VIEWS, workerOf } from './groups'

const PANE = 'issue-board'
const TITLE = 'NexusIDE issues'
const NARROW_BELOW = 90
// Desktop scrolls the whole pane, not one column. Short pages keep the details in sight.
const PAGE_ITEMS = 15

const snapshot = atom({ plugin: 'issue-board', key: 'snapshot' } as const, null, { shape: 'snapshot-1' })
const choice = atom({ plugin: 'issue-board', key: 'choice' } as const, { view: 'active', selected: null }, { shape: 'choice-1' })
const load = atom({ plugin: 'issue-board', key: 'load' } as const, { kind: 'idle' }, { shape: 'load-1' })
const position = atom({ plugin: 'issue-board', key: 'position' } as const, { column: 'items', page: 0 }, { shape: 'position-1' })
const edit = atom({ plugin: 'issue-board', key: 'edit' } as const, { kind: 'idle' }, { shape: 'edit-1' })

// What outlives the session. Change the number when the stored shape changes.
const STORED_SNAPSHOT = 'snapshot-1'
const STORED_CHOICE = 'choice-1'

export const register: Register = on => {
	on('session.start', async ($, e, next) => {
		await $.command.register({
			name: 'board',
			description: 'Show the GitHub issues of NexusIDE on a board',
		})
		// A reload ends whatever edit was under way, so nothing would ever finish it.
		await update($, edit, (): EditState => ({ kind: 'idle' }))
		await restore($)

		return next(e)
	})

	on('command.run', { command: 'board' }, async $ => {
		const opened = await $.ui.open({ id: PANE, title: TITLE, placement: 'full' })
		// The pane is already up and says it is loading while this waits.
		await refresh($)

		return {
			text: opened.isPlaced ? 'Board opened.' : `The board cannot be shown here: ${opened.reason}`,
		}
	})

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const { Box, Button, Link, Select, Text } = $.ui.resolve(e)
		const held = await read($, snapshot)
		const { view, selected } = await read($, choice)
		const state = await read($, load)
		const { column, page } = await read($, position)
		const editing = await read($, edit)

		const items = held?.items ?? []
		const isNarrow = e.props.bodyColumns < NARROW_BELOW
		const groups = groupsOf(items, view)
		const listed = groups.flatMap(group => group.items)
		const pageCount = Math.max(1, Math.ceil(listed.length / PAGE_ITEMS))
		const shownPage = Math.min(page, pageCount - 1)
		const onPage = new Set(
			listed.slice(shownPage * PAGE_ITEMS, (shownPage + 1) * PAGE_ITEMS).map(item => item.number),
		)
		// From every item: an issue moved to another view stays open here.
		const picked = items.find(item => item.number === selected)
		const viewTitle = VIEWS.find(one => one.id === view)?.title ?? ''

		const header = (
			<Box flexDirection="column" gap="xs">
				<Box justifyContent="space-between" alignItems="center" gap={2}>
					<Text dimColor>
						{state.kind === 'loading' && 'Loading from GitHub… '}
						{held !== null && `${state.kind === 'idle' ? 'Loaded' : 'Old list, loaded'} ${timeOf(held.loadedAt)}`}
					</Text>
					<Button key="refresh" onPress={() => refresh($)}>Refresh</Button>
				</Box>
				{state.kind === 'failed' && (
					<Box key="error" justifyContent="space-between" alignItems="center" gap={2}>
						<Text color="error">{state.reason}</Text>
						<Button key="retry" variant="primary" onPress={() => refresh($)}>Retry</Button>
					</Box>
				)}
				{held?.isCut === true && (
					<Text color="warning">Only the newest {String(items.length)} issues and pull requests are shown.</Text>
				)}
			</Box>
		)

		const viewsColumn = (
			<Box key="views" flexDirection="column" gap="xs" width={isNarrow ? '100%' : 22} flexShrink={0}>
				{VIEWS.map(one => {
					const count = groupsOf(items, one.id).reduce((sum, group) => sum + group.items.length, 0)
					return (
						<Button key={`view-${one.id}`} plain onPress={() => openView($, one.id)}>
							<Text weight={one.id === view ? 'semibold' : 'regular'} color={one.id === view ? 'suggestion' : 'text'}>
								{one.title}
							</Text>
							<Text dimColor>{held === null ? '' : ` ${count}`}</Text>
						</Button>
					)
				})}
			</Box>
		)

		const itemsColumn = (
			<Box key="items" flexDirection="column" gap="xs" flexGrow={1} flexShrink={1} width={isNarrow ? '100%' : '40%'}>
				<Text size="heading" weight="semibold">{viewTitle}</Text>
				{listed.length === 0 && <Text dimColor>{emptyText(held, state)}</Text>}
				{groups
					.filter(group => group.items.some(item => onPage.has(item.number)))
					.map(group => (
						<Box key={`group-${group.status}`} flexDirection="column" gap="xs">
							<Text dimColor weight="semibold">{group.status} {String(group.items.length)}</Text>
							{group.items
								.filter(item => onPage.has(item.number))
								.map(item => (
									<Button key={`item-${item.number}`} plain onPress={() => openItem($, item.number)}>
										<Text dimColor>#{String(item.number)} </Text>
										<Text
											weight={item.number === selected ? 'semibold' : 'regular'}
											color={item.number === selected ? 'suggestion' : 'text'}
										>
											{item.title}
										</Text>
										{tagsOf(item).map(tag => <Text key={tag} dimColor> · {tag}</Text>)}
									</Button>
								))}
						</Box>
					))}
				{pageCount > 1 && (
					<Box key="pages" gap={1} alignItems="center">
						{shownPage > 0 && <Button key="previous" onPress={() => openPage($, shownPage - 1)}>Previous</Button>}
						<Text dimColor>Page {String(shownPage + 1)} of {String(pageCount)}</Text>
						{shownPage < pageCount - 1 && <Button key="next" onPress={() => openPage($, shownPage + 1)}>Next</Button>}
					</Box>
				)}
			</Box>
		)

		const editRow = (item: Item) => {
			const own = editing.kind !== 'idle' && editing.number === item.number ? editing : undefined
			if (own?.kind === 'saving') return <Box key="saving"><Text dimColor>Saving to GitHub…</Text></Box>
			if (own?.kind === 'confirming') {
				return (
					<Box key="confirm" flexDirection="column" gap="xs">
						<Text>Mark #{String(item.number)} as Done? This closes the issue on GitHub.</Text>
						<Box gap={1}>
							<Button key="confirm-done" variant="primary" onPress={() => save($, item.number, { kind: 'status', to: 'done' })}>Close Issue</Button>
							<Button key="cancel-done" onPress={() => endEdit($)}>Cancel</Button>
						</Box>
					</Box>
				)
			}
			return (
				<Box key="edit" flexDirection="column" gap="xs">
					<Select key="status" label="Status" options={MOVES} value={moveOf(item)} onSelect={value => pickStatus($, item, value)} />
					<Select key="priority" label="Priority" options={PRIORITIES} value={priorityOf(item)} onSelect={value => pickPriority($, item, value)} />
					{own?.kind === 'failed' && <Box key="edit-error"><Text color="error">{own.reason}</Text></Box>}
				</Box>
			)
		}

		const detailColumn = (
			<Box key="detail" flexDirection="column" gap="sm" width={isNarrow ? '100%' : '40%'} flexShrink={0}>
				{picked === undefined ? (
					<Text dimColor>Pick an item to see its details.</Text>
				) : (
					<Box flexDirection="column" gap="sm">
						<Text size="heading" weight="semibold">{picked.title}</Text>
						<Text dimColor>{factsOf(picked)}</Text>
						{!picked.isPull && editRow(picked)}
						{picked.labels.length > 0 && <Text dimColor>Labels: {picked.labels.join(', ')}</Text>}
						<Link href={picked.url}>Open on GitHub</Link>
						<Text>{picked.body.trim() === '' ? 'No description.' : picked.body}</Text>
						{picked.isBodyCut && <Text dimColor>The text is longer. Open it on GitHub to read the rest.</Text>}
					</Box>
				)}
			</Box>
		)

		if (!isNarrow) {
			return (
				<Box flexDirection="column" gap="md">
					{header}
					<Box gap={3} alignItems="flex-start">
						{viewsColumn}
						{itemsColumn}
						{detailColumn}
					</Box>
				</Box>
			)
		}

		return (
			<Box flexDirection="column" gap="md">
				{header}
				{column === 'items' && (
					<Box><Button key="back" onPress={() => showColumn($, 'views')}>Back to Views</Button></Box>
				)}
				{column === 'detail' && (
					<Box><Button key="back" onPress={() => showColumn($, 'items')}>Back to List</Button></Box>
				)}
				{column === 'views' && viewsColumn}
				{column === 'items' && itemsColumn}
				{column === 'detail' && detailColumn}
			</Box>
		)
	})
}

let running: Promise<void> | undefined

/** One load at a time: a second Refresh joins the one under way. */
function refresh($: EngineInterface): Promise<void> {
	running ??= inTurn(() => loadItems($)).finally(() => {
		running = undefined
	})
	return running
}

let last: Promise<unknown> = Promise.resolve()

/** Loads and saves take turns, so a list read before a save never hides it. */
function inTurn(work: () => Promise<void>): Promise<void> {
	const turn = last.then(work)
	last = turn.catch(() => undefined)
	return turn
}

let isSaving = false

/** One save at a time: a second press while one is under way does nothing. */
async function save($: EngineInterface, number: number, change: Change): Promise<void> {
	if (isSaving) return
	isSaving = true
	try {
		await update($, edit, (): EditState => ({ kind: 'saving', number }))
		await inTurn(() => saveItem($, number, change))
	} finally {
		isSaving = false
	}
}

async function saveItem($: EngineInterface, number: number, change: Change): Promise<void> {
	const result = await saveChange((argv, init) => $.process.run(argv, init), number, change)
	if (!result.isSaved) {
		await update($, edit, (): EditState => ({ kind: 'failed', number, reason: result.reason }))
		return
	}

	await update($, snapshot, now => now && {
		...now,
		items: now.items.map(item => (item.number === number ? result.item : item)),
	})
	await endEdit($)
	const held = await read($, snapshot)
	if (held !== null) await keep($, STORED_SNAPSHOT, held)
}

async function endEdit($: EngineInterface): Promise<void> {
	await update($, edit, (): EditState => ({ kind: 'idle' }))
}

async function pickStatus($: EngineInterface, item: Item, value: string): Promise<void> {
	const move = MOVES.find(one => one.value === value)?.value
	if (isSaving || move === undefined || move === moveOf(item)) return
	if (move === 'done') {
		await update($, edit, (): EditState => ({ kind: 'confirming', number: item.number }))
		return
	}
	await save($, item.number, { kind: 'status', to: move })
}

async function pickPriority($: EngineInterface, item: Item, value: string): Promise<void> {
	const priority = PRIORITIES.find(one => one.value === value)?.value
	if (priority === undefined || priority === priorityOf(item)) return
	await save($, item.number, { kind: 'priority', to: priority })
}

async function loadItems($: EngineInterface): Promise<void> {
	await update($, load, (): LoadState => ({ kind: 'loading' }))
	const result = await fetchItems(argv => $.process.run(argv))
	if (!result.isLoaded) {
		await update($, load, (): LoadState => ({ kind: 'failed', reason: result.reason }))
		return
	}

	const fresh: Snapshot = { items: result.items, isCut: result.isCut, loadedAt: await $.clock.now() }
	await update($, snapshot, () => fresh)
	await update($, load, (): LoadState => ({ kind: 'idle' }))
	await keep($, STORED_SNAPSHOT, fresh)
}

/** Brings back what an earlier session kept; a reload keeps what is on screen. */
async function restore($: EngineInterface): Promise<void> {
	if ((await read($, snapshot)) !== null) return
	const storedChoice = (await $.store.get(STORED_CHOICE)) as Choice | undefined
	if (storedChoice !== undefined) await update($, choice, () => storedChoice)
	const storedSnapshot = (await $.store.get(STORED_SNAPSHOT)) as Snapshot | undefined
	if (storedSnapshot !== undefined) await update($, snapshot, () => storedSnapshot)
}

/** The board works without the kept copy, so a failed write goes to the log. */
async function keep($: EngineInterface, key: string, value: Snapshot | Choice): Promise<void> {
	try {
		await $.store.set(key, value)
	} catch (error) {
		$.ui.log(`could not keep ${key}: ${String(error)}`, { to: 'debug' })
	}
}

async function openView($: EngineInterface, view: View): Promise<void> {
	await update($, choice, () => ({ view, selected: null }))
	await update($, position, (): Position => ({ column: 'items', page: 0 }))
	await keep($, STORED_CHOICE, await read($, choice))
}

async function openItem($: EngineInterface, selected: number): Promise<void> {
	await update($, choice, now => ({ ...now, selected }))
	await showColumn($, 'detail')
	await keep($, STORED_CHOICE, await read($, choice))
}

async function openPage($: EngineInterface, page: number): Promise<void> {
	await update($, position, now => ({ ...now, page }))
}

async function showColumn($: EngineInterface, column: Position['column']): Promise<void> {
	await update($, position, now => ({ ...now, column }))
}

function emptyText(held: Snapshot | null, state: LoadState): string {
	if (held !== null) return 'Nothing here.'
	return state.kind === 'failed' ? 'No list has been loaded yet.' : 'Loading…'
}

/** What a row says after its title. */
function tagsOf(item: Item): string[] {
	if (item.isPull) return []
	const priority = priorityOf(item)
	const label = PRIORITIES.find(one => one.value === priority)?.label
	return [workerOf(item), priority === 'none' ? undefined : label].filter(tag => tag !== undefined)
}

function factsOf(item: Item): string {
	return [
		`#${item.number}`,
		statusOf(item),
		`by ${item.author}`,
		`opened ${item.createdAt.slice(0, 10)}`,
		`updated ${item.updatedAt.slice(0, 10)}`,
	].join(' · ')
}

function timeOf(ms: number): string {
	return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}
