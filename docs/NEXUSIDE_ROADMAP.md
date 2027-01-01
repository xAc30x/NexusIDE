# NexusIDE roadmap

This is the NexusIDE roadmap: the plan for building NexusIDE itself. It is not the Task board for an app you open inside NexusIDE.

Snapshot date: 2026-12-23. Branch: `claude/charming-knuth-epvarh`. Base: Code-OSS 1.148.0.

## Import into Notesnook

1. Open Notesnook on the web or desktop.
2. Go to Settings > Import & export > Notesnook Importer.
3. Select Markdown.
4. Drop this `.md` file, then click Start importing.

Notesnook imports GitHub-flavored Markdown, including task lists and tables. After import, tick boxes in Notesnook as modules finish. Keep this file in the repo as the source of truth, then re-import or paste updates when the board changes.

## How to use this roadmap

- Work one Ready module at a time unless a module says it can run beside another.
- A module is Done only when every acceptance box is checked, the listed verify commands passed, and you approved it.
- Dependencies beat priority. A Critical module stays Locked until its dependencies are Done.
- Park new bugs and ideas in the backlog. Do not grow the current module.

Status key:

- Done: shipped in this tree and matches the grilled v1 bar for that module
- Partial: present, but missing grilled behavior
- Ready: unlocked and not started, or started and unfinished
- Locked: waiting on another module
- Later: out of v1 on purpose

## Status board

| ID | Module | Milestone | Priority | Status |
| --- | --- | --- | --- | --- |
| F1 | Rebrand and upstream tracking | Foundation | Critical | Done |
| F2 | One engine, two windows | Foundation | Critical | Done |
| F3 | Claude-first agents and providers | Foundation | Critical | Done |
| F4 | Chat modes and Cursor chords | Foundation | High | Done |
| F5 | Ctrl+K on the Agent Host | Foundation | High | Done |
| F6 | Lexical index and Instant Grep | Foundation | Critical | Done |
| F7 | Worktree isolation | Foundation | High | Done |
| F8 | Test gate on Linux and Windows | Foundation | Critical | Done |
| B1 | Project grill and Task board, first slice | Board | Critical | Partial |
| B2 | Align the board with the grilled product | Board | Critical | Ready |
| B3 | Board rules: one Module, Locked, approve Done | Board | Critical | Locked |
| C1 | Hide leftover Copilot prompts | Core loop | High | Partial |
| C2 | Tab autocomplete | Core loop | High | Missing |
| C3 | Embeddings on by default | Core loop | High | Partial |
| P1 | Windows user installer | Ship | Critical | Locked |
| P2 | v1 gate on the app you are building | Ship | Critical | Locked |
| L1 | Issues backlog | Later | Low | Later |
| L2 | Cloud agents | Later | Low | Later |
| L3 | Linux and macOS installers | Later | Medium | Later |
| L4 | Cursor chrome and branding polish | Later | Low | Later |

Current module: **B2 Align the board with the grilled product**.

## Purpose

NexusIDE is a Cursor-class AI IDE for you first. Other users come later.

It keeps Cursor's core loop: folder tree, edits, multiple chats and agents, Agents window plus Editor window. It skips Cursor-only chrome and cloud work that does not change how you build.

It adds the job Cursor does not do: plan the open app, see what is done, in progress, and still needed, and delegate work to agents. The Agents window leads. The Editor window builds.

v1 is a Windows desktop app you start from the Start menu, not from a terminal.

## Architecture rules

These rules already govern the repo. A module that breaks one needs a new ADR first.

1. One engine. Every AI surface runs on the Agent Host. One session store. A chat started in one window is the same chat in the other.
2. Upstream owns the windows. Do not fork `src/vs/sessions` or the chat UI.
3. NexusIDE owns the seams: Claude first, sign-in, context tools, defaults, name, and NexusIDE views around the upstream Agents window.
4. Hide exactly what is meant. Never use `chat.disableAIFeatures` to hide Copilot.
5. Untrusted folders stay in Restricted Mode. No Project grill, no plan write, no index, no embeddings.
6. Keep chat, Agent Host, Claude adapter, and inline diff in separate modules. Do not let one reach into another's internals.

Source: `docs/adr/0003-one-engine-upstream-windows.md`, `docs/adr/0001-instant-grep.md`, `docs/adr/0002-search-scope.md`.

