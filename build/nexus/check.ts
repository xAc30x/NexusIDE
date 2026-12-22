/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The NexusIDE test gate: `pnpm run check` runs every check that applies to NexusIDE, on Linux and
// Windows, and exits with 1 if any of them fails. All steps run even after a failure, so one run
// shows everything that is wrong.
//
//   pnpm run check                 every step
//   pnpm run check --skip a,b      every step but a and b (for local reruns; CI never skips)
//   pnpm run check --list          the steps and the build tests that do not apply
//
// pnpm passes a `--` before the arguments on to the script, so a bare `--` is ignored.

import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { getPnpmCommand } from '../lib/pnpm.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const BUILD = path.join(ROOT, 'build');

/**
 * Build tests that cannot pass in NexusIDE: each one reads one of Microsoft's CI workflows, which
 * NexusIDE leaves out (see UPSTREAM.md), to test Microsoft's CI, which NexusIDE does not run. Only
 * these tests are left out; the other tests of their files run. The gate prints this list on every
 * run.
 */
interface NotApplicableTests {
	/** Relative to `build/` */
	readonly file: string;
	/** The names of the tests, as they appear in the file */
	readonly tests: readonly string[];
	readonly reason: string;
}

export const NOT_APPLICABLE: readonly NotApplicableTests[] = [
	{
		file: 'lib/test/agentHostTestSelection.test.ts', reason: 'they read .github/workflows/pr.yml and the pr-*-test.yml workflows', tests: [
			'Linux and Windows run Agent Host E2E in their own jobs, pr-darwin-test.yml in its Electron job; all propagate the profile and fail open when detection is unavailable',
			'the Agent Host E2E runner runs exactly the files that the integration scripts exclude',
			'every CI step that runs the integration tests is paired with an Agent Host E2E step',
		]
	},
	{
		file: 'lib/test/detectChanges.test.ts', reason: 'they read .github/workflows/pr.yml and the pr-*-test.yml workflows', tests: [
			'a change to the Azure Pipelines definitions runs only Compile & Hygiene, whose build script tests read them',
			'the action and the workflow pass on every output the detector sets',
			'the Ripple check runs for the pull requests that change ripple, and the planning never fails Detect Changes',
			'the test jobs run only the planned files, and skip when the plan of a working ripple selects none',
			'the folders that Check ripple treats as not browser tests are the ones the browser runner excludes',
			'the test jobs report "<OS> / <job>" checks, which skip only when the changes cannot affect them',
			'a job that the changes can skip has a name without expressions',
			'compile, Monaco Editor and telemetry run after Detect Changes and appear first in the job group',
			'pull requests to main skip the Windows jobs, which the merge queue runs, and the merge queue and pull requests to release branches run on dedicated runners',
			'PR Gate reports the result of every other job of the workflow',
		]
	},
	{
		file: 'lib/test/detectMissingCaches.test.ts', reason: 'they read .github/workflows/pr-pnpm-store.yml and pr-win32-test.yml', tests: [
			'the jobs match pr-pnpm-store.yml',
			'the action and the caches job forward an output for each job',
			'the cache keys and versions match the actions that save them',
			'the Electron cache versions match the cache paths on the runners of the jobs',
			'the Windows cache warmer installs on the Dev Drive of the Windows test jobs',
		]
	},
	{
		file: 'lib/test/workspaceImage.test.ts', reason: 'it reads .github/workflows/pr-workspace-images.yml', tests: [
			'the jobs that use the images download the scripts like the jobs that build them',
		]
	},
];

/**
 * The file globs of the `test` script of `build/package.json`, so that the gate runs the same build
 * tests as upstream. Throws if the script no longer has the shape `node --test 'glob' ...`.
 */
