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
The project surface that holds a folder's **Project grill**, **Task board**, and **Delegate**s.
_Avoid_: Chat panel, Linear

**Project grill**:
The one-time interview that produces a project folder's **Project plan**.
_Avoid_: Task grill, onboarding

**Project plan**:
A project folder's **Module** → **Task** roadmap, the file `docs/PROJECT_PLAN.md`. The folder is incomplete without it, and skipping the **Project grill** leaves a plan with no **Module**s.
_Avoid_: Spec, ticket list, stub

**Task board**:
The editable view of a **Project plan**.
_Avoid_: Issue tracker, Linear board

**Module**:
A named group of **Task**s in a **Project plan**. A plan has no deeper nesting.
_Avoid_: Epic, feature, milestone

**Task**:
One unit of work in a **Module**. A **Task** is **Ready**, **In progress**, **Review**, or **Done**.
_Avoid_: Issue, ticket, subtask

**Ready**:
The **Task** state in which the user may **Delegate** the **Task** or remove it from the **Project plan**.
_Avoid_: Backlog, Todo

**In progress**:
The **Task** state while a **Delegate** is running and no pull request is open yet.
_Avoid_: Active, started

**Review**:
The **Task** state while its pull request is open.
_Avoid_: Approved, in progress

**Done**:
The **Task** state after its pull request is merged.
_Avoid_: Closed, archived

**Delegate**:
Giving a **Ready** **Task** to a new agent thread, which starts with a **Task grill**.
_Avoid_: Assign, auto-build

**Task grill**:
The choice-card interview that opens a **Delegate**.
_Avoid_: Project grill

**Task branch**:
The one git branch for a **Task**, named `task/<module-slug>/<task-slug>`.
_Avoid_: Feature branch
