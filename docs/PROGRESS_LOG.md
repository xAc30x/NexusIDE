# NexusIDE Progress Log

Each session appends one section. Keep the headings below so later entries stay comparable.

## 2026-11-20 01:23 ET — Cursor-shaped Agent Host

Merged in https://github.com/xAc30x/NexusIDE/pull/13.

### Accomplishments

- New chats in a local folder open on Agent Host Claude. Copilot and Codex stay in the picker.
- Cmd+K uses the existing inline chat zone through Agent Host. `chat.inlineChat.agentHost.enabled` defaults to true and still applies on startup.
- The mode picker has Plan. It is a builtin mode of kind Agent, with id and name `plan`. Selecting it sets the Claude permission mode to `plan`. Switching back to Agent, Ask, or Edit restores `default`. Accepting the existing plan card is what allows file edits.
- The NexusIDE Chat sidebar view and its test are unregistered. The main window uses the Agent Host chat panel.
- `Isolate Chat in Worktree` calls `createDetachedWorktree` when the host can create one. Otherwise it records worktree isolation so the host creates the checkout on the next send of a chat that has not started. A normal send still edits the open folder.
- `pnpm run typecheck-client` passed. Session-default, mode, plan-permission, and worktree tests passed (87). Inline-chat resolver and Agents editor tests passed (22).

### Architectural decisions

- Agent Host in the utility process is the only new-chat orchestrator. The workbench stays the client. No renderer-owned Claude service, no second edit UI, and no new `ChatModeKind`.
- Claude is the computed default only when the host is on, the workspace is a local folder, the Claude provider is enabled and registered, and no managed policy, enforced sandbox, or temporary Local escape hatch says otherwise. Remembered picker choices still win.
- Plan permission changes apply only to Agent Host Claude sessions in the main window. The Agents window keeps its own approvals picker.
- The caller check kept the Claude CLI channel. The Agents window that landed on main still sends through `IAIService`, so `src/vs/platform/ai` and the workbench proxy stay. Only the sidebar registration was removed.
- Isolation stays explicit. `createDetachedWorktree` succeeds only for a creating session that is already pending a worktree. Recording isolation on that success would create a second checkout, so the command does one or the other.

### Fixes

- Remembered Claude selections are stored with `storeUserSelectedSessionType`. `recordUserSelectedSessionType` clears storage when the choice equals the new Claude default.
- Edit stays in the picker with Ask, Agent, and Plan. Plan is hidden when the user turns the tools agent off.

### Blockers

- None for this slice.
- A chat that has already been sent does not move when isolation is recorded. Claude workspace conversion is off, and `createDetachedWorktree` refuses a session that is no longer being created.

### Next steps

- Local tree-sitter and embedding index, as a later Agent Host utility-process worker, with ignore-file rules and trust gating.
- Tab autocomplete, cloud agents, and Debug mode.
- Leave the current Chat panel chrome in place: no shadow window, no new editor zone, and no new status-bar badge.

## 2026-11-29 03:31 ET — Local codebase index

Branch `cursor/agent-host-index-f377`, from `b1120121`. The scope was grilled first: lexical index first, ignore rules modelled on Cursor's, all providers, SQLite storage.

### Accomplishments

