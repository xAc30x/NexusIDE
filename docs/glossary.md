# Glossary

**Instant Grep**:
The local exact and regular-expression search every model calls before it reads a file. Nothing from the index is pasted into the prompt.
_Avoid_: Context Engine, semantic_search, IContextService.

**Indexer**:
The worker thread that builds the index of one commit and exits.
_Avoid_: Reindex command.

**Baseline**:
The commit Instant Grep is anchored to.
_Avoid_: HEAD. The baseline can sit behind it.

**Worktree layer**:
User and agent edits on top of the baseline, listed by git on every query.

**Direct scan**:
The search used when Instant Grep is off, the folder is not a git checkout, Restricted Mode is on, the index is not built yet, or the pattern has no literal to look up. It runs ripgrep under the same ignore rules, and the call still succeeds. Its answers are the reference the index must reproduce.

**Search scope**:
One working directory's view of a search: paths relative to it, one set of glob rules, and the ignore files of both its checkout root and itself. The index and the Direct scan answer through the same Search scope.
_Avoid_: Path model, a bare "scope".

## Agents window

**Agents window**:
The project surface that holds a folder's **Project grill**, **Workspace board**, and **Delegate**s.
_Avoid_: Chat panel, Linear

**Project grill**:
The agent interview that starts when you create a new project folder with New Project. It maps the roadmap before coding. An existing folder does not start one.
_Avoid_: Task grill, onboarding

**Workspace board**:
A project folder's **Milestone** → **Module** → **Task** roadmap, the file `.nexuside/workspace-board.md`. The folder is incomplete without it, and skipping the **Project grill** leaves a board with no **Module**s.
_Avoid_: Spec, ticket list, stub, Task board, Project plan

**Milestone**:
A group of **Module**s that together make one shippable version of the open app.
_Avoid_: Module, release, sprint

**Module**:
A shippable slice of the open app on the **Workspace board**, with a goal and **Task**s. A **Module** is **Locked**, **Ready**, **In Progress**, or **Done**.
_Avoid_: Epic, feature, issue

**Task**:
One concrete piece of work inside a **Module**. A **Task** is **Ready**, **In progress**, **Review**, or **Done**.
_Avoid_: Issue, ticket, subtask

**Ready**:
The **Task** state in which the user may **Delegate** the **Task** or remove it from the **Workspace board**.
_Avoid_: Backlog, Todo

**In progress**:
The **Task** state while a **Delegate** is running and no pull request is open yet.
_Avoid_: Active, started

**Review**:
The **Task** state while its pull request is open, or after merge until the user approves **Done**.
_Avoid_: Approved, in progress

**Done**:
The **Task** or **Module** state after the user approves it. A merged pull request proposes **Done**; it does not grant it.
_Avoid_: Closed, archived

**Delegate**:
Giving a **Ready** **Module** or **Task** to a new agent thread, which starts with a **Task grill** or Module grill.
_Avoid_: Assign, auto-build

**Task grill**:
The choice-card interview that opens a **Delegate**.
_Avoid_: Project grill

**Task branch**:
The one git branch for a **Task**, named `task/<module-slug>/<task-slug>`.
_Avoid_: Feature branch
