# Issue tracker: Linear

Issues and specs for this repo live in Linear, in workspace [Dev~Doc’s](https://linear.app/devdosdocs), team `DEV` (`Application Developer`), project `NexusIDE` (`P-DEV-1`). Use the Linear MCP tools for all operations. Identifiers look like `DEV-14`.

Stay inside project NexusIDE. Do not create, edit, or close issues in other Linear projects, including SealedNote. GitHub Issues are not the skills tracker.

## Conventions

- **Create an issue**: `CreateIssue` with `team: { key: "DEV" }`, `project: { id: "53e4150d-ac78-42a7-b342-724550af12ff" }`, a title, and a Markdown description.
- **Read an issue**: `RetrieveEntities` with `{ type: "Issue", id: "DEV-14" }`. Request description, labels, comments, parent, and relations when the skill needs them.
- **List issues**: `ListIssues` with `view: { type: "Project", projectId: "53e4150d-ac78-42a7-b342-724550af12ff" }` and the label or state filter the skill needs.
- **Make an issue a sub-issue of a parent**: `CreateIssue` with `parent: { id: "<parent UUID>" }`, or `UpdateIssue` with the same parent after the child exists. The parent id is the issue UUID, not `DEV-14`.
- **Comment on an issue**: `PostComment` with `target: { type: "Issue", id: "<issue UUID>" }`.
- **Apply / remove labels**: `UpdateIssue` with `labels: [{ type: "add", labels: [{ name: "needs-triage" }] }]` or `type: "remove"`.
- **Close**: comment if the skill asks for a closing note, then `UpdateIssue` with `state: { type: "completed" }`. On team `DEV` that state is named `Done`.

Resolve a bare identifier such as `DEV-14` before any write. `RetrieveEntities` returns the UUID those write tools need.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

GitHub pull requests stay on GitHub. A Linear issue may link to a pull request, and that link does not make the pull request a triage item.

## When a skill says "publish to the issue tracker"

Create a Linear issue in project NexusIDE.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. Create it in project NexusIDE and apply that label.
- **Child ticket**: an issue linked to the map as a Linear sub-issue (see **Make an issue a sub-issue of a parent**). Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: Linear issue relations. Mark the child blocked by the blocker with `UpdateIssue` and `issueRelations: [{ isBlockedBy: "<blocker UUID>" }]`. A ticket is unblocked when every blocker is `Done` or `Canceled`.
- **Frontier query**: list the map's open children, drop any with an open blocker or an assignee; first in map order wins.
- **Claim**: `UpdateIssue` assigning the current Linear user, the session's first write. Use `GetCurrentUser` for that user's id.
- **Resolve**: `PostComment` with the answer, then close the issue as in **Close**, then append a context pointer (gist + link) to the map's Decisions-so-far.