- The Agent Host builds a codebase index for each trusted working folder in a `worker_threads` worker (`node/codebaseIndex/`). Ripgrep lists the files, and tree-sitter splits them into one chunk per declared symbol plus 50-line windows over the rest. Chunks are scored with TF-IDF from `base/common/tfIdf.ts`.
- The grammars indexed are TypeScript, TSX, JavaScript, Python, Go, Rust, Java, C and C++ (both parsed with the C++ grammar), and C#. Other files are chunked by lines only.
- The index is stored in SQLite, in `codebase-index.db` next to the host database. Each file's row records its path, modification time, size and content hash, so a restart reads only new and changed files.
- `codebase_search` is a host server tool. Claude, Copilot and Codex all get it through `buildServerToolGroups`. It is deferred, as AGENTS.md I9 requires.
- Results show the file's current lines. They also report when an index is still building, when a folder is over the file limit, and when a folder was skipped because it is untrusted, not local, or the index is turned off.
- A session's folders start indexing when a client opens the session.
- Four settings sync to the host's root config: `chat.agentHost.codebaseIndex.enabled`, `chat.agentHost.codebaseIndex.globalIgnore`, `chat.agentHost.codebaseIndex.maxFiles` (default 50,000) and `chat.agentHost.codebaseIndex.maxFileSize` (default 1 MB).
- Checks run:
  - `pnpm run typecheck-client`, oxlint on the changed files, and `pnpm run valid-layers-check` passed.
  - The Agent Host dependency test passed (2 of 2).
  - The new suite passed (9). The affected host suites, such as `serverToolGroups`, `agentService`, `agentHostServices` and the Claude server tool suites, passed (1847, with 16 pending).

### Architectural decisions

- **Ignore rules:** `.gitignore`, `.ignore` and `.rgignore` apply, plus a default list modelled on Cursor's, the global list, and a root `.cursorignore` and then `.nexusignore`. All are passed to ripgrep as `--ignore-file` files in that order, so a later file can re-include with `!` what an earlier one excludes. Only root-level ignore files are read; no new ignore parser was added.
- **Scope:** the ignore rules decide what is indexed, not what an agent can read. Blocking agent file tools on ignored paths is a separate later slice, with Cursor's documented limit that terminal and MCP tools are not covered.
- **Trust:** an untrusted folder is never read. Revoking trust, or turning the index off, deletes the folder's stored rows. A worktree of an isolated session inherits its repository's trust.
- **Process boundaries:** the worker owns parsing and scoring. The host thread owns listing, change detection, SQLite and trust. Nothing runs in the renderer or the extension host.
- **Ranking:** TF-IDF scores are boosted by symbol name. A symbol named exactly after the query gets 3×; otherwise the boost grows with how much of the query the name covers and how much of the name is query words. A chunk inside a better-ranked chunk of the same file is dropped.

### Fixes

- Tree-sitter is imported by path from a folder the host thread resolves. A worker thread has neither the host's `FileAccess` root nor its module lookup.
- Store reads go through the same queue as writes, so a read never misses a queued delete.
- The SQLite helpers in `sessionDatabase.ts` are exported and reused instead of copied.

### Blockers

- None for this slice.
- `chat.agentHost.codebaseIndex.globalIgnore` changes and file monitor events trigger a full resync: a ripgrep listing plus a stat of each file. That is fine at the default limit but not optimal for very large repositories.
- The CLAUDE.md lint command is out of date on 1.147. Lint is `node build/oxlint.ts <files>`. A single node test file runs with `pnpm exec mocha test/unit/node/index.js --delay --ui=tdd --exit --run <file>`, because `pnpm run test-node -- --run` forwards the literal `--` and runs every test.

### Next steps

- v2 of the index: embeddings from the host's llama.cpp server, mixed with the lexical scores.
- Debug mode (slice 2), then Tab autocomplete (slice 3), which will reuse these ignore rules, then cloud agents (slice 4).

## 2026-11-29 20:30 ET — Instant Grep

Branch `Claude/eager-maxwell-a6423e`, replacing xAc30x/NexusIDE#15. The PR's commit was rebased onto `61ff9c04` and then reworked.

### Accomplishments

