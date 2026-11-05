# Rolling back the brand package

The ImpactLoop brand package (D163) was applied on the branch `brand-package`, started from `landing-page` at `34240dd`
on 2026-11-05. Before any change, that point was saved as the annotated tag `pre-brand`. Nothing was pushed.

The branch holds six commits after `pre-brand`: `d5c136a` (the package's files and tokens), `39dadeb` (the app and
landing page on them, with the tests), `452d98a` (the landing page's pictures taken again), `65c3065` (D163's
documents), `06f3218` (D164's decisions, with their tests) and the docs commit after it.
[BRAND-RESULTS.md](BRAND-RESULTS.md) records what changed, how it was checked and why each choice was made.

| To | Run (Git Bash, in the repository folder) |
| --- | --- |
| Go back to the page and app before the brand package | `git switch landing-page` |
| Restore the exact state before it on a new branch | `git switch -c restore-pre-brand pre-brand` |
| Undo the whole brand package on this branch (one new commit reverses each step, newest first; history is kept) | `git revert --no-edit pre-brand..HEAD` |
| Undo only the last step (adds a new commit that reverses it; history is kept) | `git revert HEAD` |

Nothing here rewrites history: `brand-package` keeps every commit, so switching back to it later picks the work up again.
