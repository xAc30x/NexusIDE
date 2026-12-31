# Cursor feature parity checklist

Living checklist of Cursor product surface versus NexusIDE. Status is from `main` as of 2026-12-30. Work that sits in an open pull request is not counted as shipped. Update this file when a slice lands or a gap is found.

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
| Chat resume / retry | Done | Cursor-style resume of the same turn for temporary failures; Claude and Copilot; automatic resume is off unless `chat.agentHost.automaticResume` is on (two tries, 2s then 4s); Try Again resumes; Retry resends when a turn cannot resume |
| Plan mode | Done | Builtin `plan`; Claude `permissionMode: plan`; plan card accept |
| Save Plan to Workspace | Done | Plan review **Save to Workspace** copies into `.cursor/plans` without overwriting (`plan-2.md`); command palette finds the current plan or says there is none |
| Debug mode | Done | Builtin Debug mode; host debug-loop instructions; `.nexuside/debug-logs/` |
| Shift+Tab mode cycle | Done | Shift+Tab in chat input cycles Agent → Plan → Debug → Ask; Debug is a builtin mode |
| Mode-specific context | Done | Cursor isolates Agent / Ask / Plan / Debug context: new chat when crossing Debug, Plan, or Ask with history (host debug-loop + logs stay isolated) |
| Ctrl/Cmd+L open chat | Done | NexusIDE keybinding outside a chat session; beats Expand Line Selection; inside the chat, upstream New Chat keeps Ctrl/Cmd+L (DEV-14) |
| Ctrl/Cmd+I open Agent | Done | Binds registered `workbench.action.chat.openagent`; beats Inline Chat; yields chat-input dictation |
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
| Ctrl/Cmd+Shift+Space Voice Mode | Done | Upstream Voice Mode when entitled; otherwise Dictate (speech-to-text) while a chat session has focus; leaves Trigger Parameter Hints outside chat |
| Ctrl/Cmd+T new chat tab | Done | Main-window chat session opens New Chat Editor; Agents window keeps New Nested Session; leaves Go to Symbol outside chat |
| Ctrl/Cmd+W close chat | Done | Chat editor closes the tab; panel chat input hides the secondary side bar; Agents window / Agents chat part keep upstream Close Chat |
| Escape unfocus chat input | Done | Focuses the chat list while the input has focus; leaves Cancel Edit, suggest, hover, and Find alone |

## Inline edit and Composer

| Feature | Status | Notes |
| --- | --- | --- |
| Cmd/Ctrl+K inline edit | Done | Agent Host one-shot RPC only (ADR 0003); no Claude CLI / IAIService fallback |
| Composer via Ctrl/Cmd+I | Done | Opens Agent chat via registered `workbench.action.chat.openagent`; same chord as Cursor Composer |
| Multi-file Agent edits | Done | Agent Host tools + review |
| Apply / Accept / Reject diffs | Done | Inline and agent review paths |

## Context and search

