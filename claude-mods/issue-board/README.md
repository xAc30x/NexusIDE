# Issue board

A Claude Code mod. `/board` opens a board of the GitHub issues and pull requests of xAc30x/NexusIDE. It uses no AI. It is not part of the NexusIDE build.

It reads GitHub through the `gh` command-line tool, which must be installed and signed in (`gh auth login`).

## Use it

In a terminal, from the repository folder:

```
claude --plugin-dir ./claude-mods/issue-board
```

The desktop app takes no such flag. Set the `CLAUDE_CODE_PLUGIN_DIRS` environment variable to the full path of this folder instead.

## Change an issue

Pick an issue, then use the Status and Priority menus beside it. Each pick is saved to GitHub at once, and the board shows it after GitHub confirms it. Done asks first, because it closes the issue. Picking another status opens it again.

A change swaps only the status or priority label and keeps every other label. The board cannot create or delete issues, and pull requests are read-only.

The sign-in needs permission to edit issues. Without it, the board still shows them.

## Check it

```
claude plugin validate ./claude-mods/issue-board
claude plugin test ./claude-mods/issue-board
```

## Priorities

The labels `priority-high`, `priority-medium` and `priority-low`. Each group lists its issues by priority, then newest first.

## Statuses

| Status | Rule |
| --- | --- |
| Backlog | Open, with `needs-triage` or with none of the labels below |
| Todo | Open, with `ready-for-agent` or `ready-for-human`; the list says which |
| In Progress | Open, with `in-progress` |
| In Review | Open, with `in-review` |
| Done | Closed |

`needs-triage` wins over every other label. Otherwise the furthest step wins: `in-review`, then `in-progress`, then the `ready-` labels. An issue with both `ready-` labels is shown as ready for a human.