- Grep and Glob in Copilot, Claude and Codex go through one Agent Host service, `IInstantGrepService`. Index Repositories for Instant Grep (`chat.instantGrep.indexRepositories`) defaults on.
- Each git commit is indexed once, in a worker thread, under `.git/nexus/crepe/<sha>/` in the common git dir, so linked worktrees share it. On this repository (21,511 files, 276 MB of text) the build took 17–19 s, and the Agent Host's event loop never stalled more than 68 ms during the build or 57 ms during queries.
- Every query lists the worktree layer from git, so an edit or a new file is found by the next query. Candidate files are matched by the bundled ripgrep, the same engine as the direct scan.
- With the page cache evicted, an index query took 167–193 ms and the direct scan 725–761 ms. With a warm cache the direct scan was faster (110–140 ms against 170–300 ms), because listing the worktree layer costs about 100 ms per query.
- Instant Grep tests: 19 passing. The full Agent Host Node suite passed 15,644 tests before four expectations on main were updated to include `grep` and `glob` (three in `codexCreateChat.test.ts`, one in `copilotAgent.test.ts`); those suites now pass. Type check, oxlint on the changed files and the layers check passed.

### Architectural decisions

- Workspace Trust keeps its default. PR #15 had turned it off for every folder; that change was dropped. Restricted Mode runs no git and writes nothing, and the direct scan answers.
- Git runs without `safe.directory=*`, with optional locks off and without the fsmonitor hook.
- The ignore rules are the codebase index's: its default list, the global ignore setting, `.gitignore`, and the root `.cursorignore` then `.nexusignore`. A literal `!path` in `.nexusignore` brings a gitignored file back; wildcard negations of gitignored files do not.
- The direct scan answers until an index is built, when the pattern has no literal of four or more characters, for case-insensitive searches, and for nested checkouts that are not submodules.

### Fixes

- PR #15 built the index on the first query, on the Agent Host thread, with one `git` process per file; on this repository that blocked for about seven minutes and then crashed. It also kept one snapshot per repository, so later edits and new files were never found, and its literal extraction dropped true hits for patterns such as `(a|b)c` and `\x50`.

### Blockers

- None in code. Instant Grep was not exercised in the running app, which needs a signed-in model.

### Next steps

- Skip the per-query git listing when the file monitor reports no change, so warm-cache queries beat the direct scan.

## 2026-12-01 03:22 ET — Code-OSS 1.148.0 and the upstream release check

Branch `Claude/vscode-1.148.0`, from `8370ce52`.

### Accomplishments

- The base moved from Code-OSS 1.147.0 to 1.148.0 (`661626d0e72f97806550790a98fb87116c9db825`), released on November 25. The 1.147.0 tag fetched from Microsoft matched the commit in `UPSTREAM.md`.
- The upstream changes (2,746 files) were applied with a three-way merge. Eight files had conflicts:
  - The Markdown editor stays on `0.0.2-187` (upstream has 184). The lockfile is upstream's, with that bump carried in.
  - The codebase index settings and upstream's new Keep Awake setting sit side by side in `agentHostSchema.ts`. The codebase index warm-up and upstream's built-in skill providers are both registered in `agentHostContributions.ts`.
  - Upstream removed `ICopilotApiService` from `CopilotSessionLauncher`, so the launcher and its test helpers keep only the added `IInstantGrepService`.
  - Upstream renamed `@github/copilot-sdk` to `@microsoft/copilot-sdk` and moved tool definitions to `tools.definitions`. `copilotInstantGrepTools.ts` and the Instant Grep test expectations follow both.
