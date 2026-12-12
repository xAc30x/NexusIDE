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

## Inline edit and Composer

| Feature | Status | Notes |
| --- | --- | --- |
| Cmd/Ctrl+K inline edit | Partial | Agent Host RPC / host-only on stacked PRs |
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
| Rules / AGENTS.md / CLAUDE.md | Partial | Rules discovery on stacked PR; slash commands + custom agents from `.cursor/*` |
| Cursor Commands (`.cursor/commands`) | Done | Default prompt folders include `.cursor/commands` + `.nexuside/commands` |
| Cursor Agents (`.cursor/agents`) | Done | Default agent folders include `.cursor/agents` + `.nexuside/agents` |
| Cursor Skills (`.cursor/skills`) | Done | Default skill folders include `.cursor/skills`, `.nexuside/skills`, `~/.cursor/skills` |
| Cursor Hooks (`.cursor/hooks.json`) | Partial | Discovers all documented Cursor event names; Agent Host folder picker + inventory; Copilot SessionHooks run overlapping lifecycle, shell/file, before/after MCP, afterAgentResponse, stop + subagentStop (`followup_message` → keep-alive block), subagentStart deny via Task/execution_subagent PreToolUse, workspaceOpen (once at session start), and beforeSubmitPrompt deny (`continue: false` / exit 2 → SDK `decision: "block"`) from `.cursor`/`.nexuside`/`~/.cursor` hooks.json — not as `hookDirectories`. beforeShellExecution / beforeReadFile / beforeMCPExecution map Cursor `permission` (+ `failClosed`) onto PreToolUse (read preserves `ask`; shell/MCP treat `ask` as deny; MCP deny bridges PreMcp→PreToolUse because SDK PreMcp is meta-only); sessionStart gets Cursor stdin (`session_id`/`is_background_agent`; `composer_mode` TBD) and maps `additional_context` onto Copilot `additionalContext` plus Cursor `env` into later hook processes; hook spawns get `CURSOR_PROJECT_DIR`/`CLAUDE_PROJECT_DIR` from stdin `workingDirectory` and `CURSOR_VERSION` from product version; postToolUseFailure fires on Copilot `onPostToolUseFailure` (`additional_context` → `additionalContext`); sessionEnd gets Cursor stdin (`session_id`/`reason`/`duration_ms`/`error_message`); before/afterShellExecution honor Cursor `matcher` regex against the shell command; pre/postToolUse (+ postToolUseFailure) honor tool-type `matcher` (`Shell`/`Read`/`Write`/`Task`/…); subagentStart/subagentStop honor `matcher` against `subagent_type`; beforeReadFile/afterFileEdit honor tool-type `matcher` (`Read`/`Write`); preCompact fires on Copilot `session.compaction_start`; afterAgentThought fires when a reasoning block finishes (host path; Cursor stdin `text`/`duration_ms`); Tab hooks on Tab host path |
| MCP | Partial | Cursor MCP discovery default-on on stacked PR |
| Tab autocomplete | Partial | On stacked PR |
| Cloud agents | Missing | Planned slice 4 |
| Worktree isolation | Done | Isolate Chat in Worktree |
| Background / Automations | Partial | Upstream sessions automations |
| Cursor-like dark chrome | Partial | Nexus Dark on stacked PR |
| Packaged public download | Partial | Pass 0 gate exists |

## Verification gates

- `pnpm run check` — typecheck, layers, build tests, test-node, NexusIDE Electron tests