Note: ADR 0003 still says Ctrl+K runs on `IAIService`. The current tree already moved Ctrl+K onto the Agent Host. Treat the code as current and update the ADR in a later docs pass.

## Vocabulary conflict

Two glossaries now disagree. Do not mix them.

`CONTEXT.md` records the grilled product language from 2026-12-23:

- Workspace board
- Milestone, Module, Task, Issue
- Module status: Locked, Ready, In Progress, Done
- You approve Done

`docs/glossary.md` records the landed Agents window language:

- Project grill, Project plan, Task board, Delegate, Task grill, Task branch
- Plan file: `docs/PROJECT_PLAN.md`
- Task status: Ready, In progress, Review, Done
- Done means the pull request merged

Until B2 lands, use `docs/glossary.md` when reading current code, and use this roadmap when deciding what v1 still owes.

## Product decisions locked on 2026-12-23

- Primary user: you. Public users later.
- Cursor relationship: match the core loop, then add the board and delegation job.
- First desktop platform: Windows only.
- Board first, packaging after the loop works.
- Claude is the default agent. Copilot and Codex stay. BYOK chat models are allowed. BYOK models are not full Claude-class agents.
- Agents window leads. Editor window builds.
- AI drafts the board. You approve Task Done and Module Done.
- You may delegate a whole Module or one Task.
- Several Tasks in the same Module may run together. Only one Module at a time.
- The AI picks the next Ready Module. You can override. A Locked Module cannot start.
- Restricted Mode writes nothing.
- Tab autocomplete is in v1, including multi-line and next-edit suggestions.
- Embeddings are on by default in v1. Bundle the model in the Windows installer. Update the model only with an app update. If embeddings are not ready, fall back to lexical search and Instant Grep.
- Keep today's Ctrl+K in v1. It already runs on the Agent Host in this tree.
- Hide leftover Copilot prompts before packaging.
- First Windows build: user installer, Start menu shortcut, no admin required.
- v1 gate: full loop on the app you are actually building.

## Milestone 1: Foundation

This milestone is the Cursor-class IDE loop that already runs from source.

### F1. Rebrand and upstream tracking

Status: Done
Priority: Critical
Depends on: none

Goal: NexusIDE is a named Code-OSS product that can take weekly upstream updates.

Acceptance:

- [x] `product.json` names the app NexusIDE
- [x] `UPSTREAM.md` records the Code-OSS base
- [x] `node build/upstream.ts check` can look for a newer release

### F2. One engine, two windows

Status: Done
Priority: Critical
Depends on: F1

Goal: Agents window and Editor window share one Agent Host.

Acceptance:

- [x] Custom Agents window removed
- [x] Upstream Agents window opens
- [x] Editor chat and Agents window use the Agent Host
- [x] ADR 0003 records the four rules

### F3. Claude-first agents and providers

Status: Done
Priority: Critical
Depends on: F2

Goal: A new local chat starts on Claude. Other providers remain available.

Acceptance:

- [x] Claude is the default in the Editor window
- [x] Agents window lists Claude first
- [x] Copilot and Codex stay in the picker
- [x] Claude can use claude.ai login or an API key

### F4. Chat modes and Cursor chords

Status: Done
Priority: High
Depends on: F3

Goal: Ask, Agent, Plan, and Debug work, with Cursor-like chat keys.

Acceptance:

- [x] Ask, Agent, Plan, and Debug exist
- [x] Shift+Tab cycles modes in chat
- [x] Cursor-like chat chords are bound
- [ ] Plan mode isolates context the way Debug does

Plan isolation is still Partial in `docs/CURSOR_PARITY.md`. It does not block v1 unless you raise it.

### F5. Ctrl+K on the Agent Host

Status: Done
Priority: High
Depends on: F2

Goal: Inline edit uses the one engine.

Acceptance:

- [x] Ctrl+K opens the inline edit box
- [x] Request goes through Agent Host `requestInlineEdit`
- [x] No Claude CLI fallback
- [x] Accept / Reject diff path exists

### F6. Lexical index and Instant Grep

Status: Done
Priority: Critical
Depends on: F2

Goal: Agents can search the open repo locally.

Acceptance:

- [x] Tree-sitter + TF-IDF + SQLite index
- [x] Instant Grep shared by agents
- [x] Trust gating and ignore files
- [x] Restricted Mode does not index