| Feature | Status | Notes |
| --- | --- | --- |
| `@` mentions / attachments | Done | Upstream chat attachments |
| Codebase index (lexical) | Done | Tree-sitter + TF-IDF + SQLite; trust + ignore rules |
| Codebase index (embeddings) | Partial | Mix TF-IDF + `/v1/embeddings` when `chat.agentHost.codebaseIndex.embeddingsUrl` (or `NEXUS_CODEBASE_EMBEDDINGS_URL`) is set; lexical-only otherwise |
| Instant Grep / fast search | Done | Shared host service |
| `.cursorignore` / `.nexusignore` | Done | Index, Instant Grep (including search with no path), every multi-root folder, and Claude PreToolUse for auto-approved path tools; not shell/other MCP |
| Rules / AGENTS.md / CLAUDE.md | Partial | Nested `AGENTS.md` default-on; root AGENTS.md/CLAUDE.md on. Project `.cursor/rules` and `.cursorrules` discovery is on `main`. User `~/.cursor/rules` / `~/.nexuside/rules` discovery. New Instructions in those folders creates `.mdc` with Cursor `alwaysApply`/`globs` frontmatter in #105; remaining Cursor Rules create and management UX in stacked PRs |
| Cursor Commands (`.cursor/commands`) | Done | Default prompt folders include `.cursor/commands` + `.nexuside/commands`. User `~/.cursor/commands` discovery in #62 |
| Cursor Agents (`.cursor/agents`) | Done | Project + user: `.cursor/agents`, `.nexuside/agents`, `~/.cursor/agents`, `~/.nexuside/agents`; **New Cursor Agent...**, **New Cursor User Agent...** (`~/.cursor/agents`), and **`/create-agent`** prefer plain `.md`; Customizations → Agents create prefers Cursor agent commands; welcome card copy uses `.cursor/agents` |
| Cursor Skills (`.cursor/skills`) | Done | Default skill folders include `.cursor/skills`, `.nexuside/skills`, `.codex/skills`, `~/.cursor/skills`, `~/.nexuside/skills`, `~/.codex/skills`; **New Cursor Skill...** and **`/create-skill`** prefer `.cursor/skills/<name>/SKILL.md`; **New Cursor User Skill...** creates `~/.cursor/skills/<name>/SKILL.md`; Customizations → Skills create prefers Cursor skill commands; welcome card copy uses `.cursor/skills` |
| Cursor Hooks (`.cursor/hooks.json`) | Partial | Discovers project and user hooks; **New Cursor Hook...** / **`/create-hook`** prefer `.cursor/hooks.json`; overlapping lifecycle events map, including `stop`, `subagentStop`, `subagentStart`, `beforeSubmitPrompt`, `postToolUseFailure`, `beforeShellExecution`, `afterShellExecution`, `beforeMCPExecution`, `afterMCPExecution`, `beforeReadFile`, `afterFileEdit`, `afterAgentResponse`, `afterAgentThought`, `beforeTabFileRead`, `afterTabFileEdit`, and `workspaceOpen`; Agent Host detects `.cursor`/`.nexuside` hooks.json for folder picker / inventory; Copilot SessionHooks run overlapping lifecycle aliases (`sessionStart`/`stop`/`subagentStop`/`beforeSubmitPrompt`/`postToolUseFailure`/shared Copilot names), honor Cursor `beforeSubmitPrompt` deny (`continue: false` / exit 2 → SDK `decision: "block"`), shell before/after (`beforeShellExecution`/`afterShellExecution` filtered onto bash/powershell/local_shell tools), `beforeMCPExecution` (`onPreMcpToolCall`), `afterMCPExecution` (tracked MCP PostToolUse), file before/after (`beforeReadFile`/`afterFileEdit` filtered onto view and edit/create/apply_patch tools), `afterAgentResponse` (`onAgentStop`), Cursor `stop` `followup_message` (keep-alive via `onAgentStop` `decision: "block"`), Cursor `subagentStop` `followup_message` (keep-alive via `onSubagentStop` `decision: "block"`), Cursor `subagentStart` deny (`permission: "deny"` or `"ask"` → PreToolUse `permissionDecision: "deny"` on `task`/`execution_subagent`), Cursor `preCompact` (observational, on Copilot `session.compaction_start`), Cursor `afterAgentThought` (when a reasoning block finishes; host path; Cursor stdin `text`/`duration_ms`), and `workspaceOpen` (IDE workspace open and workspace folder change, Cursor stdin `hook_event_name`/`cursor_version`/`workspace_roots`/`user_email`; skipped with no workspace folder or an untrusted workspace; not on session start; `pluginPaths` load into Copilot session plugins and reload when a later workspaceOpen fire changes them) from `.cursor`/`.nexuside`/`~/.cursor` hooks.json — not as `hookDirectories`. SessionHooks, afterAgentThought, and preCompact run project hooks from every trusted workspace root and user `~/.cursor/hooks.json` hooks from `~/.cursor/`. Plugin hook processes receive `CURSOR_PLUGIN_ROOT` for the plugin install directory and run from that directory. Plugin `stop` and `subagentStop` hooks run from the workspace root. Plugin `afterAgentThought` hooks fire on the reasoning-finish host path after project and user hooks. Plugin `preCompact` hooks fire on the compaction host path after project and user hooks. Claude host fires Cursor `sessionStart` on first materialize of a new conversation (`additional_context` joins the prompt additional context; `env` is stored for later Claude Cursor hooks; stdin `user_email` is the GitHub account email, or `null` when unavailable; hook processes receive `CURSOR_USER_EMAIL` from that stdin field; stdin `model` and `model_id` are the current Claude session model id; stdin `model_params` comes from the current picker config; stdin `transcript_path` is the Claude session JSONL path; hook processes receive `CURSOR_TRANSCRIPT_PATH` from that stdin field; hook processes receive `CURSOR_CODE_REMOTE` when the first send's client connection is SSH, WSL, Dev Container, remote extension host, or Dev Tunnel). Claude host fires Cursor `beforeSubmitPrompt` on `UserPromptSubmit` (`continue: false` / exit 2 → SDK `decision: "block"`; stdin includes `prompt`; honors `matcher` against `UserPromptSubmit`; hook processes receive Cursor `sessionStart` `env`). Claude host fires Cursor `sessionEnd` when a materialized conversation is disposed or the agent shuts down (`reason` `user_close`; idle release does not fire). Claude host fires Cursor `beforeShellExecution` on `Bash` PreToolUse (`permission` `deny`/`ask` or exit 2 → PreToolUse deny; `ask` is treated as deny; honors `matcher` against the shell command). Claude host fires Cursor `afterShellExecution` on `Bash` PostToolUse (observational; stdin includes `command`/`output`/`duration`/`sandbox`; honors `matcher` against the shell command). Claude host fires Cursor `beforeReadFile` on `Read` PreToolUse (`permission` `deny` → PreToolUse deny; `ask` is preserved; stdin includes `file_path`/`content`/`attachments`; honors `matcher` against `Read`). Claude host fires Cursor `beforeMCPExecution` on user `mcp__<server>__<tool>` PreToolUse (`permission` `deny`/`ask` or exit 2 → PreToolUse deny; `ask` is treated as deny; stdin includes `tool_name`/`tool_input`/`mcp_server_name`; honors `matcher` against `mcp_server_name`/`tool_name`/`MCP:<tool_name>`). Claude host fires Cursor `afterMCPExecution` on user `mcp__<server>__<tool>` PostToolUse (observational; stdin includes `tool_name`/`tool_input`/`mcp_server_name`/`result_json`/`duration`; honors `matcher` against `mcp_server_name`/`tool_name`/`MCP:<tool_name>`). Claude host fires Cursor `afterFileEdit` on `Write`/`Edit`/`MultiEdit`/`NotebookEdit` PostToolUse (observational; stdin includes `file_path`/`edits`; honors `matcher` against `Write` and the Claude tool name). Claude host fires Cursor `subagentStart` on `Task` PreToolUse (`permission` `deny`/`ask` or exit 2 → PreToolUse deny; `ask` is treated as deny; stdin includes `subagent_type`/`task`/`tool_call_id`; honors `matcher` against `subagent_type`). Claude host fires Cursor `subagentStop` on `Task` PostToolUse (observational; stdin includes `subagent_type`/`status`/`task`/`description`/`summary`/`duration_ms`; honors `matcher` against `subagent_type`). Claude host fires Cursor `stop` on Claude `Stop` (observational; stdin includes `status`/`loop_count`; honors `matcher` against `Stop`). Claude host fires Cursor `afterAgentResponse` on Claude `Stop` (observational; stdin includes `text` from `last_assistant_message`; honors `matcher` against `AgentResponse`). Claude host fires Cursor `preCompact` on Claude `PreCompact` (observational; stdin includes `trigger`/`is_first_compaction`). beforeShellExecution / beforeReadFile / beforeMCPExecution / subagentStart / preToolUse map Cursor `permission` (+ `failClosed`) onto PreToolUse (read preserves `ask`; shell/MCP/subagentStart treat `ask` as deny; MCP deny bridges PreMcp→PreToolUse because SDK PreMcp is meta-only; malformed JSON or an invalid permission value denies even without `failClosed`; exit code 2 denies permission hooks including `beforeTabFileRead`; `beforeTabFileRead` also denies malformed JSON or an invalid permission value). Tab hooks fire on the Tab host path, honor Cursor matchers (`TabRead` / `TabWrite`), and run project hooks from every workspace root and user `~/.cursor/hooks.json` hooks from `~/.cursor/`; Tab hook stdin includes Cursor common fields `hook_event_name`/`cursor_version`/`workspace_roots` (every file-scheme workspace folder, current file folder first)/`user_email` and omits session fields; sessionStart gets Cursor stdin (`session_id`/`is_background_agent`/`composer_mode` `ask`/`plan`/`agent`), maps `additional_context` onto Copilot `additionalContext`, and merges Cursor `env` into later hook processes; hook spawns get `CURSOR_PROJECT_DIR`/`CLAUDE_PROJECT_DIR` from stdin `workingDirectory` (SessionHooks) or `workspace_roots` (afterAgentThought, preCompact, and Tab hooks), `CURSOR_TRANSCRIPT_PATH` from stdin `transcript_path` (SessionHooks, afterAgentThought, and preCompact), `CURSOR_VERSION` from product version (SessionHooks, afterAgentThought, preCompact, and Tab hooks), and `CURSOR_USER_EMAIL` from stdin `user_email` when the GitHub account email is available (SessionHooks, afterAgentThought, preCompact, and Tab hooks); `CURSOR_CODE_REMOTE` when the Agent Host client connection is SSH, WSL, Dev Container, remote extension host, or Dev Tunnel (SessionHooks, afterAgentThought, preCompact, and Tab hooks), including the first `sessionStart`/`workspaceOpen` before any turn because create, warm, and first-send launch record the creating or sending client connection; postToolUseFailure fires on Copilot `onPostToolUseFailure` (`additional_context` → `additionalContext`); sessionEnd gets Cursor stdin (`session_id`/`reason`/`duration_ms`/`error_message`); before/afterShellExecution honor Cursor `matcher` regex against the shell command; pre/postToolUse (+ postToolUseFailure) honor tool-type `matcher` (`Shell`/`Read`/`Write`/`Task`/…); subagentStart/subagentStop honor `matcher` against `subagent_type`; beforeReadFile/afterFileEdit honor tool-type `matcher` (`Read`/`Write`); beforeSubmitPrompt honors `matcher` against `UserPromptSubmit`; stop honors `matcher` against `Stop`; afterAgentResponse honors `matcher` against `AgentResponse` and sends Cursor stdin `text` from the current turn's assistant markdown; afterAgentThought honors `matcher` against `AgentThought`; SessionHooks stdin includes Cursor common fields `model` and `model_id` from the current session model id and `model_params` from the current picker config; SessionHooks, afterAgentThought, and preCompact stdin include Cursor common fields `conversation_id`/`hook_event_name`/`cursor_version`/`workspace_roots` (every file-scheme workspace folder, primary first) (SessionHooks, afterAgentThought, and preCompact `generation_id` from the current turn; SessionHooks, afterAgentThought, and preCompact `transcript_path` from Copilot `events.jsonl`; SessionHooks, afterAgentThought, and preCompact `user_email` from the GitHub account email (`null` when unavailable); afterAgentThought and preCompact stdin include `model`, `model_id`, and `model_params`); Cursor `stop`/`subagentStop` honor `loop_limit` (default 5, `null` uncapped) for `followup_message` |
| MCP | Partial | Cursor `.cursor/mcp.json` discovery on by default; Claude host scans Cursor/Nexus MCP; gallery polish TBD |

## Autocomplete and agents

| Feature | Status | Notes |
| --- | --- | --- |
| Tab autocomplete | Partial | Provider + Agent Host RPC; Anthropic/Copilot utility; trust + ignore; Cursor `beforeTabFileRead` deny gate + `afterTabFileEdit` on accept |
| Terminal tools (shell profile) | Done | Agent Host shell init script default-on (profile PATH / Python env) |
| Cloud agents | Missing | Planned slice 4 |
| Worktree isolation | Done | Isolate Chat in Worktree |
| Background / Automations | Partial | Upstream sessions automations; Cursor cloud UX TBD |

## Chrome and polish

| Feature | Status | Notes |
| --- | --- | --- |
| Agents window + editor window | Done | Upstream windows; one Agent Host (ADR 0003) |
| Hide Copilot setup prompts | Done | Narrow settings + Claude skips Agents sign-in dialog (ADR 0003) |
| Stage 4 branding (Agent/IDE switch copy) | Partial | Permission picker uses agent-neutral copy; full Cursor chrome TBD |
| Cursor-like dark chrome | Done | Nexus Dark + secondary side bar; compact activity bar + icon-only secondary title; layout control hidden; compact editor tab height + compact workbench density |
| Packaged public download | Partial | Pass 0 gate exists; packaging in progress |

## Verification gates

- `pnpm run check` — typecheck, layers, build tests, test-node, NexusIDE Electron tests
- Feature slices need targeted unit tests plus a manual or Playwright walkthrough when UI-visible
