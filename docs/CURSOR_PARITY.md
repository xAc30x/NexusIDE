# Cursor feature parity checklist

Living checklist of Cursor product surface versus NexusIDE. Status is from `main` as of 2026-12-17. Work that sits in an open pull request is not counted as shipped. Update this file when a slice lands or a gap is found.

| Status | Meaning |
| --- | --- |
| Done | Ships and matches Cursor's user-visible behavior for the listed scope |
| Partial | Present but missing Cursor behavior, polish, or wiring |
| In review | Not on `main`; the work is in the open pull request named in Notes |
| Missing | Not started |

## Modes and chat

| Feature | Status | Notes |
| --- | --- | --- |
| Ask mode (read-only) | Done | Upstream + Agent Host |
| Agent mode (edit/tools) | Done | Default doer; Claude first |
| Plan mode | Done | Builtin `plan`; Claude `permissionMode: plan`; plan card accept |
| Debug mode | In review | #36: builtin Debug mode, host debug-loop instructions, `.nexuside/debug-logs/` |
| Shift+Tab mode cycle | Partial | Upstream mode cycling on `main`; Agent → Plan → Debug → Ask in #42 (stacked on #36) |
| Mode-specific context | Partial | Plan uses host seams; Debug context isolation in #48 (stacked on #42); Cursor isolates context per mode |
| Ctrl/Cmd+L open chat | Done | NexusIDE keybinding; beats Expand Line Selection and in-session New Chat |
| Ctrl/Cmd+I open Agent | Done | NexusIDE keybinding (Composer); beats Inline Chat; yields chat-input dictation |
| Ctrl/Cmd+Shift+L add selection | Done | NexusIDE keybinding; beats Select All Occurrences while editor text focused |
| Ctrl/Cmd+R new chat | Done | NexusIDE keybinding in chat session; beats Reload Window; Ctrl/Cmd+N remains upstream |
| Ctrl/Cmd+Alt+/ model toggle | Done | NexusIDE keybinding switches to next model while a chat session has focus |
| Ctrl/Cmd+/ loop AI models | Done | Same next-model action while a chat session has focus; leaves Toggle Line Comment when the editor has text focus |
| Ctrl/Cmd+Shift+Backspace cancel / reject | Done | Cancels active generation; rejects undecided edits when idle |
| Ctrl/Cmd+Enter accept all | Done | Keeps all undecided edits while a chat session has focus; leaves Ctrl/Cmd+Enter free for send when idle |
| Ctrl/Cmd+[ / ] previous / next chat | Done | Agents window: Cursor chords on open chat tabs; editor indent/outdent unchanged when the editor area is focused |
| Ctrl/Cmd+E toggle Agent layout | Done | Toggles chat sessions sidebar stacked ↔ side-by-side while a chat session has focus |
| Ctrl/Cmd+. Mode Menu | Done | Opens Agent / mode picker while a chat session has focus (not only chat input) |
| Ctrl/Cmd+Shift+J chat settings | Done | Opens Chat Settings (`@feature:chat`); beats search Toggle Query Details while AI chat is enabled |

## Inline edit and Composer

| Feature | Status | Notes |
| --- | --- | --- |
| Cmd/Ctrl+K inline edit | Partial | On `main`: NexusIDE inline edit through `IAIService`. Agent Host RPC in #39; host-only (no Claude CLI fallback) in #46 (stacked on #39) |
| Composer via Ctrl/Cmd+I | Done | Opens Agent chat; same chord as Cursor Composer |
| Multi-file Agent edits | Done | Agent Host tools + review |
| Apply / Accept / Reject diffs | Done | Inline and agent review paths |

## Context and search

| Feature | Status | Notes |
| --- | --- | --- |
| `@` mentions / attachments | Done | Upstream chat attachments |
| Codebase index (lexical) | Done | Tree-sitter + TF-IDF + SQLite; trust + ignore rules |
| Codebase index (embeddings) | In review | #40: mix TF-IDF + `/v1/embeddings` when `chat.agentHost.codebaseIndex.embeddingsUrl` (or `NEXUS_CODEBASE_EMBEDDINGS_URL`) is set. `main` is lexical-only |
| Instant Grep / fast search | Done | Shared host service |
| `.cursorignore` / `.nexusignore` | Done | Index and Instant Grep; blocking agent file tools is in #117 |
| Rules / AGENTS.md / CLAUDE.md | Partial | Nested `AGENTS.md` default-on; root AGENTS.md/CLAUDE.md on. `.cursor/rules` and `.cursorrules` discovery in #44; Cursor Rules create and management UX in stacked PRs on top of it |
| MCP | Partial | Cursor `.cursor/mcp.json` discovery on by default; Claude host scans Cursor/Nexus MCP; gallery polish TBD |

## Autocomplete and agents

| Feature | Status | Notes |
| --- | --- | --- |
| Tab autocomplete | In review | #38: provider + Agent Host RPC, Anthropic/Copilot utility, trust + ignore |
| Terminal tools (shell profile) | Done | Agent Host shell init script default-on (profile PATH / Python env) |
| Cloud agents | Missing | Planned slice 4 |
| Worktree isolation | Done | Isolate Chat in Worktree |
| Background / Automations | Partial | Upstream sessions automations; Cursor cloud UX TBD |

## Chrome and polish

| Feature | Status | Notes |
| --- | --- | --- |
| Agents window + editor window | Done | Upstream windows; one Agent Host (ADR 0003) |
| Hide Copilot setup prompts | Partial | Built-in Copilot features hidden by default on `main`; the status bar icon, "Set up Copilot", the walkthrough step and the "Sign in to use Agents" dialog still show. Narrow settings + Claude skips the Agents sign-in dialog in #37 (ADR 0003) |
| Stage 4 branding (Agent/IDE switch copy) | Partial | Permission picker uses agent-neutral copy; full Cursor chrome TBD |
| Cursor-like dark chrome | Partial | Product rename on `main`; Nexus Dark default theme in #49, compact chrome in PRs stacked on it |
| Packaged public download | Partial | Pass 0 gate exists; packaging in progress |

## Verification gates

- `pnpm run check` — typecheck, layers, build tests, test-node, NexusIDE Electron tests
- Feature slices need targeted unit tests plus a manual or Playwright walkthrough when UI-visible