- After the update, the NexusIDE changes touch the same 172 files on 1.148.0 as on 1.147.0. In the 28 files that both sides change, the lines NexusIDE adds are identical before and after. Only the upstream lines they replace moved: the Markdown editor's 179 became 184, and the `tools.definitions` shape changed.
- Upstream's new `constants.test.ts` case about hidden local chats expects Copilot as the default. It now runs twice. With Claude turned off it keeps upstream's expectations unchanged. With Claude on, the default and the next chat are Agent Host Claude, and nothing is remembered.
- `build/upstream.ts` has three commands. `check` compares `UPSTREAM.md` with the latest release. `apply` fetches both tags at depth 1 into `refs/upstream/<tag>`, checks the recorded commit and applies the upstream changes. `verify` compares the NexusIDE file list on the two bases. All three read the left-out paths from the `UPSTREAM.md` table.
- `.github/workflows/upstream-release-check.yml` runs `check` every Monday and opens an issue for a newer release.
- Checks run:
  - `pnpm install --frozen-lockfile` passed.
  - `pnpm run typecheck-client` and `pnpm run valid-layers-check` passed. oxlint passed on the new script and the conflicted files.
  - The Copilot launcher, Copilot agent, Agent Host contributions, Instant Grep, codebase index and server tool group suites passed (1,446, with 1 pending).
  - Every NexusIDE common and node test file passed (25 files). The chat defaults file passed 73 tests after the change above. Every NexusIDE browser and Electron test file passed on Electron 43.8.10 (7 files, 66 tests).
  - Two upstream canvas tests make a folder in the home directory, and Electron needs its own sandbox, so those tests and `pnpm install` ran outside the agent sandbox.
  - `check` ran against GitHub, and also from a folder holding only the workflow's sparse checkout. `verify` ran on this update.
  - `apply` ran end to end in a scratch clone of `8370ce52`. Its patch was byte-identical to the one built by hand, the same eight files conflicted, and every other file matched the update commit.

### Architectural decisions

- The update stays one commit, as before. The tooling and documentation are a separate commit.
- No `microsoft/vscode` remote is added. The tags are fetched by URL into `refs/upstream/`, so no other worktree's config changes and Microsoft's history is not downloaded.
- The lockfile is never merged by hand. The upstream file is taken and the NexusIDE dependency changes are carried into it.
- The workflow only reports. Applying a release needs conflict resolution and checks, so it stays a manual step.

### Fixes

- `copilotInstantGrepTools.ts` imported the renamed SDK package and would not have type-checked on 1.148.0.

### Blockers

- None for the update. The agent sandbox keeps `.vscode/` read-only, so the three small upstream changes there (one removed setting in `.vscode/settings.json` and a milestone string in each of the two endgame notebooks) were applied from a normal terminal in a separate commit. `.vscode/` now matches 1.148.0.
- `pnpm run typecheck` in `build/` fails on main as well as here, because `build/azure-pipelines/common/workspaceImage.ts` and its test import `.github/workflows/workspace_image/image.ts`, which the snapshot leaves out.
- The workflow has not run on GitHub yet.

### Next steps

- Make `build/` type-check without the left-out workflow files.

## 2026-12-01 06:05 ET — Test gate

Branch `Claude/app-shipping-strategy-14d85c`, rebased onto `a7f57486` (Code-OSS 1.148.0). First item of Pass 0 in the ship-pass checklist (public download, Linux and Windows).

### Accomplishments

- `pnpm run check` (`build/nexus/check.ts`) is the NexusIDE test gate. It runs the `src/` and `build/` type checks, the layers check, the build tests, `pnpm run build-fast --client-only`, `pnpm run test-node`, and the Electron runner on `vs/{workbench/contrib/nexusChat,platform/ai}/test/**`. All steps run even after a failure, a summary follows, and the exit code is 1 if any step failed. `--list` prints the steps; `--skip a,b` is for local reruns only.
- `build/` type-checks again (the next step of the 1.148.0 entry). It had 3 errors from one cause: `.github/workflows/workspace_image/` was left out with Microsoft's workflows, and the build scripts import it. The left-out row in `UPSTREAM.md` is now `.github/workflows/*.yml`, and the six other upstream files of the folder are copied unchanged from upstream `661626d0` (each matches upstream's git hash and mode). `build/upstream.ts` turns the row into a pathspec, so later updates keep these files in step; NexusIDE's `upstream-release-check.yml` is still left out of its comparisons.
- Full gate run on 1.148.0, on this machine (8 cores, 7 GB), outside the Claude sandbox: every step passed in 625 s. Client type check 75 s, build type check 2 s, layers 99 s, build tests 28 s (1,852 passing, none failing), compile 19 s, Node unit tests 382 s (33,710 passing, 237 pending), Electron 20 s (195 passing).
- Mutation checks: a type error in a nexusChat file and in a build script each failed the right step with exit code 1; a stale not-applicable entry failed the build tests step.

