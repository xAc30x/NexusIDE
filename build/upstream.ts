/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Keeps NexusIDE on the latest Code - OSS release. UPSTREAM.md is the record of the
// current base, and its "Files left out of the snapshot" table is the one list of
// upstream paths that are never brought in.
//
//   node build/upstream.ts check            Compare UPSTREAM.md with the latest release.
//   node build/upstream.ts apply [<tag>]    Apply the changes from the recorded tag to <tag>
//                                             (default: the latest release) and update UPSTREAM.md.
//   node build/upstream.ts verify           After resolving conflicts, confirm the NexusIDE
//                                             changes on the new base touch the same files as before.
//
// Both release trees are fetched at depth 1 into refs/upstream/<tag>, so no remote is
// added and Microsoft's history is not downloaded.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';

const root = path.dirname(import.meta.dirname);
const upstreamFile = path.join(root, 'UPSTREAM.md');
const upstreamRepository = 'microsoft/vscode';
const upstreamUrl = `https://github.com/${upstreamRepository}.git`;

/**
 * The base release recorded in UPSTREAM.md.
 */
interface IUpstreamRecord {
	readonly tag: string;
	readonly commit: string;
	readonly leftOut: readonly string[];
}

/**
 * Reads the release tag, commit and left-out paths from UPSTREAM.md.
 */
function readUpstreamRecord(): IUpstreamRecord {
	const text = fs.readFileSync(upstreamFile, 'utf8');
	const tag = /^\| Release tag \| `(?<value>[^`]+)` \|$/m.exec(text)?.groups?.value;
	const commit = /^\| Commit \| `(?<value>[0-9a-f]{40})` \|$/m.exec(text)?.groups?.value;
	if (!tag || !commit) {
		throw new Error('UPSTREAM.md has no "Release tag" or "Commit" row.');
	}
	const section = text.split(/^## Files left out of the snapshot$/m)[1]?.split(/^## /m)[0] ?? '';
	const leftOut = [...section.matchAll(/^\| `(?<path>[^`]+)` \|/gm)].map(match => match.groups!.path);
	return { tag, commit, leftOut };
}

/**
 * Rewrites the Release tag, Commit and Updated on rows of UPSTREAM.md.
 */
function writeUpstreamRecord(tag: string, commit: string, date: string): void {
	const text = fs.readFileSync(upstreamFile, 'utf8')
		.replace(/^\| Release tag \| `[^`]+` \|$/m, `| Release tag | \`${tag}\` |`)
		.replace(/^\| Commit \| `[0-9a-f]{40}` \|$/m, `| Commit | \`${commit}\` |`)
		.replace(/^\| Updated on \| [^|]+ \|$/m, `| Updated on | ${date} |`);
	fs.writeFileSync(upstreamFile, text);
}

/**
 * Compares two release tags such as 1.147.0 and 1.148.0.
 */
function compareTags(a: string, b: string): number {
	const left = a.split('.').map(Number);
	const right = b.split('.').map(Number);
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const difference = (left[i] ?? 0) - (right[i] ?? 0);
		if (difference !== 0) {
			return difference;
		}
	}
	return 0;
}

/**
 * Returns the tag of the latest published, non-prerelease upstream release.
 */
async function fetchLatestTag(): Promise<string> {
	const token = process.env['GITHUB_TOKEN'];
	const headers: Record<string, string> = {
		'Accept': 'application/vnd.github+json',
		'User-Agent': 'nexuside-upstream-check',
		...(token ? { 'Authorization': `Bearer ${token}` } : {}),
	};
	const response = await fetch(`https://api.github.com/repos/${upstreamRepository}/releases/latest`, { headers });
	if (!response.ok) {
		throw new Error(`GitHub answered ${response.status} ${response.statusText} for the latest release.`);
	}
	const release = await response.json() as { tag_name?: string };
	if (!release.tag_name) {
		throw new Error('The latest release has no tag.');
	}
	return release.tag_name;
}

/**
 * Runs git in the repository root and returns its trimmed output.
 */
function git(...args: string[]): string {
	return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }).trim();
}

/**
 * Returns git pathspecs that leave out the paths listed in UPSTREAM.md.
 */
function excludePathspecs(record: IUpstreamRecord): string[] {
	return ['.', ...record.leftOut.map(leftOut => `:(exclude)${leftOut.replace(/\/$/, '')}`)];
}

/**
 * Lists the files NexusIDE changes relative to an upstream tree, as sorted "status\tpath" lines.
 */
function nexusChanges(upstreamRef: string, against: 'HEAD' | 'index'): string[] {
	const args = against === 'index' ? ['diff', '--cached', '--name-status', upstreamRef] : ['diff', '--name-status', upstreamRef, 'HEAD'];
	return git(...args).split('\n').filter(line => line.length > 0).sort();
}

/**
 * Prints whether a newer upstream release exists. With --github-output, also writes
 * `current`, `latest` and `behind` to the file named by GITHUB_OUTPUT.
 */
