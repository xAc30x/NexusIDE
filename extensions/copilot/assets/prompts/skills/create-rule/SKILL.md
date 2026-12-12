---
name: create-rule
description: 'Create a Cursor project rule (.cursor/rules/*.mdc) for a persistent coding convention.'
argument-hint: What rule or convention to enforce?
disable-model-invocation: true
---
Related skill: `agent-customization`. Load and follow **rules.md** for template and principles.

Guide the user to create a Cursor-shaped project rule.

## Extract from Conversation
First, review the conversation history. If the user has been correcting the agent's output or asking for specific patterns (e.g., "always use X", "never do Y", "follow this style"), generalize that into a persistent rule. Extract:
- Corrections or preferences mentioned during the conversation
- Coding patterns the user enforced or requested
- Project-specific conventions referenced

## Clarify if Needed
If no clear rule emerges from the conversation, clarify:
- Should this apply everywhere (`alwaysApply: true`) or only to specific files (`globs`)?
- Which technologies or file types are affected?
- Workspace rule (`.cursor/rules/`) or user rule (`~/.cursor/rules/`)?

Explore the codebase using subagents if you need more context.

## Path and format
- Prefer workspace rules at `.cursor/rules/<name>.mdc` (nested folders under `.cursor/rules/` are fine).
- User-scoped rules go under `~/.cursor/rules/<name>.mdc`.
- Use YAML frontmatter with `description`, `alwaysApply`, and optional `globs` (not VS Code `applyTo`).
- Do **not** create `.instructions.md` for `/create-rule` unless the user explicitly asks for VS Code instructions.

## Iterate
1. Draft the rule and save it as `.mdc`.
2. Identify the most ambiguous or weak parts and ask about those.
3. Once finalized, summarize what the rule enforces, suggest example prompts to see it in action, and propose related customizations to create next.

Remember to follow the `agent-customization` guidelines to create highly effective rules.
