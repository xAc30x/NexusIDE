# Issue board

A Claude Code mod. `/board` opens a read-only board of the GitHub issues and pull requests of xAc30x/NexusIDE. It never writes to GitHub and uses no AI. It is not part of the NexusIDE build.

It reads GitHub through the `gh` command-line tool, which must be installed and signed in (`gh auth login`).

## Use it

In a terminal, from the repository folder:

```
claude --plugin-dir ./claude-mods/issue-board
```

The desktop app takes no such flag. Set the `CLAUDE_CODE_PLUGIN_DIRS` environment variable to the full path of this folder instead.

## Check it

```
claude plugin validate ./claude-mods/issue-board
claude plugin test ./claude-mods/issue-board
```

## Statuses

| Status | Rule |
| --- | --- |
| Backlog | Open, with `needs-triage` or with none of the labels below |
| Todo | Open, with `ready-for-agent` or `ready-for-human`; the list says which |
| In Progress | Open, with `in-progress` |
| In Review | Open, with `in-review` |
| Done | Closed |

`needs-triage` wins over every other label. Otherwise the furthest step wins: `in-review`, then `in-progress`, then the `ready-` labels. An issue with both `ready-` labels is shown as ready for a human.
