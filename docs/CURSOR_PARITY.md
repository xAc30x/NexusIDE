# Cursor feature parity checklist

Living checklist of Cursor product surface versus NexusIDE. Status is from the tree and `docs/PROGRESS_LOG.md` as of 2026-12-11. Update this file when a slice lands or a gap is found.

| Status | Meaning |
| --- | --- |
| Done | Ships and matches Cursor's user-visible behavior for the listed scope |
| Partial | Present but missing Cursor behavior, polish, or wiring |
| Missing | Not started |

## Modes and chat

| Feature | Status | Notes |
| --- | --- | --- |
| Ask mode (read-only) | Done | Upstream + Agent Host |
| Agent mode (edit/tools) | Done | Default doer; Claude first |
| Plan mode | Done | Builtin `plan`; Claude `permissionMode: plan`; plan card accept |
| Debug mode | Done | Builtin Debug mode; host debug-loop instructions; `.nexuside/debug-logs/` |
| Shift+Tab mode cycle | Done | Shift+Tab in chat input cycles Agent → Plan → Debug → Ask; Debug is a builtin mode |
| Mode-specific context | Partial | Debug isolation on stacked PR; Plan shares Agent transcript for plan handoff (Cursor-shaped) |

## Inline edit and Composer

| Feature | Status | Notes |
| --- | --- | --- |
| Cmd/Ctrl+K inline edit | Partial | Agent Host RPC on stacked PRs; CLI fallback removed on host-only PR |
| Multi-file Agent edits | Done | Agent Host tools + review |
| Apply / Accept / Reject diffs | Done | Inline and agent review paths |

## Context and search

| Feature | Status | Notes |
| --- | --- | --- |
| `@` mentions / attachments | Done | Upstream chat attachments |
| Codebase index (lexical) | Done | Tree-sitter + TF-IDF + SQLite; trust + ignore rules |
| Codebase index (embeddings) | Partial | Mixed embeddings on stacked PR |
| Instant Grep / fast search | Done | Shared host service |
| `.cursorignore` / `.nexusignore` | Done | Index and Instant Grep |
| Rules / AGENTS.md / CLAUDE.md | Partial | Cursor rules discovery on stacked PR |
| MCP | Partial | Cursor MCP discovery default-on on stacked PR |

## Autocomplete and agents

| Feature | Status | Notes |
| --- | --- | --- |
| Tab autocomplete | Partial | Provider + Agent Host RPC on stacked PR |
| Cloud agents | Missing | Planned slice 4 |
| Worktree isolation | Done | Isolate Chat in Worktree |
| Background / Automations | Partial | Upstream sessions automations; Cursor cloud UX TBD |

## Chrome and polish

| Feature | Status | Notes |
| --- | --- | --- |
| Agents window + editor window | Done | Upstream windows; one Agent Host (ADR 0003) |
| Hide Copilot setup prompts | Done | Narrow settings + Claude skips Agents sign-in dialog (ADR 0003) |
| Stage 4 branding (Agent/IDE switch copy) | Partial | Permission picker agent-neutral copy on stacked PR |
| Cursor-like dark chrome | Done | Nexus Dark + secondary side bar; compact activity bar + icon-only secondary title; layout control hidden; compact editor tab height + compact workbench density |
| Packaged public download | Partial | Pass 0 gate exists; packaging in progress |

## Verification gates

- `pnpm run check` — typecheck, layers, build tests, test-node, NexusIDE Electron tests
- Feature slices need targeted unit tests plus a manual or Playwright walkthrough when UI-visible
