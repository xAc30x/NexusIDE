/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { URI } from '../../../../base/common/uri.js';
import { upcastPartial } from '../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { NullLogService } from '../../../log/common/log.js';
import { AgentHostWorkspaceTrustConfigKey, InstantGrepIndexRepositoriesConfigKey, type IAgentHostWorkspaceTrust } from '../../common/agentHostSchema.js';
import type { IAgentConfigurationService } from '../../node/agentConfigurationService.js';
import { INSTANT_GREP_VERSION } from '../../node/instantGrep/instantGrepFormat.js';
import { cacheDirectory } from '../../node/instantGrep/instantGrepGit.js';
import { InstantGrepHost, type IInstantGrepRequest } from '../../node/instantGrep/instantGrepHost.js';
import { buildAll, buildCovering } from '../../node/instantGrep/instantGrepNgrams.js';
import { InstantGrepService } from '../../node/instantGrep/instantGrepService.js';

suite('Instant Grep', function () {
	ensureNoDisposablesAreLeakedInTestSuite();
	this.timeout(20000);

	// The long path: git reports a linked worktree's common dir as one, not as Windows' 8.3 short name of the temp folder
	const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'instant-grep-')));
	suiteTeardown(() => rmSync(root, { recursive: true, force: true }));

	test('exact and regex needles resolve through the one host path', async () => {
		const repo = createRepo('needles');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'import { PaymentService } from \'./payment\';\nexport class PaymentService {}\n');
		commit(repo, 'pay');
		const host = new InstantGrepHost();
		await host.open(repo);
		const exact = await host.search(request(repo, 'grep', 'PaymentService'));
		const regex = await host.search(request(repo, 'grep', 'import.*PaymentService'));
		assert.strictEqual(exact.source, 'index');
		assert.strictEqual(regex.source, 'index');
		assert.ok(exact.text.includes('src/pay.ts'));
		assert.ok(exact.text.includes('PaymentService'));
		assert.ok(regex.text.includes('src/pay.ts'));
		assert.ok(regex.text.includes('import { PaymentService }'));
		const miss = await host.search(request(repo, 'grep', 'this-needle-is-absent'));
		assert.strictEqual(miss.source, 'index');
		assert.strictEqual(miss.text, 'No matches found.');
		host.dispose();
	});

	test('the first query is answered by the direct scan while the index builds', async () => {
		const repo = createRepo('first-query');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService {}\n');
		commit(repo, 'first');
		const host = new InstantGrepHost();
		const first = await host.search(request(repo, 'grep', 'PaymentService'));
		await host.open(repo);
		const next = await host.search(request(repo, 'grep', 'PaymentService'));
		assert.deepStrictEqual([first, next], [
			{ source: 'scan', text: 'src/pay.ts:1:export class PaymentService {}' },
			{ source: 'index', text: 'src/pay.ts:1:export class PaymentService {}' },
		]);
		host.dispose();
	});

	test('a covering gram of a literal is produced from a file that contains it', () => {
		const literal = 'PaymentService';
		const covering = buildCovering(literal);
		const produced = new Set(buildAll(`import { ${literal} } from './payment';\n`).map(gram => gram.text));
		assert.ok(covering.length > 0);
		for (const gram of covering) {
			assert.ok(produced.has(gram.text), gram.text);
		}
	});

	test('the index, the direct scan and Restricted Mode give the same answer', async () => {
		const child = createRepo('table-child');
		writeFileSync(join(child, 'src', 'mod.ts'), 'export const SUB_NEEDLE = 1;\n');
		writeFileSync(join(child, 'src', 'secret.ts'), 'export const SUB_NEEDLE = 2;\n');
		commit(child, 'child');
		const repo = createRepo('table');
		// The parent's rules reach into a submodule that has no ignore files of its own.
		writeFileSync(join(repo, '.nexusignore'), 'libs/mod/src/secret.ts\n');
		REGEX_LINES.forEach((line, index) => writeFileSync(join(repo, 'src', `file${index}.ts`), `${line}\n`));
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const PAY_NEEDLE = 1;\n');
		writeFileSync(join(repo, 'README.md'), 'PAY_NEEDLE at the root\n');
		writeFileSync(join(repo, 'src', 'wide.ts'), Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('UTF16_NEEDLE here\n', 'utf16le')]));
		mkdirSync(join(repo, 'docs'));
		writeFileSync(join(repo, 'docs', 'guide.md'), 'PAY_NEEDLE in the docs\n');
		commit(repo, 'table');
		git(repo, ['submodule', 'add', child, 'libs/mod']);
		// `vendor/` is on the default ignore list, so this submodule is left out.
		const dependency = createRepo('table-dependency');
		writeFileSync(join(dependency, 'src', 'dep.ts'), 'export const DEP_NEEDLE = 1;\n');
		commit(dependency, 'dependency');
		git(repo, ['submodule', 'add', dependency, 'vendor/dep']);
		commit(repo, 'add submodules');
		const other = createRepo('table-other');
		mkdirSync(join(other, 'lib'));
		writeFileSync(join(other, 'lib', 'extra.ts'), 'export const PAY_NEEDLE = 2;\n');
		commit(other, 'other');
		const otherReal = realpathSync(other);

		// Ignore files at the checkout root and at a working directory below it, `!` files, and symbolic links.
		const outside = join(root, 'table-outside');
		mkdirSync(outside);
		writeFileSync(join(outside, 'target.ts'), 'LEVEL_NEEDLE outside\n');
		const levels = createRepo('table-levels');
		mkdirSync(join(levels, 'sub'));
		writeFileSync(join(levels, '.gitignore'), 'secret.txt\nnode_modules/\nbuild/\ngen.ts\n');
		writeFileSync(join(levels, '.nexusignore'), '/sub/private.ts\n/plain/hidden.ts\n!secret.txt\n!sub/secret.txt\n!linkdir/target.ts\n');
		mkdirSync(join(levels, 'plain'));
		writeFileSync(join(levels, 'plain', 'x.ts'), 'LEVEL_NEEDLE plain\n');
		writeFileSync(join(levels, 'plain', 'hidden.ts'), 'LEVEL_NEEDLE plain hidden\n');
		mkdirSync(join(levels, 'tracked-dir'));
		writeFileSync(join(levels, 'tracked-dir', 'file.ts'), 'LEVEL_NEEDLE tracked folder\n');
		writeFileSync(join(levels, '.ignore'), 'top.ts\n');
		writeFileSync(join(levels, 'src', 'top.ts'), 'LEVEL_NEEDLE top\n');
		// Not nul.dat: Windows reserves the name NUL with any extension
		writeFileSync(join(levels, 'src', 'zero-byte.dat'), 'LEVEL_NEEDLE before a NUL\n\0after\n');
		writeFileSync(join(levels, 'src', 'turned.ts'), 'LEVEL_NEEDLE turned\n');
		writeFileSync(join(levels, 'sub', 'a.ts'), 'LEVEL_NEEDLE a\n');
		writeFileSync(join(levels, 'sub', 'local.ts'), 'LEVEL_NEEDLE local\n');
		writeFileSync(join(levels, 'sub', 'private.ts'), 'LEVEL_NEEDLE private\n');
		writeFileSync(join(levels, 'sub', '.nexusignore'), 'local.ts\n');
		// Tracked files that .gitignore lists: ripgrep skips them, so the index must too, also once one is edited.
		mkdirSync(join(levels, 'build'));
		writeFileSync(join(levels, 'build', 'out.txt'), 'TRACKED_NEEDLE build\n');
		writeFileSync(join(levels, 'sub', 'gen.ts'), 'TRACKED_NEEDLE generated\n');
		commit(levels, 'levels');
		git(levels, ['add', '-f', 'build/out.txt', 'sub/gen.ts']);
		git(levels, ['commit', '-m', 'tracked but ignored']);
		writeFileSync(join(levels, 'build', 'out.txt'), 'TRACKED_NEEDLE build, edited\n');
		writeFileSync(join(levels, 'secret.txt'), 'LEVEL_NEEDLE root secret\n');
		writeFileSync(join(levels, 'sub', 'secret.txt'), 'LEVEL_NEEDLE sub secret\n');
		mkdirSync(join(levels, 'node_modules'));
		writeFileSync(join(levels, 'node_modules', 'dep.ts'), 'LEVEL_NEEDLE dependency\n');
		symlinkSync(join(outside, 'target.ts'), join(levels, 'sub', 'link.ts'));
		rmSync(join(levels, 'src', 'turned.ts'));
		symlinkSync(join(outside, 'target.ts'), join(levels, 'src', 'turned.ts'));
		// Folders that are symbolic links: an untracked one named by a `!` rule, and a tracked one turned into a link.
		symlinkSync(outside, join(levels, 'linkdir'));
		rmSync(join(levels, 'tracked-dir'), { recursive: true });
		symlinkSync(outside, join(levels, 'tracked-dir'));
		const levelsSub = join(levels, 'sub');

		// A submodule with ignore files of its own.
		const ownChild = createRepo('table-own-child');
		writeFileSync(join(ownChild, 'src', 'own.ts'), 'export const OWN_NEEDLE = 1;\n');
		writeFileSync(join(ownChild, 'hidden.ts'), 'export const OWN_NEEDLE = 2;\n');
		writeFileSync(join(ownChild, '.nexusignore'), 'hidden.ts\n');
		commit(ownChild, 'own');
		const own = createRepo('table-own');
		writeFileSync(join(own, 'src', 'parent.ts'), 'export const parent = 1;\n');
		commit(own, 'parent');
		git(own, ['submodule', 'add', ownChild, 'libs/own']);
		commit(own, 'add submodule');

		// Nested checkouts that are not submodules: one searched from the parent, one its .gitignore leaves out.
		const parent = createRepo('table-nested');
		writeFileSync(join(parent, 'src', 'pay.ts'), 'export const parent = 1;\n');
		writeFileSync(join(parent, '.gitignore'), 'ignored-nested/\n');
		commit(parent, 'parent');
		for (const [name, needle] of [['nested', 'NESTED_NEEDLE'], ['ignored-nested', 'IGNORED_NEEDLE']]) {
			const nested = join(parent, name);
			mkdirSync(nested);
			git(nested, ['init', '-b', 'main']);
			writeFileSync(join(nested, 'hidden.ts'), `export const ${needle} = 1;\n`);
			commit(nested, name);
		}

		const errors: string[] = [];
		const host = new InstantGrepHost({ onError: message => errors.push(message) });
		await host.open(repo);
		await host.open(other);
		await host.open(levels);
		await host.open(own);
		await host.open(parent);
		const line = (file: number) => `src/file${file}.ts:1:${REGEX_LINES[file]}`;
		const rows: ITableRow[] = [
			{ name: 'optional', kind: 'grep', pattern: 'paymentServiceColou?rHandler', expected: [line(0), line(1)] },
			{ name: 'alternation', kind: 'grep', pattern: '(paymentAlpha|paymentBravo)ServiceHandler', expected: [line(2), line(3)] },
			{ name: 'hex escape', kind: 'grep', pattern: '\\x50aymentServiceHandler', expected: [line(5)] },
			{ name: 'star', kind: 'grep', pattern: 'paymentServicee*Handler', expected: [line(10), line(11), line(7)] },
			{ name: 'counted', kind: 'grep', pattern: 'paymentServiceX{0,1}Handler', expected: [line(10), line(11), line(8)] },
			{ name: 'class', kind: 'grep', pattern: 'paymentService[\\]X]Handler', expected: [line(8), line(9)] },
			{ name: 'word boundary', kind: 'grep', pattern: '\\<paymentServiceHandler\\>', expected: [line(10)] },
			{ name: 'unicode escape', kind: 'grep', pattern: '\\U00000070aymentServiceHandler', expected: [line(10), line(11)] },
			{ name: 'letter class', kind: 'grep', pattern: '\\pLaymentServiceHandler', expected: [line(10), line(11), line(5)] },
			{ name: 'grep with a file-name glob', kind: 'grep', pattern: 'ServiceHandler', glob: 'file1*', expected: [line(10), line(11)] },
			{ name: 'grep with a glob without a slash', kind: 'grep', pattern: 'PAY_NEEDLE', glob: '*.md', expected: ['docs/guide.md:1:PAY_NEEDLE in the docs', 'README.md:1:PAY_NEEDLE at the root'] },
			{ name: 'grep with a glob with a slash', kind: 'grep', pattern: 'PAY_NEEDLE', glob: 'src/*.ts', expected: ['src/pay.ts:1:export const PAY_NEEDLE = 1;'] },
			{ name: 'grep with an excluding glob', kind: 'grep', pattern: 'PAY_NEEDLE', glob: '!*.md', expected: ['src/pay.ts:1:export const PAY_NEEDLE = 1;'] },
			{ name: 'glob without a slash', kind: 'glob', pattern: '*.md', expected: ['README.md', 'docs/guide.md'] },
			{ name: 'glob with a slash', kind: 'glob', pattern: 'docs/*.md', expected: ['docs/guide.md'] },
			{ name: 'excluding glob', kind: 'glob', pattern: '!*.ts', expected: ['.gitmodules', '.nexusignore', 'README.md', 'docs/guide.md'] },
			{ name: 'a submodule from the parent', kind: 'grep', pattern: 'SUB_NEEDLE', expected: ['libs/mod/src/mod.ts:1:export const SUB_NEEDLE = 1;'] },
			{ name: 'a path into a submodule', kind: 'grep', pattern: 'SUB_NEEDLE', paths: ['libs/mod'], expected: ['libs/mod/src/mod.ts:1:export const SUB_NEEDLE = 1;'] },
			{ name: 'a glob through a path into a submodule', kind: 'glob', pattern: '*.ts', paths: ['libs/mod'], expected: ['libs/mod/src/mod.ts'] },
			{
				name: 'an extra working directory is reported with absolute paths', kind: 'grep', pattern: 'PAY_NEEDLE', roots: [repo, other], expected: [
					`${join(otherReal, 'lib', 'extra.ts')}:1:export const PAY_NEEDLE = 2;`, 'docs/guide.md:1:PAY_NEEDLE in the docs', 'README.md:1:PAY_NEEDLE at the root', 'src/pay.ts:1:export const PAY_NEEDLE = 1;',
				],
			},
			{ name: 'a submodule in a left-out folder from the parent', kind: 'grep', pattern: 'DEP_NEEDLE', expected: ['No matches found.'] },
			{ name: 'a path into a left-out folder', kind: 'grep', pattern: 'DEP_NEEDLE', paths: ['vendor/dep'], expected: ['No matches found.'], source: 'scan' },
			{
				name: 'the checkout root level, its ! files, and no .ignore or symbolic links', kind: 'grep', pattern: 'LEVEL_NEEDLE', roots: [levels], expected: [
					'plain/x.ts:1:LEVEL_NEEDLE plain', 'secret.txt:1:LEVEL_NEEDLE root secret', 'src/top.ts:1:LEVEL_NEEDLE top', 'sub/a.ts:1:LEVEL_NEEDLE a', 'sub/local.ts:1:LEVEL_NEEDLE local', 'sub/secret.txt:1:LEVEL_NEEDLE sub secret',
				],
			},
			{ name: 'a glob at the checkout root skips symbolic links', kind: 'glob', pattern: '*.ts', roots: [levels], expected: ['plain/x.ts', 'src/top.ts', 'sub/a.ts', 'sub/local.ts'] },
			{ name: 'a working directory below the checkout root without ignore files of its own', kind: 'grep', pattern: 'LEVEL_NEEDLE', roots: [join(levels, 'plain')], expected: ['x.ts:1:LEVEL_NEEDLE plain'] },
			{ name: 'both levels from a working directory below the checkout root', kind: 'grep', pattern: 'LEVEL_NEEDLE', roots: [levelsSub], expected: ['a.ts:1:LEVEL_NEEDLE a', 'secret.txt:1:LEVEL_NEEDLE sub secret'] },
			{ name: 'a glob from a working directory below the checkout root', kind: 'glob', pattern: '*.ts', roots: [levelsSub], expected: ['a.ts'] },
			{ name: 'a path to a file the working directory level leaves out', kind: 'grep', pattern: 'LEVEL_NEEDLE', roots: [levelsSub], paths: ['local.ts'], expected: ['No matches found.'], source: 'scan' },
			{
				name: 'a submodule\'s own ignore files do not count from the parent', kind: 'grep', pattern: 'OWN_NEEDLE', roots: [own], source: 'scan', expected: [
					'libs/own/hidden.ts:1:export const OWN_NEEDLE = 2;', 'libs/own/src/own.ts:1:export const OWN_NEEDLE = 1;',
				],
			},
			{ name: 'a submodule\'s own ignore files count when it is the working directory', kind: 'grep', pattern: 'OWN_NEEDLE', roots: [join(own, 'libs', 'own')], expected: ['src/own.ts:1:export const OWN_NEEDLE = 1;'] },
			{ name: 'a nested checkout from the parent', kind: 'grep', pattern: 'NESTED_NEEDLE', roots: [parent], source: 'scan', expected: ['nested/hidden.ts:1:export const NESTED_NEEDLE = 1;'] },
			{ name: 'a glob from the parent of a nested checkout', kind: 'glob', pattern: '*.ts', roots: [parent], source: 'scan', expected: ['nested/hidden.ts', 'src/pay.ts'] },
			{ name: 'a path into a nested checkout', kind: 'grep', pattern: 'NESTED_NEEDLE', roots: [parent], paths: ['nested'], source: 'scan', expected: ['nested/hidden.ts:1:export const NESTED_NEEDLE = 1;'] },
			{ name: 'a nested checkout the parent\'s .gitignore leaves out', kind: 'grep', pattern: 'IGNORED_NEEDLE', roots: [parent], source: 'scan', expected: ['No matches found.'] },
			{ name: 'a UTF-16 file', kind: 'grep', pattern: 'UTF16_NEEDLE', expected: ['src/wide.ts:1:UTF16_NEEDLE here'] },
			{ name: 'tracked files .gitignore lists, one edited', kind: 'grep', pattern: 'TRACKED_NEEDLE', roots: [levels], expected: ['No matches found.'] },
			{ name: 'a tracked file .gitignore lists, from a working directory below the checkout root', kind: 'grep', pattern: 'TRACKED_NEEDLE', roots: [levelsSub], expected: ['No matches found.'] },
		];
		const answers: Record<string, ITableAnswer> = {};
		const expected: Record<string, ITableAnswer> = {};
		for (const row of rows) {
			const base: IInstantGrepRequest = { kind: row.kind, roots: row.roots ?? [repo], paths: row.paths, pattern: row.pattern, glob: row.glob, enabled: true, restricted: false };
			const index = await host.search(base);
			const scan = await host.search({ ...base, enabled: false });
			const restricted = await host.search({ ...base, restricted: true });
			answers[row.name] = { index: index.text, scan: scan.text, restricted: restricted.text, source: index.source };
			const text = row.expected.join('\n');
			expected[row.name] = { index: text, scan: text, restricted: text, source: row.source ?? 'index' };
		}
		assert.deepStrictEqual({ answers, errors }, { answers: expected, errors: [] });
		host.dispose();
	}).timeout(60000); // Several repositories with submodules, each queried three ways: 4.6 s alone, 22 s late in a full `pnpm run test-node` run.

	test('a path outside the working directories is refused, also through a symbolic link', async () => {
		const repo = createRepo('confined');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const inside = 1;\n');
		commit(repo, 'confined');
		const outside = join(root, 'outside-secret');
		mkdirSync(outside);
		writeFileSync(join(outside, 'secret.ts'), 'export const OUTSIDE_NEEDLE = 1;\n');
		symlinkSync(outside, join(repo, 'escape'));
		const host = new InstantGrepHost();
		const results = [];
		for (const paths of [['../outside-secret'], [outside], ['escape']]) {
			results.push((await host.search(request(repo, 'grep', 'OUTSIDE_NEEDLE', { paths, enabled: false }))).text);
		}
		assert.deepStrictEqual(results, [
			'Path is outside the working directories: ../outside-secret',
			`Path is outside the working directories: ${outside}`,
			'Path is outside the working directories: escape',
		]);
		host.dispose();
	});

	test('concurrent calls after HEAD moves to an unrelated commit all succeed', async () => {
		const repo = createRepo('concurrent');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService {}\n');
		commit(repo, 'concurrent');
		const host = new InstantGrepHost();
		await host.open(repo);
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService { amended = 1; }\n');
		git(repo, ['commit', '-a', '--amend', '-m', 'amended']);
		const results = await Promise.all([1, 2, 3, 4].map(() => host.search(request(repo, 'grep', 'PaymentService'))));
		assert.deepStrictEqual(results.map(result => result.text), new Array(4).fill('src/pay.ts:1:export class PaymentService { amended = 1; }'));
		await host.open(repo);
		const rebuilt = await host.search(request(repo, 'grep', 'PaymentService'));
		assert.deepStrictEqual(rebuilt, { source: 'index', text: 'src/pay.ts:1:export class PaymentService { amended = 1; }' });
		host.dispose();
	}).timeout(60000); // Index rebuild under contention: ~0.2–6 s alone, can exceed the suite's 20 s late in a full `pnpm run test-node` run.

	test('the service decides from the setting and the trust snapshot', async () => {
		const requests: Omit<IInstantGrepRequest, 'pattern' | 'kind'>[] = [];
		const values: Record<string, unknown> = {};
		const configuration = upcastPartial<IAgentConfigurationService>({ getRootValue: ((_schema: unknown, key: string) => values[key]) as IAgentConfigurationService['getRootValue'] });
		const service = new InstantGrepService({
			search: async ({ kind: _kind, pattern: _pattern, ...rest }) => { requests.push(rest); return { text: '', source: 'scan' }; },
			dispose: () => { },
		}, configuration, new NullLogService());
		const repository = URI.file('/repo');
		const worktree = URI.file('/repo/.claude/worktrees/one');
		const elsewhere = URI.file('/worktrees/one');
		const trust = (trustedUris: string[]): IAgentHostWorkspaceTrust => ({ enabled: true, trustedUris });
		await service.search('grep', [repository], { pattern: 'x' });
		values[AgentHostWorkspaceTrustConfigKey] = trust([repository.toString()]);
		await service.search('grep', [repository, URI.file('/other')], { pattern: 'x' });
		await service.search('grep', [worktree], { pattern: 'x' });
		await service.search('grep', [elsewhere], { pattern: 'x' });
		values[InstantGrepIndexRepositoriesConfigKey] = false;
		await service.search('glob', [repository, URI.from({ scheme: 'vscode-remote', path: '/r' })], { pattern: '*' });
		service.dispose();
		assert.deepStrictEqual(requests.map(({ roots, enabled, restricted }) => ({ roots, enabled, restricted })), [
			{ roots: [repository.fsPath], enabled: true, restricted: true },
			{ roots: [repository.fsPath, URI.file('/other').fsPath], enabled: true, restricted: true },
			{ roots: [worktree.fsPath], enabled: true, restricted: false },
			{ roots: [elsewhere.fsPath], enabled: true, restricted: true },
			{ roots: [repository.fsPath], enabled: false, restricted: false },
		]);
	});

	test('Grep and Glob with no path do not leak .cursorignore or .nexusignore files', async () => {
		const repo = createRepo('no-path-ignore');
		mkdirSync(join(repo, 'secrets'));
		writeFileSync(join(repo, 'src', 'visible.ts'), 'export const NO_PATH_NEEDLE = 1;\n');
		writeFileSync(join(repo, 'secrets', 'hidden.ts'), 'export const NO_PATH_NEEDLE = 2;\n');
		writeFileSync(join(repo, '.cursorignore'), 'secrets/\n');
		commit(repo, 'no-path-ignore');
		const host = new InstantGrepHost();
		await host.open(repo);
		const grep = await host.search(request(repo, 'grep', 'NO_PATH_NEEDLE'));
		const glob = await host.search(request(repo, 'glob', '**/*.ts'));
		host.dispose();
		assert.ok(grep.text.includes('src/visible.ts'), grep.text);
		assert.ok(!grep.text.includes('secrets/hidden.ts'), grep.text);
		assert.ok(!grep.text.includes('NO_PATH_NEEDLE = 2'), grep.text);
		assert.ok(glob.text.includes('src/visible.ts'), glob.text);
		assert.ok(!glob.text.includes('secrets/hidden.ts'), glob.text);
	});

	test('new ignore rules mean a rebuild under them', async () => {
		const repo = createRepo('ignore');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const PAY_NEEDLE = 1;\n');
		writeFileSync(join(repo, 'src', 'keep.ts'), 'export const PAY_NEEDLE = 2;\n');
		commit(repo, 'keep');
		const host = new InstantGrepHost();
		await host.open(repo);
		const before = await host.search(request(repo, 'grep', 'PAY_NEEDLE'));
		const builtBefore = fingerprint(repo);
		writeFileSync(join(repo, '.nexusignore'), 'src/pay.ts\n');
		await host.open(repo);
		const after = await host.search(request(repo, 'grep', 'PAY_NEEDLE'));
		assert.deepStrictEqual({ before, after, rebuilt: fingerprint(repo) !== builtBefore }, {
			before: { source: 'index', text: 'src/keep.ts:1:export const PAY_NEEDLE = 2;\nsrc/pay.ts:1:export const PAY_NEEDLE = 1;' },
			after: { source: 'index', text: 'src/keep.ts:1:export const PAY_NEEDLE = 2;' },
			rebuilt: true,
		});
		host.dispose();
	});

	test('the next query sees a change to info/exclude and a file added with git add -f', async () => {
		const repo = createRepo('excluded');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const EXCLUDE_NEEDLE = 1;\n');
		writeFileSync(join(repo, 'src', 'keep.ts'), 'export const EXCLUDE_NEEDLE = 2;\n');
		writeFileSync(join(repo, '.gitignore'), 'forced.ts\n');
		commit(repo, 'excluded');
		const host = new InstantGrepHost();
		await host.open(repo);
		const answers = async () => {
			const index = await host.search(request(repo, 'grep', 'EXCLUDE_NEEDLE'));
			const scan = await host.search(request(repo, 'grep', 'EXCLUDE_NEEDLE', { enabled: false }));
			return { index: index.text, scan: scan.text, source: index.source };
		};
		const before = await answers();
		writeFileSync(join(repo, '.git', 'info', 'exclude'), 'src/pay.ts\n');
		const excluded = await answers();
		writeFileSync(join(repo, 'src', 'forced.ts'), 'export const EXCLUDE_NEEDLE = 3;\n');
		git(repo, ['add', '-f', 'src/forced.ts']);
		const forced = await answers();
		const both = 'src/keep.ts:1:export const EXCLUDE_NEEDLE = 2;\nsrc/pay.ts:1:export const EXCLUDE_NEEDLE = 1;';
		const keep = 'src/keep.ts:1:export const EXCLUDE_NEEDLE = 2;';
		assert.deepStrictEqual({ before, excluded, forced }, {
			before: { index: both, scan: both, source: 'index' },
			excluded: { index: keep, scan: keep, source: 'index' },
			forced: { index: keep, scan: keep, source: 'index' },
		});
		host.dispose();
	});

	test('a missing cache rebuilds on the next open', async () => {
		const repo = createRepo('rebuild');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const rebuilt = 1;\n');
		commit(repo, 'rebuild');
		const host = new InstantGrepHost();
		await host.open(repo);
		const sha = git(repo, ['rev-parse', 'HEAD']);
		const metaPath = join(repo, '.git', 'nexus', 'crepe', sha, 'metadata.json');
		assert.ok(existsSync(metaPath));
		rmSync(join(repo, '.git', 'nexus'), { recursive: true, force: true });
		await host.open(repo);
		const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { version: number; git_revision: string };
		assert.strictEqual(meta.version, INSTANT_GREP_VERSION);
		assert.strictEqual(meta.git_revision, sha);
		host.dispose();
	});

	test('an indexer crash leaves the host up and the tool call succeeds via the direct scan', async () => {
		const repo = createRepo('crash');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService {}\n');
		commit(repo, 'crash');
		const errors: string[] = [];
		const host = new InstantGrepHost({ builder: async () => { throw new Error('indexer crashed'); }, onError: message => errors.push(message) });
		const first = await host.search(request(repo, 'grep', 'PaymentService'));
		await host.open(repo);
		const second = await host.search(request(repo, 'grep', 'PaymentService'));
		assert.strictEqual(first.source, 'scan');
		assert.strictEqual(second.source, 'scan');
		assert.ok(first.text.includes('PaymentService'));
		assert.ok(second.text.includes('PaymentService'));
		assert.strictEqual(errors.length, 1);
		assert.ok(!existsSync(join(repo, '.git', 'nexus')));
		host.dispose();
	});

	test('a one-file edit is found at once and does not rewrite the loaded commit directory', async () => {
		const repo = createRepo('edit');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const before = 1;\n');
		commit(repo, 'edit');
		const host = new InstantGrepHost();
		await host.open(repo);
		const before = fingerprint(repo);
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const UNIQUE_TOKEN = 1;\n');
		const edited = await host.search(request(repo, 'grep', 'UNIQUE_TOKEN'));
		assert.strictEqual(edited.source, 'index');
		assert.ok(edited.text.includes('src/pay.ts:1:export const UNIQUE_TOKEN = 1;'));
		assert.strictEqual(fingerprint(repo), before);
		host.dispose();
	});

	test('a file created after the index was built is found by Grep and Glob', async () => {
		const repo = createRepo('created');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const listed = 1;\n');
		commit(repo, 'created');
		const host = new InstantGrepHost();
		await host.open(repo);
		writeFileSync(join(repo, 'ghost.ts'), 'export const GHOST_NEEDLE = 1;\n');
		const grep = await host.search(request(repo, 'grep', 'GHOST_NEEDLE'));
		const glob = await host.search(request(repo, 'glob', '**/*.ts'));
		assert.deepStrictEqual([grep, glob], [
			{ source: 'index', text: 'ghost.ts:1:export const GHOST_NEEDLE = 1;' },
			{ source: 'index', text: 'ghost.ts\nsrc/pay.ts' },
		]);
		host.dispose();
	});

	test('a file deleted from the working tree is absent for Grep and Glob', async () => {
		const repo = createRepo('deleted');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const DELETED_NEEDLE = 1;\n');
		writeFileSync(join(repo, 'src', 'keep.ts'), 'export const kept = 1;\n');
		commit(repo, 'deleted');
		const host = new InstantGrepHost();
		await host.open(repo);
		rmSync(join(repo, 'src', 'pay.ts'));
		const grep = await host.search(request(repo, 'grep', 'DELETED_NEEDLE'));
		const glob = await host.search(request(repo, 'glob', '**/*.ts'));
		assert.deepStrictEqual([grep, glob], [
			{ source: 'index', text: 'No matches found.' },
			{ source: 'index', text: 'src/keep.ts' },
		]);
		host.dispose();
	});

	test('a hash collision may add candidates and must not drop a true hit', async () => {
		const repo = createRepo('collision');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService {}\n');
		writeFileSync(join(repo, 'src', 'other.ts'), 'export const untouched = 1;\n');
		commit(repo, 'collision');
		const host = new InstantGrepHost({ buckets: 1 });
		await host.open(repo);
		const result = await host.search(request(repo, 'grep', 'PaymentService'));
		assert.strictEqual(result.source, 'index');
		assert.ok(result.text.includes('src/pay.ts'));
		assert.ok(!result.text.includes('other.ts'));
		host.dispose();
	});

	test('linked worktrees share the common git dir cache', async () => {
		const repo = createRepo('worktree');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export const shared = 1;\n');
		commit(repo, 'worktree');
		const linked = join(root, 'linked-worktree');
		git(repo, ['worktree', 'add', '--detach', linked]);
		assert.strictEqual(await cacheDirectory(repo), await cacheDirectory(linked));
	});

	test('Restricted Mode writes nothing under the git dir', async () => {
		const repo = createRepo('restricted');
		writeFileSync(join(repo, 'src', 'pay.ts'), 'export class PaymentService {}\n');
		commit(repo, 'restricted');
		const host = new InstantGrepHost();
		await host.open(repo, { restricted: true });
		const result = await host.search(request(repo, 'grep', 'PaymentService', { restricted: true }));
		assert.strictEqual(result.source, 'scan');
		assert.ok(result.text.includes('PaymentService'));
		assert.ok(!existsSync(join(repo, '.git', 'nexus')));
		host.dispose();
	});

	function createRepo(name: string): string {
		const repo = join(root, name);
		mkdirSync(join(repo, 'src'), { recursive: true });
		git(repo, ['init', '-b', 'main']);
		return repo;
	}

	function request(repo: string, kind: 'grep' | 'glob', pattern: string, extra?: { enabled?: boolean; restricted?: boolean; paths?: string[] }): IInstantGrepRequest {
		return {
			kind,
			roots: [repo],
			pattern,
			paths: extra?.paths,
			enabled: extra?.enabled !== false,
			restricted: extra?.restricted === true,
		};
	}

	function fingerprint(repo: string): string {
		const sha = git(repo, ['rev-parse', 'HEAD']);
		const dir = join(repo, '.git', 'nexus', 'crepe', sha);
		return ['index.bin', 'postings.bin', 'paths.json', 'metadata.json'].map(name => createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')).join(':');
	}
});

