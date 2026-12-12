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
| Shift+Tab mode cycle | Done | Shift+Tab in chat input cycles Agent → Plan → Debug → Ask |
| Mode-specific context | Done | Debug keeps its own transcript; Plan shares Agent transcript for Cursor-style handoff |
| Ctrl/Cmd+L open chat | Done | NexusIDE keybinding; beats Expand Line Selection and in-session New Chat |
| Ctrl/Cmd+I open Agent | Done | NexusIDE keybinding (Composer); beats Inline Chat; yields chat-input dictation |
| Ctrl/Cmd+Shift+L add selection | Done | NexusIDE keybinding; beats Select All Occurrences while editor text focused |

## Inline edit and Composer

| Feature | Status | Notes |
| --- | --- | --- |
| Cmd/Ctrl+K inline edit | Partial | Agent Host RPC / host-only on stacked PRs |
| Composer via Ctrl/Cmd+I | Done | Opens Agent chat; same chord as Cursor Composer |
| Multi-file Agent edits | Done | Agent Host tools + review |
| Apply / Accept / Reject diffs | Done | Inline and agent review paths |

## Context and search

| Feature | Status | Notes |
| --- | --- | --- |
| `@` mentions / attachments | Done | Upstream chat attachments |
| Codebase index (lexical) | Done | Tree-sitter + TF-IDF + SQLite |
| Codebase index (embeddings) | Partial | Mixed embeddings on stacked PR |
| Instant Grep / fast search | Done | Shared host service |
| `.cursorignore` / `.nexusignore` | Done | Index and Instant Grep |
| Rules / AGENTS.md / CLAUDE.md | Partial | Discover project/user `.cursor`/`.nexuside` rules; **New Cursor Rule...** / **New Cursor User Rule...** pick apply mode then prompt for Auto `globs` / Agent `description` and seed `.mdc` frontmatter / AI create / **`/create-rule`**; Customizations section + welcome card labeled **Rules**; list badges for Always Apply / Auto Attached / Agent Requested / Manual; **Set Cursor Rule Type...** + editor CodeLens / title / context menu rewrite `alwaysApply`/`globs` (Auto prompts for globs; Agent Requested prompts for `description`; Manual clears description); create prefers Cursor rule commands; Rules create dropdown includes **New AGENTS.md** and **New CLAUDE.md** root shortcuts; nested AGENTS.md default-on on #78 (green, unmerged) |
| Cursor Commands (`.cursor/commands`) | Done | Default prompt folders include `.cursor/commands` + `.nexuside/commands` |
| Cursor Agents (`.cursor/agents`) | Done | Default agent folders include `.cursor/agents` + `.nexuside/agents` |
| Cursor Skills (`.cursor/skills`) | Done | Default skill folders include `.cursor/skills`, `.nexuside/skills`, `~/.cursor/skills` |
| Cursor Hooks (`.cursor/hooks.json`) | Partial | Discovers project/user hooks; overlapping lifecycle events map; Cursor-only events TBD |
| MCP | Partial | Cursor MCP discovery default-on on stacked PR |
| Tab autocomplete | Partial | On stacked PR |
| Cloud agents | Missing | Planned slice 4 |
| Worktree isolation | Done | Isolate Chat in Worktree |
| Background / Automations | Partial | Upstream sessions automations |
| Cursor-like dark chrome | Partial | Nexus Dark on stacked PR |
| Packaged public download | Partial | Pass 0 gate exists |

## Verification gates

- `pnpm run check` — typecheck, layers, build tests, test-node, NexusIDE Electron tests
