---
name: create-skill
description: 'Create a reusable skill (SKILL.md) that packages a workflow.'
argument-hint: What should this skill produce?
disable-model-invocation: true
---
Related skill: `agent-customization`. Load and follow **skills.md** for template and principles.

Guide the user to create a `SKILL.md`.

## Extract from Conversation
First, review the conversation history. If the user has been following a multi-step workflow or methodology (e.g., debugging approach, review checklist, implementation pattern), generalize that into a reusable skill. Extract:
- The step-by-step process being followed
- Decision points and branching logic
- Quality criteria or completion checks

## Clarify if Needed
If no clear workflow emerges from the conversation, clarify:
- What outcome should this skill produce?
- Workspace-scoped or personal?
- Quick checklist or full multi-step workflow?
- Cursor project skill (`.cursor/skills/`) or another discovered skills root?

## Path and format (prefer Cursor)
- Prefer workspace skills at `.cursor/skills/<name>/SKILL.md` (`name` must match the folder).
- User-scoped Cursor skills go under `~/.cursor/skills/<name>/SKILL.md` when requested.
- Use `.github/skills`, `.agents/skills`, or `.claude/skills` only when the user explicitly asks for those locations.
- Keep optional `scripts/`, `references/`, and `assets/` beside `SKILL.md` when the workflow needs them.

## Iterate
1. Draft the skill and save it.
2. Identify the most ambiguous or weak parts and ask about those.
3. Once finalized, summarize what the skill produces, suggest example prompts to try it, and propose related customizations to create next.

Remember to follow the `agent-customization` guidelines to create highly effective skills.
