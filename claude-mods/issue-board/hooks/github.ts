/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Change, Item } from '../types'
import { patchFor } from './groups'

const REPO = 'xAc30x/NexusIDE'
const PAGE_SIZE = 100
const MAX_PAGES = 5
const BODY_LIMIT = 4000

// Runs inside gh, so long issue texts are cut before they reach the mod.
const ITEM = `{
	number, title, url: .html_url,
	body: ((.body // "")[0:${BODY_LIMIT}]),
	isBodyCut: ((.body // "") | length > ${BODY_LIMIT}),
	isOpen: (.state == "open"),
	isDraft: (.draft == true),
	isPull: has("pull_request"),
	labels: [.labels[].name],
	author: (.user.login // "unknown"),
	createdAt: .created_at, updatedAt: .updated_at
}`

type RunResult = { exitCode: number; stdout: string; stderr: string }
export type Run = (argv: readonly string[], init?: { stdin: string }) => Promise<RunResult>

export type FetchResult =
	| { isLoaded: true; items: Item[]; isCut: boolean }
	| { isLoaded: false; reason: string }

export type SaveResult =
	| { isSaved: true; item: Item }
	| { isSaved: false; reason: string }

/** Reads every issue and pull request, newest first. Only ever sends GETs. */
export async function fetchItems(run: Run): Promise<FetchResult> {
	// Keyed by number: an issue opened between two pages shifts one onto both.
	const items = new Map<number, Item>()

	for (let page = 1; page <= MAX_PAGES; page++) {
		let result: RunResult
		try {
			result = await run([
				'gh', 'api', '--method', 'GET',
				`repos/${REPO}/issues?state=all&per_page=${PAGE_SIZE}&page=${page}`,
				'--jq', `[.[] | ${ITEM}]`,
			])
		} catch (error) {
			return {
				isLoaded: false,
				reason: noAnswer(error),
			}
		}
		if (result.exitCode !== 0) {
			return { isLoaded: false, reason: explain(result, 'read') }
		}

		const found = parse(result.stdout)
		if (found === undefined) {
			return { isLoaded: false, reason: 'GitHub sent an answer the board could not read.' }
		}
		for (const item of found) items.set(item.number, item)
		if (found.length < PAGE_SIZE) {
			return { isLoaded: true, items: [...items.values()], isCut: false }
		}
	}

	return { isLoaded: true, items: [...items.values()], isCut: true }
}

/**
 * Makes one change to one issue. Reads the issue first, so labels that were
 * added since the board loaded are kept.
 */
export async function saveChange(run: Run, number: number, change: Change): Promise<SaveResult> {
	const path = `repos/${REPO}/issues/${number}`

	let found: RunResult
	try {
		found = await run(['gh', 'api', '--method', 'GET', path, '--jq', ITEM])
	} catch (error) {
		return { isSaved: false, reason: `Nothing was changed. ${noAnswer(error)}` }
	}
	if (found.exitCode !== 0) {
		return { isSaved: false, reason: `Nothing was changed. ${explain(found, 'read')}` }
	}
	const now = parseItem(found.stdout)
	if (now === undefined || now.number !== number || now.isPull) {
		return { isSaved: false, reason: `Nothing was changed. GitHub did not answer with issue #${number}.` }
	}

	const patch = patchFor(now, change)
	if (patch === undefined) return { isSaved: true, item: clean(now) }

	let sent: RunResult
	try {
		sent = await run(
			['gh', 'api', '--method', 'PATCH', path, '--input', '-', '--jq', ITEM],
			{ stdin: JSON.stringify(patch) },
		)
	} catch (error) {
		return { isSaved: false, reason: `The change may not have been saved. Press Refresh to check. ${noAnswer(error)}` }
	}
	if (sent.exitCode !== 0) {
		return { isSaved: false, reason: explain(sent, 'change') }
	}
	const saved = parseItem(sent.stdout)
	if (saved === undefined) {
		return { isSaved: false, reason: 'The change may not have been saved. Press Refresh to check.' }
	}
	// GitHub drops labels without an error when the sign-in may not set them.
	if (patchFor(saved, change) !== undefined) {
		return { isSaved: false, reason: 'GitHub did not make the change. This sign-in may not be allowed to edit issues.' }
	}

	return { isSaved: true, item: clean(saved) }
}

function parse(stdout: string): Item[] | undefined {
	const data = json(stdout)
	return Array.isArray(data) ? (data as Item[]).map(clean) : undefined
}

/** The item as GitHub holds it: its labels may be sent back, so nothing is cleaned. */
function parseItem(stdout: string): Item | undefined {
	const data = json(stdout) as Item | null | undefined
	return Array.isArray(data?.labels) ? data : undefined
}

function json(text: string): unknown {
	try {
		return JSON.parse(text)
	} catch {
		return undefined
	}
}

function clean(item: Item): Item {
	return { ...item, title: plain(item.title), body: plain(item.body), labels: item.labels.map(plain) }
}

/** Drops control characters (keeps tab and newline), so text stays only text. */
function plain(text: string): string {
	return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

function noAnswer(error: unknown): string {
	return `The GitHub command-line tool (gh) did not start or did not answer in time. ${firstLine(String(error))}`
}

function explain({ exitCode, stderr }: RunResult, action: 'read' | 'change'): string {
	// gh exits with 4 when it holds no sign-in.
	if (exitCode === 4 || /HTTP 401/.test(stderr)) {
		return 'Not signed in to GitHub, or the sign-in has expired.'
	}
	if (/rate limit/i.test(stderr)) {
		return 'GitHub is limiting requests for now. Try again later.'
	}
	if (/HTTP 40[34]/.test(stderr)) {
		return `This GitHub sign-in cannot ${action} ${action === 'read' ? REPO : 'this issue'}. ${firstLine(stderr)}`
	}
	if (/error connecting|dial tcp|no such host|timeout|timed out/i.test(stderr)) {
		return 'GitHub could not be reached. Check the network connection.'
	}

	return `GitHub request failed. ${firstLine(stderr)}`
}

function firstLine(text: string): string {
	return plain(text.trim().split('\n')[0] ?? '').slice(0, 200)
}
