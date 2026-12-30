/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Item } from '../types'

const REPO = 'xAc30x/NexusIDE'
const PAGE_SIZE = 100
const MAX_PAGES = 5
const BODY_LIMIT = 4000

// Runs inside gh, so long issue texts are cut before they reach the mod.
const FIELDS = `[.[] | {
	number, title, url: .html_url,
	body: ((.body // "")[0:${BODY_LIMIT}]),
	isBodyCut: ((.body // "") | length > ${BODY_LIMIT}),
	isOpen: (.state == "open"),
	isDraft: (.draft == true),
	isPull: has("pull_request"),
	labels: [.labels[].name],
	author: (.user.login // "unknown"),
	createdAt: .created_at, updatedAt: .updated_at
}]`

type RunResult = { exitCode: number; stdout: string; stderr: string }
export type Run = (argv: readonly string[]) => Promise<RunResult>

export type FetchResult =
	| { isLoaded: true; items: Item[]; isCut: boolean }
	| { isLoaded: false; reason: string }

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
				'--jq', FIELDS,
			])
		} catch (error) {
			return {
				isLoaded: false,
				reason: `The GitHub command-line tool (gh) did not start or did not answer in time. ${firstLine(String(error))}`,
			}
		}
		if (result.exitCode !== 0) {
			return { isLoaded: false, reason: explain(result) }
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

function parse(stdout: string): Item[] | undefined {
	let data: unknown
	try {
		data = JSON.parse(stdout)
	} catch {
		return undefined
	}
	if (!Array.isArray(data)) return undefined

	return (data as Item[]).map(item => ({
		...item,
		title: plain(item.title),
		body: plain(item.body),
		labels: item.labels.map(plain),
	}))
}

/** Drops control characters (keeps tab and newline), so text stays only text. */
function plain(text: string): string {
	return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
}

function explain({ exitCode, stderr }: RunResult): string {
	// gh exits with 4 when it holds no sign-in.
	if (exitCode === 4 || /HTTP 401/.test(stderr)) {
		return 'Not signed in to GitHub, or the sign-in has expired.'
	}
	if (/rate limit/i.test(stderr)) {
		return 'GitHub is limiting requests for now. Try again later.'
	}
	if (/HTTP 40[34]/.test(stderr)) {
		return `This GitHub sign-in cannot read ${REPO}. ${firstLine(stderr)}`
	}
	if (/error connecting|dial tcp|no such host|timeout|timed out/i.test(stderr)) {
		return 'GitHub could not be reached. Check the network connection.'
	}

	return `GitHub request failed. ${firstLine(stderr)}`
}

function firstLine(text: string): string {
	return plain(text.trim().split('\n')[0] ?? '').slice(0, 200)
}
