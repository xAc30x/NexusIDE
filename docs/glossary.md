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
