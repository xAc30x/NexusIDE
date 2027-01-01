# [Cursor Project Rules (`.mdc`)](https://cursor.com/docs/context/rules)

Persistent project or user rules that shape agent behavior. Cursor rules use `.mdc` files with `alwaysApply` / `globs` frontmatter.

## Locations

| Path | Scope |
|------|-------|
| `.cursor/rules/*.mdc` | Workspace (also nested under `.cursor/rules/`) |
| `~/.cursor/rules/*.mdc` | User profile |
| `.nexuside/rules/*.md` or `.mdc` | NexusIDE workspace rules (same frontmatter shape) |

Prefer `.cursor/rules` for Cursor lookalike parity unless the user asks for `.nexuside/rules`.

## Frontmatter

```yaml
---
description: "<required>"    # Keyword-rich; used for on-demand discovery
alwaysApply: false           # true = always in context; false = globs / description
globs: "**/*.ts"             # Optional; string or list of globs when alwaysApply is false
---
```

## Discovery Modes

| Mode | Trigger | Use Case |
|------|---------|----------|
| **Always** (`alwaysApply: true`) | Every chat turn | House style, safety, non-negotiable conventions |
| **Glob** (`globs`) | Matching files in context | Language or folder standards |
| **On-demand** (`description`) | Agent detects task relevance | Task-based: migrations, reviews, API work |

## Template

```markdown
---
description: "Use when writing TypeScript modules or React components. Prefer explicit types and small pure helpers."
alwaysApply: false
globs: "**/*.{ts,tsx}"
---
# TypeScript Style

- Prefer `const` and narrow types over `any`
- Keep components under ~200 lines; extract helpers
- Do not add comments that restate the code
```

## Core Principles

1. **Keyword-rich descriptions**: Include trigger words for on-demand discovery
2. **One concern per file**: Separate testing, styling, and documentation rules
3. **Concise and actionable**: Share context window—keep focused
4. **Show, don't tell**: Brief code examples over lengthy explanations

## Anti-patterns

- **Vague descriptions**: "Helpful coding tips" doesn't enable discovery
- **Overly broad alwaysApply**: burns context when the rule is file-specific
- **Using `applyTo`**: that is VS Code instructions syntax; Cursor rules use `globs` / `alwaysApply`
- **`.instructions.md` for `/create-rule`**: write `.mdc` under `.cursor/rules` instead
