/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Item } from '../types'
import { fetchItems } from '../hooks/github'
import { groupsOf, statusOf, workerOf } from '../hooks/groups'

const NOW = Date.UTC(2026, 11, 25, 14, 3)
const SURFACES = ['desktop', 'terminal', 'vscode', 'mobile'] as const

function item(number: number, more: Partial<Item> = {}): Item {
	return {
		number, title: `Title ${number}`, body: `Body ${number}`, isBodyCut: false,
		isOpen: true, isDraft: false, isPull: false, labels: [], author: 'ana',
		url: `https://github.com/xAc30x/NexusIDE/issues/${number}`,
		createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
		...more,
	}
}

const ITEMS = [
	item(1),
	item(2, { labels: ['needs-triage'] }),
	item(3, { labels: ['ready-for-agent'] }),
	item(4, { labels: ['ready-for-human'] }),
	item(5, { isOpen: false }),
	item(6, { isPull: true }),
	item(7, { isPull: true, isDraft: true }),
	item(8, { isPull: true, isOpen: false }),
	item(9, { labels: ['ready-for-agent', 'in-progress'] }),
	item(10, { labels: ['ready-for-agent', 'in-review'] }),
]

function pane(bodyColumns: number, placement: 'full' | 'dock' = 'full') {
	return {
		plugin: 'issue-board', component: 'Pane', requestId: 'issue-board',
		props: {
			title: 'NexusIDE issues', isFocused: true, bodyColumns, placement,
			scroll: { offset: 0, bodyRows: 40 }, view: {},
		},
	} as const
}

type Answer = { exitCode: number; stdout: string; stderr: string }
const ok = (items: Item[]): Answer => ({ exitCode: 0, stdout: JSON.stringify(items), stderr: '' })
const bad = (stderr: string, exitCode = 1): Answer => ({ exitCode, stdout: '', stderr })

/** Stands for the engine beneath the mod. `github.answer` is what gh says next. */
function engine(on: On, answer: Answer, stored: Record<string, unknown> = {}) {
	const github = { answer, calls: [] as (readonly string[])[], placement: undefined as string | undefined, gate: undefined as Promise<void> | undefined }
	mock.clock(on, { now: NOW })
	mock.store(on, stored)
	on('command.register', () => ({ value: { command: 'board' } }))
	on('session.start', (_, e) => ({ cwd: e.cwd }))
	on('ui.open', (_, e) => {
		github.placement = e.placement
		return { value: { isPlaced: true } }
	})
	on('process.run', async (_, e) => {
		github.calls.push(e.argv)
		await github.gate
		return { value: { ...github.answer, isStdoutTruncated: false, isStderrTruncated: false } }
	})
	return github
}

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const BOARD = {
	command: 'board', args: '', origin: { kind: 'composer' },
	presentation: { isFullscreen: true, columns: 160 },
} as const

test('each issue gets the agreed status', () => {
	expect(ITEMS.map(statusOf)).toEqual([
		'Backlog', 'Backlog', 'Todo', 'Todo', 'Done', 'Open', 'Draft', 'Closed', 'In Progress', 'In Review',
	])
	expect(statusOf(item(9, { labels: ['bug', 'needs-info'] }))).toBe('Backlog')
	expect(statusOf(item(9, { labels: ['needs-triage', 'ready-for-agent'] }))).toBe('Backlog')
	expect(statusOf(item(9, { isOpen: false, labels: ['ready-for-agent'] }))).toBe('Done')
	expect(statusOf(item(9, { labels: ['needs-triage', 'in-progress'] }))).toBe('Backlog')
	expect(statusOf(item(9, { labels: ['in-progress', 'in-review'] }))).toBe('In Review')
	expect(statusOf(item(9, { isOpen: false, labels: ['in-review'] }))).toBe('Done')
})

test('a Todo issue says who it is ready for', () => {
	expect(workerOf(item(9, { labels: ['ready-for-agent'] }))).toBe('Agent')
	expect(workerOf(item(9, { labels: ['ready-for-human'] }))).toBe('Human')
	expect(workerOf(item(9, { labels: ['ready-for-agent', 'ready-for-human'] }))).toBe('Human')
	expect(workerOf(item(9, { labels: ['ready-for-agent', 'in-progress'] }))).toBeUndefined()
	expect(workerOf(item(9))).toBeUndefined()
})

