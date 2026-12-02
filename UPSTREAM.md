# Upstream source

NexusIDE is built on Code - OSS, the open-source core of Visual Studio Code.

| Item | Value |
| --- | --- |
| Upstream repository | https://github.com/microsoft/vscode |
| Release tag | `1.148.0` |
| Commit | `661626d0e72f97806550790a98fb87116c9db825` |
| Imported on | 2026-11-17 (`1.146.0`, `69047191fc427f2f92828279aae1d90d8eeda7ab`) |
| Updated on | 2026-12-01 |
| License | MIT (see `LICENSE.txt` and `ThirdPartyNotices.txt`) |

The source was copied as a single snapshot commit. Microsoft's git history was not
imported because of its size.

## Files left out of the snapshot

| Path | Reason |
| --- | --- |
| `README.md` | This repository keeps its own README. |
| `.github/workflows/*.yml` | Microsoft's CI workflows target Microsoft's private build runners and would fail or queue indefinitely in this repository. The other upstream files of the folder, such as `workspace_image/`, are kept unchanged because the build scripts import them; GitHub runs only the workflow files, so they never run. NexusIDE's own workflows sit next to them. |
| `extensions/copilot/test/simulation/cache/base.sqlite` | Stored in Git LFS upstream; the LFS content could not be downloaded at import time. Used only by the Copilot simulation tests. |
| `extensions/copilot/test/simulation/cache/layers/225c3482-5729-4633-9555-da6ddb7cbd51.sqlite` | Same as above. |

All other upstream files are unchanged in the import commit. NexusIDE changes are made
in later commits so they can be reviewed separately from the upstream code.

## Tests that do not apply

19 build tests read Microsoft's CI workflows, which are left out above, so they cannot pass here. `pnpm run check` leaves out exactly those tests, by name, and prints them on every run; the other tests of their files run. The names are kept in `NOT_APPLICABLE` in `build/nexus/check.ts`, and the gate fails if a listed file or test no longer exists. NexusIDE's own CI, `.github/workflows/nexus-check.yml`, runs `pnpm run check` on Linux and Windows for every pull request to `main` and every push to `main`; these tests still don't apply, because they test Microsoft's workflows, not that one. The gate runs the build tests on Linux only, as upstream's Compile & Hygiene job does; on Windows it says so and moves on.

| Build test file | Tests left out | They read |
| --- | --- | --- |
| `build/lib/test/agentHostTestSelection.test.ts` | 3 of 11 | `pr.yml` and the `pr-*-test.yml` workflows |
| `build/lib/test/detectChanges.test.ts` | 10 of 18 | `pr.yml` and the `pr-*-test.yml` workflows |
| `build/lib/test/detectMissingCaches.test.ts` | 5 of 7 | `pr-pnpm-store.yml` and `pr-win32-test.yml` |
| `build/lib/test/workspaceImage.test.ts` | 1 of 5 | `pr-workspace-images.yml` |

## Updating to a newer upstream release

Code - OSS ships a release about every week. The `Upstream Release Check` workflow (`.github/workflows/upstream-release-check.yml`) runs every Monday and opens an issue when a release newer than the tag above is out. To check by hand, run `node build/upstream.ts check`. Behind a proxy, set `NODE_USE_ENV_PROXY=1` first.

To update, start from a clean branch off `main`:

1. Run `node build/upstream.ts apply` (or `apply <tag>` for a specific release). It fetches the recorded tag and the new one at depth 1 into `refs/upstream/<tag>`, checks the recorded tag against the commit above, and applies the upstream changes between them with a three-way merge. The paths in the table above are left out. It also updates the table at the top of this file.
2. Resolve the conflicts it lists. Keep the NexusIDE change on top of the upstream one, and follow upstream renames, such as a renamed package, in files NexusIDE added. For `pnpm-lock.yaml`, take the upstream file and carry the NexusIDE dependency changes into it with `pnpm install`; don't merge it by hand. Then `git add` the resolved files.
3. Run `node build/upstream.ts verify`. It confirms that the NexusIDE changes touch the same files on the new release as on the old one, so nothing was lost or brought in by accident.
4. Run `pnpm install`, `pnpm run typecheck-client`, `pnpm run valid-layers-check`, `pnpm run typecheck` in `build/`, and the test suites of the areas that had conflicts.
5. Commit the update as one commit, `Update the Code-OSS base from <old> to <new>.`, and add an entry to `docs/PROGRESS_LOG.md`.
