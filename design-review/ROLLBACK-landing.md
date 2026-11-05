# Rolling back the landing page work

The landing page was built on the branch `landing-page`, started from `deploy/vercel` (ORIGINAL) on 2026-11-04.
Before any change, the starting point was saved as the branch `backup/pre-landing` and the annotated tag `pre-landing`
(commit `8a787af`, "chore: snapshot before landing page"). The repository has no remote, so nothing was pushed.

| To | Run (Git Bash, in the repository folder) |
| --- | --- |
| Abandon the work and go back to where it started | `git switch deploy/vercel` |
| Restore the exact snapshot on a new branch | `git switch -c restore-pre-landing pre-landing` |
| Undo only the last step (adds a new commit that reverses it; history is kept) | `git revert HEAD` |

Nothing here rewrites history: `landing-page` keeps every commit, so switching back to it later picks the work up again.