test('each view groups its own items', () => {
	const seen = (view: 'active' | 'backlog' | 'done' | 'pulls') =>
		groupsOf(ITEMS, view).map(group => [group.status, group.items.map(one => one.number)])
	expect(seen('active')).toEqual([['In Progress', [9]], ['Todo', [3, 4]], ['In Review', [10]]])
	expect(seen('backlog')).toEqual([['Backlog', [1, 2]]])
	expect(seen('done')).toEqual([['Done', [5]]])
	expect(seen('pulls')).toEqual([['Open', [6]], ['Draft', [7]]])
})

test('/board fills the window, loads, and shows a picked item', async ($, on) => {
	const github = engine(on, ok(ITEMS))
	await $.session.start(START)
	await $.command.run(BOARD)
	expect(github.placement).toBe('full')
	expect(github.calls).toHaveLength(1)

	for (const surface of SURFACES) {
		const ui = await $.ui.mount({ ...pane(160), surface })
		await ui.press({ key: 'view-active' })
		expect((await ui.find({ key: 'group-Todo' }))?.text).toContain('Title 3')
		expect((await ui.find({ key: 'item-3' }))?.text).toContain('Agent')
		expect((await ui.find({ key: 'item-4' }))?.text).toContain('Human')
		expect((await ui.find({ key: 'group-In Progress' }))?.text).toContain('Title 9')
		expect((await ui.find({ key: 'group-In Review' }))?.text).toContain('Title 10')
		await ui.press({ key: 'item-3' })
		expect((await ui.find({ key: 'detail' }))?.text).toContain('Body 3')
		expect(await ui.find({ type: 'Link', text: /Open on GitHub/ })).toBeDefined()
		await ui.press({ key: 'view-pulls' })
		expect((await ui.find({ key: 'group-Draft' }))?.text).toContain('Title 7')
		await ui.unmount()
	}
})

test('an empty repository says so', async ($, on) => {
	engine(on, ok([]))
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	expect(await ui.find({ type: 'Text', text: 'Nothing here.' })).toBeDefined()
	expect(await ui.find({ key: 'retry' })).toBeUndefined()
	await ui.unmount()
})

test('a failed load gives the reason and Retry, and Retry recovers', async ($, on) => {
	const github = engine(on, bad('To get started with GitHub CLI, please run: gh auth login', 4))
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	expect((await ui.find({ key: 'error' }))?.text).toContain('Not signed in to GitHub')
	expect(await ui.find({ type: 'Text', text: 'No list has been loaded yet.' })).toBeDefined()

	github.answer = ok(ITEMS)
	await ui.press({ key: 'retry' })
	expect(await ui.find({ key: 'error' })).toBeUndefined()
	expect(await ui.find({ key: 'item-3' })).toBeDefined()
	await ui.unmount()
})

test('a failed Refresh keeps the last list, marked old', async ($, on) => {
	const github = engine(on, ok(ITEMS))
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	expect(await ui.find({ type: 'Text', text: /^Loaded 2026-12-25 14:03 UTC/ })).toBeDefined()

	github.answer = bad('error connecting to api.github.com')
	await ui.press({ key: 'refresh' })
	expect((await ui.find({ key: 'error' }))?.text).toContain('could not be reached')
	expect(await ui.find({ type: 'Text', text: /Old list, loaded 2026-12-25 14:03 UTC/ })).toBeDefined()
	expect(await ui.find({ key: 'item-3' })).toBeDefined()
	await ui.unmount()
})

test('while loading the board says so, and a second Refresh asks nothing more', async ($, on) => {
	const github = engine(on, ok(ITEMS))
	let release = () => {}
	github.gate = new Promise(resolve => { release = resolve })
	await $.session.start(START)
	const command = $.command.run(BOARD)
	while (github.calls.length === 0) await Promise.resolve()
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	expect(await ui.find({ type: 'Text', text: /Loading from GitHub/ })).toBeDefined()
	const second = ui.press({ key: 'refresh' })
	release()
	await Promise.all([command, second])
	expect(github.calls).toHaveLength(1)
	expect(await ui.find({ key: 'item-3' })).toBeDefined()
	await ui.unmount()
})

