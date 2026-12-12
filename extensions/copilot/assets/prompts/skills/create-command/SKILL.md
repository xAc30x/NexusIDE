---
name: create-command
description: 'Create a Cursor slash command (.cursor/commands/*.md) for a reusable chat prompt.'
argument-hint: What should this slash command do?
disable-model-invocation: true
---
Related skill: `agent-customization`. Load and follow **commands.md** for template and principles.

Guide the user to create a Cursor project slash command.

## Extract from Conversation
First, review the conversation history. If the user has been repeating a chat task (e.g., "explain this", "write tests", "draft a PR summary"), generalize that into a reusable slash command. Extract:
- The core task being performed repeatedly
- Any implicit inputs (selection, file type, context)
- The desired output format or style

## Clarify if Needed
If no clear pattern emerges from the conversation, clarify:
- What should `/command-name` do when invoked?
- Workspace command (`.cursor/commands/`) or NexusIDE (`.nexuside/commands/`)?
- Does it need arguments beyond the free-text remainder of the chat input?

## Path and format
- Prefer workspace commands at `.cursor/commands/<name>.md` (plain Markdown body; filename becomes the slash name).
- Do **not** use `.prompt.md` or YAML frontmatter unless the user explicitly asks for a VS Code prompt file.
- Keep the body as the prompt the agent should follow when the slash command runs.

## Iterate
1. Draft the command Markdown and save it.
2. Identify the most ambiguous or weak parts and ask about those.
3. Once finalized, summarize what `/name` does, suggest an example invocation, and propose related customizations to create next.

Remember to follow the `agent-customization` guidelines to create highly effective slash commands.