async function check(githubOutput: boolean): Promise<void> {
	const { tag } = readUpstreamRecord();
	const latest = await fetchLatestTag();
	const behind = compareTags(latest, tag) > 0;
	console.log(behind ? `NexusIDE is on ${tag}. Code - OSS ${latest} is available.` : `NexusIDE is on ${tag}, the latest Code - OSS release.`);
	if (githubOutput && process.env['GITHUB_OUTPUT']) {
		fs.appendFileSync(process.env['GITHUB_OUTPUT'], `current=${tag}\nlatest=${latest}\nbehind=${behind}\n`);
	}
}

/**
 * Applies the upstream changes between the recorded tag and `target` to the index and
 * working tree with a three-way merge, and records the new base in UPSTREAM.md.
 */
async function apply(target: string | undefined): Promise<void> {
	if (git('status', '--porcelain', '--untracked-files=no')) {
		throw new Error('Commit or set aside the tracked changes first.');
	}
	const record = readUpstreamRecord();
	const tag = target ?? await fetchLatestTag();
	if (compareTags(tag, record.tag) <= 0) {
		console.log(`NexusIDE is already on ${record.tag}.`);
		return;
	}

	console.log(`Fetching ${record.tag} and ${tag} from ${upstreamUrl}...`);
	git('fetch', '--no-tags', '--depth=1', upstreamUrl, `+refs/tags/${record.tag}:refs/upstream/${record.tag}`, `+refs/tags/${tag}:refs/upstream/${tag}`);
	const baseCommit = git('rev-parse', `refs/upstream/${record.tag}^{commit}`);
	if (baseCommit !== record.commit) {
		throw new Error(`UPSTREAM.md records ${record.commit} for ${record.tag}, but the tag is ${baseCommit}.`);
	}
	const targetCommit = git('rev-parse', `refs/upstream/${tag}^{commit}`);

	const patchFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexuside-upstream-')), `${record.tag}-${tag}.patch`);
	// git writes the patch itself, so binary hunks and trailing whitespace stay byte for byte.
	git('diff', '--binary', '-M', `--output=${patchFile}`, `refs/upstream/${record.tag}`, `refs/upstream/${tag}`, '--', ...excludePathspecs(record));
	console.log(`Applying ${record.tag} -> ${tag} (${patchFile})...`);
	// git apply exits 1 when it leaves conflicts and still writes everything else.
	const result = spawnSync('git', ['apply', '--3way', '--index', '--whitespace=nowarn', patchFile], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	const conflicts = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(line => line.length > 0);
	if (result.status !== 0 && conflicts.length === 0) {
		throw new Error(`git apply failed without leaving conflicts, so the patch may be partly applied:\n${result.stderr}`);
	}

	writeUpstreamRecord(tag, targetCommit, new Date().toISOString().slice(0, 10));
	git('add', 'UPSTREAM.md');
	console.log(`UPSTREAM.md now records ${tag} (${targetCommit}).`);
	if (conflicts.length) {
		console.log(`\nResolve these conflicts, keeping the NexusIDE change on top of the upstream one, then git add them:\n${conflicts.map(file => `  ${file}`).join('\n')}`);
	}
	console.log('\nThen run: node build/upstream.ts verify');
}

/**
 * Confirms that the staged tree changes the same files relative to the new upstream
 * tag as HEAD changes relative to the old one.
 */
function verify(): void {
	const conflicts = git('diff', '--name-only', '--diff-filter=U');
	if (conflicts) {
		throw new Error(`Unresolved conflicts remain:\n${conflicts}`);
	}
	const staged = git('show', ':UPSTREAM.md');
	const newTag = /^\| Release tag \| `(?<value>[^`]+)` \|$/m.exec(staged)?.groups?.value;
	const oldTag = /^\| Release tag \| `(?<value>[^`]+)` \|$/m.exec(git('show', 'HEAD:UPSTREAM.md'))?.groups?.value;
	if (!newTag || !oldTag || newTag === oldTag) {
		throw new Error('Stage the UPSTREAM.md that apply updated before verifying.');
	}
	const before = nexusChanges(`refs/upstream/${oldTag}`, 'HEAD');
	const after = nexusChanges(`refs/upstream/${newTag}`, 'index');
	const removed = before.filter(line => !after.includes(line));
	const added = after.filter(line => !before.includes(line));
	if (!removed.length && !added.length) {
		console.log(`The NexusIDE changes touch the same ${after.length} files on ${newTag} as on ${oldTag}.`);
		return;
	}
	console.log(`The NexusIDE changes differ between ${oldTag} and ${newTag}:`);
	for (const line of removed) {
		console.log(`  only on ${oldTag}: ${line}`);
	}
	for (const line of added) {
		console.log(`  only on ${newTag}: ${line}`);
	}
	process.exitCode = 1;
}

async function main(): Promise<void> {
	const [command, argument] = process.argv.slice(2);
	switch (command) {
		case 'check':
			return check(argument === '--github-output');
		case 'apply':
			return apply(argument);
		case 'verify':
			return verify();
		default:
			console.error('Usage: node build/upstream.ts check [--github-output] | apply [<tag>] | verify');
			process.exitCode = 2;
	}
}

main().catch(error => {
	const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : '';
	console.error(error instanceof Error ? `${error.message}${cause}` : error);
	process.exitCode = 1;
});