/** One line per file of the comparison table's regex rows: optional, grouped and escaped patterns tell them apart. */
const REGEX_LINES: readonly string[] = [
	'const paymentServiceColorHandler = 1;', 'const paymentServiceColourHandler = 2;',
	'const paymentAlphaServiceHandler = 3;', 'const paymentBravoServiceHandler = 4;', 'const serviceHandlerAlone = 5;',
	'const PaymentServiceHandler = 6;', 'const paymentServicHandler = 7;', 'const paymentServiceeeHandler = 8;',
	'const paymentServiceXHandler = 9;', 'const paymentService]Handler = 10;', 'call(paymentServiceHandler);',
	'call(xpaymentServiceHandlerx);',
];

/** One request of the comparison table and the answer all three ways of answering must give. */
interface ITableRow {
	readonly name: string;
	readonly kind: 'grep' | 'glob';
	readonly pattern: string;
	readonly glob?: string;
	readonly paths?: string[];
	/** Defaults to the fixture checkout alone. */
	readonly roots?: string[];
	/** The answer's lines, in the order the tool writes them. */
	readonly expected: readonly string[];
	/** Which way the index-on run answers; defaults to `index`. */
	readonly source?: 'index' | 'scan';
}

interface ITableAnswer {
	readonly index: string;
	readonly scan: string;
	readonly restricted: string;
	readonly source: 'index' | 'scan';
}

function commit(repo: string, message: string): void {
	git(repo, ['add', '-A']);
	git(repo, ['commit', '-m', message]);
}

function git(repo: string, args: string[]): string {
	return execFileSync('git', ['-c', 'protocol.file.allow=always', '-c', 'user.email=dev@example.com', '-c', 'user.name=Nexus', ...args], {
		cwd: repo,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	}).trim();
}
