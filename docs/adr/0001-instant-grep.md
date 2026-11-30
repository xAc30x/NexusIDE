# Instant Grep

One index per git commit, in the common git dir (`git rev-parse --git-common-dir`): `.git/nexus/crepe/<sha>/`. Linked worktrees share that cache, and the two most recent other commits are kept beside the current one. The index is built in a worker thread of the Agent Host, one `git cat-file --batch` stream per build, and published by renaming a uniquely named staging directory, so concurrent builds never lock each other out. A query reads the bucket offsets in `index.bin` and the posting lists in `postings.bin` from disk; only the path table is held in memory. The renderer receives status only: the commit-document count and the worktree-document count.

Workspace Trust keeps its default. Restricted Mode runs no git and writes nothing under the git dir; the direct scan answers. Instant Grep never overrides git's repository ownership check (`safe.directory`).

The index is anchored to one git commit. User and agent edits sit in a worktree layer on top of that commit, which git lists afresh on every query (`git diff --name-status <sha>` and `git ls-files --others --exclude-standard`), so there is no watcher, no periodic rescan and no timer, and an edit is found by the next query. The index rebuilds in the background when the working state has drifted far from the indexed commit, such as after a big pull or a branch switch, or when the ignore rules change. Until it can answer, the direct scan does.

Candidate files are matched by ripgrep, in a child process, never by a JavaScript regular expression in the Agent Host: the same engine and dialect as the direct scan, and a runaway pattern cannot stall the host.