export function readBuildTestGlobs(packageJson: { readonly scripts?: Readonly<Record<string, string>> }): string[] {
	const script = packageJson.scripts?.test ?? '';
	const globs = [...script.matchAll(/'(?<glob>[^']+)'/g)].map(match => match.groups!.glob);
	if (!script.startsWith('node --test ') || globs.length === 0) {
		throw new Error(`The test script of build/package.json changed shape, update build/nexus/check.ts: ${script}`);
	}
	return globs;
}

/**
 * The build test files, with `/` separators and sorted. Throws if a file or a test of
 * `notApplicable` no longer exists, so the list cannot go stale.
 */
export function listBuildTestFiles(files: readonly string[], notApplicable: readonly NotApplicableTests[], readFile: (file: string) => string): string[] {
	const normalized = files.map(file => file.replace(/\\/g, '/')).sort();
	for (const entry of notApplicable) {
		if (!normalized.includes(entry.file)) {
			throw new Error(`${entry.file} is listed as not applicable but is not a build test file; update build/nexus/check.ts`);
		}
		const source = readFile(entry.file);
		for (const test of entry.tests) {
			if (!source.includes(test)) {
				throw new Error(`The test "${test}" is listed as not applicable but is not in ${entry.file}; update build/nexus/check.ts`);
			}
		}
	}
	return normalized;
}

/**
 * The `--test-skip-pattern` arguments that leave out the tests that do not apply.
 */