### Architectural decisions

- **Not applicable, not skipped silently:** the 19 build tests that read Microsoft's CI workflows are listed by name in `NOT_APPLICABLE` with a reason, printed on every run, and mirrored in `UPSTREAM.md`. They are left out with `--test-skip-pattern`; the other 22 tests of their 4 files run. The gate fails if a listed file or test name no longer exists.
- The build test globs are read from `build/package.json`'s `test` script, so the gate runs the same files as upstream. The gate fails if that script changes shape.
- The Electron runner passes when its glob matches nothing, so the gate's Electron step first checks that NexusIDE test files match in `out/` (19 do).
- Upstream's `test` script, which fails on purpose, is left as it is.
- Lint is not in the gate yet; nexusChat has 15 oxlint findings that were already there (PR #20).

### Fixes

- The Instant Grep comparison test takes 4.6 s alone but 22 s late in a full `test-node` run, past the suite's 20 s. It has its own 60 s timeout; its assertions are unchanged.
- This worktree's `node_modules` and Electron did not match the lockfile (`@github/copilot-sdk` missing, Electron 43.8.10 instead of 43.8.9). `pnpm install --frozen-lockfile` and `scripts/test.sh` fixed them.

### Blockers

- None in code.
- Inside the Claude sandbox, 108 Node unit tests fail (tests that use local HTTP servers, IPC sockets, file locks or the MAC address), Electron cannot start its own sandbox, and the build test `cloudSandbox` cannot take the pnpm store lock. Run the gate outside it.
- The gate has not run on Windows yet.

### Next steps

- Run `pnpm run check` on every pull request, on Linux and Windows. GitHub's Linux runners need a display (xvfb) and a working Chromium sandbox for the Electron step.

## 2026-12-02 04:11 ET — One engine, upstream windows (Agents window rework, Stage 2)

Branch `Claude/agent-window-architecture-0ab3d9`, on `3f8a5570`. Stage 2 of the Agents window rework; Stage 1 (the spike) passed with #26.

### Accomplishments

- ADR 0003 (`docs/adr/0003-one-engine-upstream-windows.md`) records the four rules every task is checked against: one engine (Agent Host), upstream owns the windows, NexusIDE owns the seams, hide exactly what is meant.
- `chat.disableAIFeatures` is no longer turned on by default. A new profile now has the Agent Host, the chat and the Agents window. NexusIDE turns off three narrower things instead: the Copilot Sign In button in the title bar (`chat.titleBar.signIn.enabled`), the GitHub sign-in on the Welcome page, which now offers the Agents window (`chat.welcomePage.signIn.enabled`), and the first-run onboarding that opened on a GitHub Copilot sign-in step (`workbench.welcomePage.experimentalOnboarding`).
- The Agents window preselects Claude for a new session. The local Agent Host provider lists Claude first; the host still registers Copilot first, and a type the user picked is still remembered. The editor-window chat already defaulted to Claude (#13).
- Checked in the running app with an empty profile and no GitHub sign-in: the chat panel is on Claude, the Welcome page shows "Try out the new Agents window", the Agents window opens with Claude preselected, and Claude answered a prompt there.
- Tests: the targeted suites pass (`NexusChatConfiguration`, `LocalAgentHostSessionsProvider`, `getComputedDefaultSessionType`, the session type picker), with no failures. Two upstream test expectations in `localAgentHostSessionsProvider.test.ts` changed for the new order only (Claude before Copilot); a new test covers the order with Codex. `pnpm run typecheck-client` and oxlint on the changed files pass. A wider run over the Agent Host and sessions suites had 20 failures; the same suites fail without these changes (timeouts in DOM layout tests, and `ChatViewSessionsGate` expecting a local chat where NexusIDE's Claude default applies), so they were already there.

### Architectural decisions

- The Claude-first order lives in one override in `localAgentHostSessionsProvider.ts`, not in the base provider or the host's registration order, so remote hosts and the host's default provider are unchanged. The reordered list is cached per input list, because the base provider skips work when the agents list is unchanged by reference.
- `openToWelcomeMainPage` in `product.json` was tried and left out: it also shows a footer saying NexusIDE collects usage data, which it does not.

### Blockers

- None in code. With AI features on, these Copilot prompts show again; none has a switch narrower than `Setup.hidden`, which also turns off the Agents window: the status bar Copilot icon and Sign In, "Set up Copilot" in the chat and the accounts menu, the "Use AI features with Copilot for free" walkthrough step, and the "Sign in to use Agents" dialog the first time the Agents window opens (it has "Continue Without Signing In").
- Until Stage 3, the old NexusIDE Agents window buttons sit next to upstream's.

- Ctrl+K in the editor still opens the NexusIDE inline edit prompt with AI features on.

### Next steps

- Pass 0: run `pnpm run check` on every pull request, on Linux and Windows, before Stage 3's large deletion.
- Stage 3: delete the custom Agents window and its chat stack.
- Hide the leftover Copilot prompts with a NexusIDE condition on each gate. The permission picker's "Copilot asks before running tools" text belongs to Stage 4 branding.
- In a packaged build, check that the Claude SDK is stamped (`agentSdks`); without it Claude is not registered and the windows fall back to Copilot.
- The `ChatViewSessionsGate` test expects a local chat where NexusIDE defaults to Claude; update it for the Claude default.

## 2026-12-02 06:34 ET — Pull request checks on Linux and Windows

Merged in https://github.com/xAc30x/NexusIDE/pull/29. Pass 0: the test gate now runs on every pull request to `main` and every push to `main`.

### Accomplishments

- `.github/workflows/nexus-check.yml` runs `pnpm run check` on `ubuntu-24.04` and `windows-latest`. The checks report as "NexusIDE check / Linux" and "NexusIDE check / Windows". There is no paths filter, so both always report.
- The setup reuses upstream's composite actions in `.github/actions`: pnpm, the Linux packages, the pnpm store cache and Electron. Linux allows Chromium's sandbox and starts an X server on `:10`, as upstream's `pr-linux-test.yml` does. Windows runs `pnpm run preinstall` before installing, as `pr-win32-test.yml` does.
- Pushes to `main` save the pnpm store and Electron caches, and pull requests read them. With the caches, the Linux job took about 10 minutes instead of 19, and the Windows job about 17.
- First full run on Windows. Both type checks, the layers check, the compile, 33,688 Node unit tests and the NexusIDE Electron tests pass there.

### Architectural decisions

- The gate runs the build tests on Linux only, as upstream's Compile & Hygiene job does; 14 of them assume POSIX paths and file modes. A step now carries the platforms it does not run on and why, the gate prints the reason, and a test keeps the build tests the only such step.
- Absolute Instant Grep results use the platform's separators. On Windows the index wrote `C:/...` and the Direct scan `C:\...`; the Direct scan is the reference (ADR 0002), so `reportPath` normalizes.

### Fixes

- The Instant Grep table test wrote `src/nul.dat`, a name Windows reserves; it is `zero-byte.dat` now.
- The Instant Grep worktree test compared the temp folder's 8.3 short name with the long path git reports; the test root is the long path now.
- The codebase index test deleted its temp folder while the store was still closing its database; the teardown retries until the close completes.

### Blockers

- None. One `cloudSandbox` build test failed once locally while Corepack downloaded pnpm and passed alone; it passed on GitHub.

### Next steps

- Make both checks required for merging to `main` (a repository setting).
- Stage 3 of the Agents window rework: delete the custom Agents window and its chat stack.

## 2026-12-02 08:29 ET — Delete the custom Agents window (Agents window rework, Stage 3)

Branch `Claude/bold-proskuriakova-929602`, on `70dff5b3`. Stage 3 of the Agents window rework (ADR 0003): the Agents window and the editor-window chat are upstream's, both on the Agent Host.

### Accomplishments

- Deleted the custom NexusIDE Agents window of #11 and #12 and its chat stack: 20 files, about 5,750 lines. That is the Agents editor and shell, its document and document service, the window coordinator (`BroadcastChannel`), the chat widget, model, code blocks, preview and problems, the account status bar entry, `nexusChat.css`, and their tests. Before deleting, a search of the whole repository confirmed that only these files, `nexusChat.contribution.ts` and `workbench.desktop.main.ts` used them, including their command, context key, editor and status bar IDs.
- Gone from the app: the "Agent" and "IDE" title bar buttons, the second "Open Agents Window" command (upstream's is the only one now), "Go to IDE Window", the simulated "Sign In" command and the account status bar entry.
- Kept: the Ctrl+K inline edit, `IAIService`, the NexusIDE setting defaults, and `testAIService.ts`, which the inline edit tests use.
- A cleanup removes the old window's data (`nexus.agents.document` in application storage) on every start; removing a missing key does nothing. A "NexusIDE Agents" tab left open in a window is dropped when the window restores, because no editor type is registered for it any more.
- Checked in the running app, in a throwaway copy of the dev profile: no Agent or IDE buttons, the chat panel is on Claude, the command palette has one "Open Agents Window", and it opens upstream's Agents window with Claude preselected.
- Tests: `pnpm run typecheck-client`, the layers check, the build type check and oxlint on the changed files pass. Outside the sandbox, the build tests (1,853), the Node unit tests (33,671 passing) and the NexusIDE Electron tests (128) pass. Inside the agent's sandbox, 111 tests failed that open sockets, take the pnpm store lock or start Chromium's sandbox; they pass outside it.

### Architectural decisions

- NexusIDE still changes the same upstream files: `workbench.desktop.main.ts` now imports one NexusIDE contribution instead of three. `node build/upstream.ts verify` applies only during an upstream update, so it was not run.
- The storage cleanup has no "done" marker key, since that would be one more stale key.

### Blockers

- None. The Copilot prompts listed under Stage 2 still show.

### Next steps

- Hide the leftover Copilot prompts with a NexusIDE condition on each gate: the status bar icon, "Set up Copilot", the walkthrough step and the "Sign in to use Agents" dialog.
- Stage 4: brand the Agents and editor window switch.
- When Ctrl+K moves onto the Agent Host: `IAIService.respondToPermission` and the types `AIExecutionMode`, `AIPermissionDecision`, `IAIProviderInfo`, `AIStreamChunk`, `IAIStreamDelta` and `IAIStreamReadResult` were used only by the deleted chat; Ctrl+K uses the rest.

## 2026-12-19 — Ctrl/Cmd+L leaves New Chat inside the chat (DEV-14)

Branch `claude/charming-knuth-epvarh`. Brings the Ctrl/Cmd+L binding in line with DEV-14's decision of 2026-12-06.

### Accomplishments

- Ctrl/Cmd+L in a code editor (or anywhere outside a chat session) still opens and focuses the chat, and still beats Expand Line Selection while the editor has text focus.
- Inside a chat session, the NexusIDE Open Chat rule no longer applies, so upstream New Chat keeps Ctrl/Cmd+L (`inChat` and not `inChatEditor`).
- Expand Line Selection keeps its Command Palette entry; only its editor Ctrl/Cmd+L is outranked. Users can rebind either command in Keyboard Shortcuts.
- Tests: the "beats New Chat" test is replaced by one that expects New Chat inside a chat session, plus one that checks Open Chat does not run there. The test's New Chat stub now mirrors upstream's `when`.

### Architectural decisions

- Kept the binding outside chat sessions generally, not only on `editorTextFocus`, so Ctrl/Cmd+L from the terminal or explorer still opens chat, as before.
- No upstream files changed.

### Blockers

- None.

### Next steps

- Check in the running app: Ctrl/Cmd+L in an editor focuses chat; Ctrl/Cmd+L in the chat input starts a new chat.