### F7. Worktree isolation

Status: Done
Priority: High
Depends on: F3

Goal: A chat can work in an isolated checkout.

Acceptance:

- [x] Isolate Chat in Worktree exists
- [x] Task Delegate creates a Task branch worktree

### F8. Test gate on Linux and Windows

Status: Done
Priority: Critical
Depends on: F1

Goal: Pull requests run the NexusIDE check.

Acceptance:

- [x] `pnpm run check` exists
- [x] `.github/workflows/nexus-check.yml` runs on Linux and Windows

## Milestone 2: Board

This milestone is the new product job: plan, track, and delegate work on the open app.

### B1. Project grill and Task board, first slice

Status: Partial
Priority: Critical
Depends on: F2, F3

Goal: A trusted folder can be grilled, planned, and delegated from the Agents window.

What already exists in `src/vs/workbench/contrib/nexusAgents/`:

- Project grill on an incomplete trusted folder
- Task board view
- Plan stored at `docs/PROJECT_PLAN.md`
- Delegate starts a Task grill on a Task branch
- Restricted Mode refuses grill and plan write

Acceptance still open against the grilled product:

- [x] Agents window can show a board
- [x] Restricted Mode does not write a plan
- [x] Delegate starts a new agent thread
- [ ] Plan lives where the grilled product said it should, or B2 records a new decision
- [ ] Board language matches one glossary

### B2. Align the board with the grilled product

Status: Ready
Priority: Critical
Depends on: B1

Goal: One board model. No silent drift between the 2026-12-23 grill and the landed Task board.

Decide and implement these gaps:

- Storage: grilled decision was `.nexuside/` with board files committed. Landed code uses `docs/PROJECT_PLAN.md`.
- Nesting: grilled decision was Milestone, then Module, then Task. Landed plan is Module, then Task, with no Milestone.
- Done: grilled decision was AI proposes, you approve. Landed Task becomes Done when the pull request merges.
- Delegation: grilled decision was Module or Task. Landed Delegate is Task-only.
- First run: grilled decision was AI drafts Milestones, Modules, and Tasks. Landed Project grill is a short fixed interview.

Acceptance:

- [ ] One glossary is canonical
- [ ] Storage path is decided and implemented
- [ ] Milestone / Module / Task nesting matches the decision
- [ ] Done requires your approval
- [ ] You can delegate a Module or a Task
- [ ] First-run draft matches the decision
- [ ] Restricted Mode still writes nothing
- [ ] Tests cover plan parse, Restricted Mode, and Delegate

Verify:

- `pnpm run typecheck-client`
- targeted `nexusAgents` unit tests
- `pnpm run check` before calling the module Done

### B3. Board rules: one Module, Locked, approve Done

Status: Locked
Priority: Critical
Depends on: B2

Goal: The board can lead development without lying about progress.

Acceptance:

- [ ] Only one Module can be In Progress
- [ ] Several Tasks in that Module can run together
- [ ] A Module stays Locked until its dependencies are Done
- [ ] The AI may pick the next Ready Module
- [ ] You can override the pick
- [ ] A Locked Module cannot start
- [ ] AI can propose Task Done and Module Done
- [ ] You approve Done
- [ ] Delegated chat opens in the Agents window

## Milestone 3: Core loop gaps

These gaps must close before the Windows installer.

### C1. Hide leftover Copilot prompts

Status: Partial
Priority: High
Depends on: F2

Goal: A Start-menu launch does not ask you to set up Copilot.

Already hidden by NexusIDE defaults:

- Title bar GitHub sign-in
- Welcome page GitHub sign-in
- First-run Copilot onboarding

Still to verify in the running app, and hide with the narrowest setting if they still show:

- [ ] Status bar Copilot icon / Sign In
- [ ] Set up Copilot in chat and accounts
- [ ] Copilot walkthrough step
- [ ] Sign in to use Agents dialog
- [ ] `chat.disableAIFeatures` stays off

### C2. Tab autocomplete

Status: Missing
Priority: High
Depends on: F3, F6

Goal: Cursor-like Tab in the Editor window.

`docs/CURSOR_PARITY.md` marks Tab Partial. This tree has no NexusIDE Tab provider. Treat it as Missing until a provider lands.

Acceptance:

- [ ] Ghost text in the editor
- [ ] Tab accepts the suggestion
- [ ] Multi-line suggestions
- [ ] Next-edit suggestions
- [ ] Works with Claude
- [ ] Respects trust and ignore rules
- [ ] Does nothing useful in Restricted Mode

### C3. Embeddings on by default

Status: Partial
Priority: High
Depends on: F6

Goal: Meaning search works without extra setup, and never blocks the agent.

Today embeddings mix in only when `chat.agentHost.codebaseIndex.embeddingsUrl` or `NEXUS_CODEBASE_EMBEDDINGS_URL` is set.

Acceptance:

- [ ] Lexical index still works with embeddings off
- [ ] Embeddings mix with TF-IDF when the model is ready
- [ ] Missing, downloading, or failed model falls back to lexical search and Instant Grep
- [ ] Restricted Mode does not embed
- [ ] Windows installer bundles the model (P1)
- [ ] Model updates only with a NexusIDE app update

C3 can start the runtime and fallback before P1. Bundling waits for the installer.

## Milestone 4: Ship

### P1. Windows user installer

Status: Locked
Priority: Critical
Depends on: B3, C1, C2, C3

Goal: You can install NexusIDE and start it from the Start menu.

Acceptance:

- [ ] User installer, no admin required
- [ ] Start menu shortcut
- [ ] Desktop icon optional
- [ ] Claude SDK stamped so Claude registers in the packaged build
- [ ] Embedding model bundled
- [ ] App opens without a terminal
- [ ] Agents window and Editor window both open
- [ ] Claude can sign in or take an API key
- [ ] Leftover Copilot setup prompts stay hidden

There is no NexusIDE publish workflow in `.github/workflows/` today. Pass 0 is the test gate only.

### P2. v1 gate on the app you are building

Status: Locked
Priority: Critical
Depends on: P1

Goal: v1 is real only when you can run the full loop on your own app.

Acceptance:

- [ ] Install from the Windows user installer
- [ ] Open the app you are actually building
- [ ] AI drafts the board
- [ ] You approve the board
- [ ] Delegate one Task
- [ ] Review the work in the Editor window
- [ ] Approve Task Done
- [ ] Tab suggestion appears and accepts
- [ ] Embeddings search returns a meaning match, or falls back cleanly
- [ ] Untrusted folder writes no board, index, or embeddings

## Later

These stay off the v1 board.

### L1. Issues backlog

Status: Later
Priority: Low

Bugs, chores, and requests. Not Modules. Not Tasks.

### L2. Cloud agents

Status: Later
Priority: Low

Skipped with other Cursor cloud work.

### L3. Linux and macOS installers

Status: Later
Priority: Medium

Darwin IDs exist in `product.json`. No macOS release work is in v1. Linux CI exists. A Linux desktop download is not v1.

### L4. Cursor chrome and branding polish

Status: Later
Priority: Low

Permission picker copy is partly agent-neutral. Full Cursor-identical chrome is not a v1 gate.

## Backlog

- Update ADR 0003 so it no longer says Ctrl+K is on `IAIService`.
- Refresh `docs/PROJECT_PROFILE.md`. It is stale on Ctrl+K, Debug, Tab, Copilot hiding, and audience.
- Refresh `docs/CURSOR_PARITY.md` Tab row after C2 is judged against the tree.
- Make "NexusIDE check / Linux" and "NexusIDE check / Windows" required on `main`.
- Plan-mode context isolation.
- Cursor Rules UX polish.
- MCP gallery polish.
- Hooks events that are still discovery-only.

## Suggested build order

1. B2 Align the board with the grilled product
2. B3 Board rules
3. C1 Hide leftover Copilot prompts
4. C2 Tab autocomplete
5. C3 Embeddings runtime and fallback
6. P1 Windows user installer, including bundled embedding model
7. P2 v1 gate on the app you are building

C1, C2, and C3 can proceed after B2 if you want parallel core-loop work. P1 stays Locked until B3, C1, C2, and C3 are Done.

## Verify commands

Run from the repo root in PowerShell.

```powershell
pnpm run typecheck-client
```

```powershell
pnpm run valid-layers-check
```

```powershell
pnpm run check
```

```powershell
.\scripts\code.bat
```

A module that touches node-side workbench or platform code also needs `npm run test-node`.
