# Cursor Slash Commands (`.cursor/commands`)

Reusable chat slash commands. Typing `/` in chat lists project commands discovered from `.cursor/commands` (and NexusIDE `.nexuside/commands`).

## Locations

| Path | Scope |
|------|-------|
| `.cursor/commands/*.md` | Workspace (Cursor shape) |
| `.nexuside/commands/*.md` | Workspace (NexusIDE shape) |
| `~/.cursor/commands/*.md` | User profile (when discovered) |

Prefer `.cursor/commands` for Cursor lookalike parity unless the user asks for `.nexuside/commands`.

## Format

Cursor project commands are plain Markdown files. The **filename** (without `.md`) is the slash command name. No required YAML frontmatter.

```markdown
Summarize the current selection for a pull request description.
- Keep it under 5 bullets
- Call out breaking changes and test plan gaps
```

## Invocation

- **Chat**: Type `/` → select the command name (e.g. `/pr-summary`)
- Remaining text after the slash command is available as the user's follow-on prompt

## Core Principles

1. **One job per command**: Keep the body focused on a single reusable task
2. **Actionable tone**: Write instructions the agent should follow, not documentation about the command
3. **Filename = slash name**: Use kebab-case names (`review-diff.md` → `/review-diff`)

## Anti-patterns

- **`.prompt.md` for `/create-command`**: write plain `.md` under `.cursor/commands` instead
- **Vague bodies**: "Help with coding" does not produce a useful slash command
- **Duplicating skills**: multi-step workflows with assets belong in skills; single focused prompts belong in commands