export function skipArgs(notApplicable: readonly NotApplicableTests[]): string[] {
	return notApplicable.flatMap(entry => entry.tests).map(test => `--test-skip-pattern=^${test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

interface Step {
	readonly id: string;
	readonly title: string;
	/** Platforms the step does not run on, as upstream does not run it there, with the reason the gate prints. */
	readonly notOn?: { readonly platforms: readonly NodeJS.Platform[]; readonly reason: string };
	run(): number;
}

/**
 * Runs a command in the foreground and returns its exit code. On Windows, `.cmd` and `.bat` files
 * only run with a shell, which joins the arguments with spaces, so a path is quoted there.
 */
function run(command: string, args: readonly string[], cwd: string, shell = false): number {
	const quote = (value: string) => shell && /\s/.test(value) ? `"${value}"` : value;
	const result = spawnSync(quote(command), args.map(quote), { cwd, stdio: 'inherit', shell });
	if (result.error) {
		console.error(`Could not start ${command}: ${result.error.message}`);
		return 1;
	}
	return result.status ?? 1;
}

function pnpm(args: readonly string[], cwd = ROOT): number {
	const command = getPnpmCommand();
	return run(command.command, [...command.args, ...args], cwd, command.shell);
}

const ELECTRON_TEST_GLOB = 'vs/{workbench/contrib/nexusChat,workbench/contrib/nexusAgents,platform/ai}/test/**/*.test.js';

export const STEPS: readonly Step[] = [
	{ id: 'typecheck-client', title: 'Type check src/', run: () => pnpm(['run', 'typecheck-client']) },
	{ id: 'typecheck-build', title: 'Type check build/', run: () => pnpm(['run', 'typecheck'], BUILD) },
	{ id: 'layers', title: 'Layers check', run: () => pnpm(['run', 'valid-layers-check']) },
	{
		id: 'build-tests', title: 'Build tests',
		notOn: { platforms: ['win32'], reason: 'upstream runs the build tests on Linux only (its Compile & Hygiene job), and some of them assume POSIX paths and file modes' },
		run: () => {
			const globs = readBuildTestGlobs(JSON.parse(fs.readFileSync(path.join(BUILD, 'package.json'), 'utf8')));
			const files = listBuildTestFiles(fs.globSync(globs, { cwd: BUILD }), NOT_APPLICABLE, file => fs.readFileSync(path.join(BUILD, file), 'utf8'));
			return run(process.execPath, ['--test', ...skipArgs(NOT_APPLICABLE), ...files], BUILD);
		}
	},
	{ id: 'compile', title: 'Compile src/ for the tests', run: () => pnpm(['run', 'build-fast', '--client-only']) },
	{ id: 'test-node', title: 'Node unit tests', run: () => pnpm(['run', 'test-node']) },
	{
		id: 'test-electron', title: 'Electron unit tests of NexusIDE', run: () => {
			// The runner passes when the glob matches nothing, so the step checks that it matches.
			if (fs.globSync(ELECTRON_TEST_GLOB, { cwd: path.join(ROOT, 'out') }).length === 0) {
				console.error(`No compiled test file in out/ matches ${ELECTRON_TEST_GLOB}. Run the compile step first.`);
				return 1;
			}
			return process.platform === 'win32'
				? run(path.join(ROOT, 'scripts', 'test.bat'), ['--runGlob', ELECTRON_TEST_GLOB], ROOT, true)
				: run(path.join(ROOT, 'scripts', 'test.sh'), ['--runGlob', ELECTRON_TEST_GLOB], ROOT);
		}
	},
];

function printNotApplicable(): void {
	console.log(`Build tests that do not apply to NexusIDE and are left out (${NOT_APPLICABLE.flatMap(entry => entry.tests).length}, see UPSTREAM.md):`);
	for (const entry of NOT_APPLICABLE) {
		console.log(`  ${entry.file}, ${entry.tests.length} test(s): ${entry.reason}`);
		for (const test of entry.tests) {
			console.log(`    - ${test}`);
		}
	}
}

function main(argv: readonly string[]): number {
	let skip = new Set<string>();
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--') {
			continue;
		} else if (argv[i] === '--list') {
			console.log('Steps:');
			for (const step of STEPS) {
				console.log(`  ${step.id.padEnd(18)}${step.title}${step.notOn ? ` (not on ${step.notOn.platforms.join(', ')}: ${step.notOn.reason})` : ''}`);
			}
			printNotApplicable();
			return 0;
		} else if (argv[i] === '--skip' && i + 1 < argv.length) {
			skip = new Set(argv[++i].split(','));
		} else {
			console.error(`Unknown argument: ${argv[i]}. Use --list or --skip <step,step>.`);
			return 2;
		}
	}
	const unknown = [...skip].filter(id => !STEPS.some(step => step.id === id));
	if (unknown.length) {
		console.error(`Unknown step: ${unknown.join(', ')}. Run with --list to see the steps.`);
		return 2;
	}

	printNotApplicable();
	const results: { readonly step: Step; readonly result: 'passed' | 'FAILED' | 'skipped by flag' | 'not on this OS'; readonly seconds: number }[] = [];
	for (const step of STEPS) {
		if (skip.has(step.id)) {
			results.push({ step, result: 'skipped by flag', seconds: 0 });
			continue;
		}
		if (step.notOn?.platforms.includes(process.platform)) {
			console.log(`\n=== ${step.title} (${step.id}) ===\nNot run on ${process.platform}: ${step.notOn.reason}.`);
			results.push({ step, result: 'not on this OS', seconds: 0 });
			continue;
		}
		console.log(`\n=== ${step.title} (${step.id}) ===`);
		const start = Date.now();
		let code: number;
		try {
			code = step.run();
		} catch (error) {
			console.error(error instanceof Error ? error.message : String(error));
			code = 1;
		}
		results.push({ step, result: code === 0 ? 'passed' : 'FAILED', seconds: (Date.now() - start) / 1000 });
	}

	console.log('\n=== NexusIDE check ===');
	for (const { step, result, seconds } of results) {
		console.log(`  ${step.id.padEnd(18)}${result.padEnd(17)}${seconds ? `${seconds.toFixed(0)} s` : ''}`);
	}
	const failed = results.filter(({ result }) => result === 'FAILED').length;
	console.log(failed ? `\n${failed} step(s) failed.` : '\nAll steps that ran passed.');
	return failed ? 1 : 0;
}

if (import.meta.main) {
	process.exitCode = main(process.argv.slice(2));
}
