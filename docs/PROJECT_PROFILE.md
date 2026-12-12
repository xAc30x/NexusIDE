# NexusIDE project profile

A short overview of the project for new contributors and agents. Facts come from the repository as of 2026-12-10: `UPSTREAM.md`, `product.json`, `package.json`, `docs/PROGRESS_LOG.md` and `docs/adr/`. Items marked **(not confirmed)** were worked out from the progress log and have not been stated as goals.

## 1. What is NexusIDE?

A desktop-first AI-powered IDE built on Code - OSS, the open-source core of Visual Studio Code (base release in `UPSTREAM.md`). It aims to work like Cursor: an Agents window and an editor window running on one shared AI engine, with Claude as the default agent. It adds its own local context tools so agents can understand a codebase quickly.

## 2. Who is it for?

Indie developers, students, and AI-assisted programmers.

## 3. Current state

A working development build. It runs from source, Claude answers prompts in both windows, and the test gate passes on Linux and Windows in CI. It is not yet a packaged public download; packaging and release work ("Pass 0" in the progress log) is under way.

## 4. Tech stack

| Area | Technology |
| --- | --- |
| Frontend | Electron and TypeScript, using the VS Code workbench UI, upstream's Agents window (`src/vs/sessions`) and the chat panel |
| Backend | Node.js. The Agent Host runs in a utility process and handles every AI session. Indexing runs in `worker_threads` workers. Search uses ripgrep and async git. |
| Database | SQLite: the Agent Host session database and `codebase-index.db` |
| AI providers | Claude through the Claude Agent SDK and Claude CLI (default; claude.ai subscription login or API key). Copilot and Codex remain in the picker. Ctrl+K inline edit still uses `IAIService` and the Claude CLI. |
| Tooling | pnpm, gulp, mocha, oxlint, GitHub Actions |

## 5. Main features planned

- Move Ctrl+K inline edit onto the Agent Host, so every AI feature uses one engine (ADR 0003).
- Embedding-based codebase search (index v2), mixed with the current lexical scores.
- Debug mode, then Tab autocomplete, then cloud agents.
- Agents window rework, Stage 4: NexusIDE branding for the Agents and editor window switch.
- Hide the leftover Copilot prompts: the status bar icon, "Set up Copilot", the walkthrough step and the "Sign in to use Agents" dialog.

## 6. Features already completed

- Rebranded Code - OSS base, with a weekly upstream release check and an update script (`node build/upstream.ts`).
- Claude as the default agent in the editor chat and the Agents window.
- Plan mode in the mode picker, and "Isolate Chat in Worktree".
- Ctrl+K inline edit with a red/green diff and Accept/Reject.
- Local codebase index: tree-sitter for TypeScript, TSX, JavaScript, Python, Go, Rust, Java, C, C++ and C#; TF-IDF ranking; SQLite storage; workspace trust gating; ignore files (`.gitignore`, `.cursorignore`, `.nexusignore` and others).
- Instant Grep: one fast local repository search shared by all agents.
- Test gate (`pnpm run check`), run on every pull request to `main` on Linux and Windows.
- Custom Agents window removed in favour of upstream's (Agents window rework, Stage 3; ADR 0003).

## 7. Current task

- Agents window rework after Stage 3: hide the leftover Copilot prompts, then Stage 4 branding.

## 8. Biggest blocker

- Some Copilot prompts have no setting narrower than `Setup.hidden`, which also turns off the Agents window. Each needs its own NexusIDE condition.
- Packaged builds stamp Claude/Codex via `product.agentSdks` when `AGENT_SDK_RESULTS_FILE` is produced (`build/agent-sdk/produce.ts` → `packageTask`). Unit coverage: `build/agent-sdk/test/readAgentSdkResults.test.ts`. A full public download still needs a publish pipeline run that sets `VSCODE_PUBLISH=true`.

## 9. Deployment target

- A public desktop download for Windows and Linux. macOS identifiers are set in `product.json`, but no macOS release work is logged yet.

## 10. Common terminal commands

Run from the repository root. These work in PowerShell on Windows.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm run watch` | Compile and keep rebuilding while editing |
| `.\scripts\code.bat` | Start NexusIDE from source (Windows) |
| `pnpm run check` | Full test gate, the same one CI runs |
| `pnpm run typecheck-client` | Type check |
| `pnpm run valid-layers-check` | Check the architecture layer rules |
| `node build/upstream.ts check` | Check for a newer Code - OSS release |

## 11. Short-term goal (next 30 days) (not confirmed)

- Finish the Agents window rework: hide the Copilot prompts, then Stage 4 branding.
- Make the two CI checks ("NexusIDE check / Linux" and "NexusIDE check / Windows") required for merging to `main`.
- Produce the first packaged, downloadable build for Windows and Linux, and confirm Claude is registered in it.

## 12. Long-term vision (6–12 months) (not confirmed)

- A Cursor-class IDE where every AI feature runs on one Agent Host engine: agents, chat, Ctrl+K, Tab autocomplete, Debug mode and cloud agents.
- Strong local context tools: lexical and embedding index, Instant Grep.
- Stay close to upstream Code - OSS so weekly updates remain cheap.
- Claude first, with other providers still available.

## Related documents

- `UPSTREAM.md`: upstream base and update process
- `docs/PROGRESS_LOG.md`: session-by-session progress
- `docs/adr/`: architecture decision records
- `docs/glossary.md`: project terms
