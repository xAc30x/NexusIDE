# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This is a **single-context** repo. The pnpm workspace packages (`extensions/*`, `.eslint-plugin-local`, …) are build plumbing inherited from Code - OSS, not separate domains, so there is one glossary and one ADR folder.

## Before exploring, read these

- **`docs/glossary.md`**: the project glossary. It lives under `docs/`, not at the repo root; when a skill says `GLOSSARY.md`, it means this file.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── docs/
│   ├── glossary.md
│   └── adr/
│       ├── 0001-instant-grep.md
│       └── 0002-search-scope.md
└── src/
```

New terms go into `docs/glossary.md`, in its existing `**Term**:` / `_Avoid_:` format. New ADRs go into `docs/adr/` with the next free four-digit number. Don't create a root `GLOSSARY.md` or a `GLOSSARY-MAP.md`.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `docs/glossary.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0002 (search scope), but worth reopening because…_