test('a new session brings back the kept list, view and item', async ($, on) => {
	engine(on, bad('gh: Bad credentials (HTTP 401)'), {
		'snapshot-1': { items: ITEMS, loadedAt: NOW, isCut: false },
		'choice-1': { view: 'backlog', selected: 2 },
	})
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	expect(await ui.find({ type: 'Text', text: /Old list/ })).toBeDefined()
	expect((await ui.find({ key: 'detail' }))?.text).toContain('Body 2')
	await ui.unmount()
})

test('a narrow window shows one column at a time', async ($, on) => {
	engine(on, ok(ITEMS))
	await $.session.start(START)
	await $.command.run(BOARD)
	for (const surface of SURFACES) {
		const ui = await $.ui.mount({ ...pane(50, 'dock'), surface })
		const columns = async () => {
			const shown: string[] = []
			for (const key of ['views', 'items', 'detail']) {
				if ((await ui.find({ key })) !== undefined) shown.push(key)
			}
			return shown
		}
		expect(await columns()).toEqual(['items'])
		await ui.press({ key: 'item-3' })
		expect(await columns()).toEqual(['detail'])
		await ui.press({ key: 'back' })
		await ui.press({ key: 'back' })
		expect(await columns()).toEqual(['views'])
		await ui.press({ key: 'view-active' })
		expect(await columns()).toEqual(['items'])

		await ui.redraw(pane(160).props)
		expect(await columns()).toEqual(['views', 'items', 'detail'])
		await ui.unmount()
	}
})

test('a long list is split into pages', async ($, on) => {
	engine(on, ok(Array.from({ length: 20 }, (_, i) => item(100 + i))))
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	await ui.press({ key: 'view-backlog' })
	expect(await ui.find({ key: 'item-114' })).toBeDefined()
	expect(await ui.find({ key: 'item-115' })).toBeUndefined()
	await ui.press({ key: 'next' })
	expect(await ui.find({ key: 'item-115' })).toBeDefined()
	expect(await ui.find({ key: 'next' })).toBeUndefined()
	await ui.unmount()
})

test('loading reads page after page, drops repeats, and only sends GETs', async () => {
	const calls: (readonly string[])[] = []
	const first = Array.from({ length: 100 }, (_, i) => item(200 - i))
	const result = await fetchItems(async argv => {
		calls.push(argv)
		return ok(calls.length === 1 ? first : [item(101), item(100)])
	})
	expect(result.isLoaded && result.items.length).toBe(101)
	expect(result.isLoaded && result.isCut).toBe(false)
	expect(calls).toHaveLength(2)
	for (const argv of calls) expect(argv.slice(0, 4)).toEqual(['gh', 'api', '--method', 'GET'])
})

test('a very large repository is marked as cut', async () => {
	let page = 0
	const result = await fetchItems(async () => {
		page++
		return ok(Array.from({ length: 100 }, (_, i) => item(page * 100 + i)))
	})
	expect(result.isLoaded && result.isCut).toBe(true)
})

test('each GitHub failure has a plain reason', async () => {
	const reason = async (answer: Answer) => {
		const result = await fetchItems(async () => answer)
		return result.isLoaded ? '' : result.reason
	}
	expect(await reason(bad('gh: Bad credentials (HTTP 401)'))).toContain('Not signed in')
	expect(await reason(bad('gh: API rate limit exceeded (HTTP 403)'))).toContain('limiting')
	expect(await reason(bad('gh: Not Found (HTTP 404)'))).toContain('cannot read')
	expect(await reason(bad('gh: Server Error (HTTP 502)'))).toContain('HTTP 502')
	expect(await reason({ exitCode: 0, stdout: '<html>', stderr: '' })).toContain('could not read')
	const missing = await fetchItems(async () => { throw new Error('ENOENT') })
	expect(missing.isLoaded ? '' : missing.reason).toContain('did not start')
})

test('issue text stays text: markup is shown as written, control codes go', async ($, on) => {
	engine(on, ok([item(3, { labels: ['ready-for-agent'], body: '# Hi\r\n<Button>\u001b[31mred' })]))
	await $.session.start(START)
	await $.command.run(BOARD)
	const ui = await $.ui.mount({ ...pane(160), surface: 'desktop' })
	await ui.press({ key: 'item-3' })
	expect(await ui.find({ type: 'Text', text: '# Hi\n<Button>[31mred' })).toBeDefined()
	expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
	await ui.unmount()
})
