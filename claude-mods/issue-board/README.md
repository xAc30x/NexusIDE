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
| Backlog | Open, with `needs-triage` or without a `ready-` label |
| Todo | Open, with `ready-for-agent` |
| In Review | Open, with `ready-for-human` |
| Done | Closed |

`needs-triage` wins over a `ready-` label, and `ready-for-human` wins over `ready-for-agent`.
