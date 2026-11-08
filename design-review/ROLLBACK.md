# Rolling back

## The UI/UX quality pass of November 7, 2026

The pass is on the branch `ui-polish-2026-11-07`. It starts from `chore/token-optimization` (the original branch) at `d9f4ebd`, the snapshot commit "chore: snapshot before UI polish". That commit is also saved as the annotated tag `pre-ui-polish-2026-11-07` and the branch `backup/pre-ui-polish-2026-11-07` (the undated names `pre-ui-polish` and `backup/pre-ui-polish` belong to the pass of November 5). The original branch gets no commits from this pass. The repo has no remote, so nothing was pushed.

**Discard the whole pass:** switch back to the original branch. Nothing from the pass is on it.

```bash
git switch chore/token-optimization
git branch -D ui-polish-2026-11-07   # optional
```

**Restore the exact snapshot anywhere:**

```bash
git switch -c restore-pre-ui-polish pre-ui-polish-2026-11-07
```

**Undo single commits** of the pass, newest first, without rewriting history:

```bash
git switch ui-polish-2026-11-07
git log --oneline pre-ui-polish-2026-11-07..HEAD   # the pass's commits
git revert <commit>
```

A reverted commit that changed a screen's parity records needs its records commit (`test(parity): re-record ...`) reverted with it.

**Vercel.** The pass went live on November 8, 2026 as deployment `dpl_79HZZ4yxdbpRqg7y2PjKXF8Cn9ju` (https://impactloop-app.vercel.app). Built from commit `30c724d` with no migration, by CLI deploy: the project has no Git connection, so no push redeploys anything. The previous production deployment is `dpl_7Kof1ejKND2kAe1dktRwmmSZpxTA` (branch `qa-fixes` at `7e7e842`).

```bash
npx vercel rollback                    # restores the previous production deployment
npx vercel promote <deployment-url>    # after a rollback, new deploys stay out of production until one is promoted
```

After `vercel rollback`, Vercel stops assigning the production domain to new deployments automatically. The next `vercel deploy --prod` builds but does not go live until `npx vercel promote <its URL>` runs.

## Rolling back the Gallup UI redesign

The redesign is on the branch `gallup-ui-redesign`. It starts from `ux-audit-implementation` (the original branch) at `c2f70f9`. That commit is also saved as the tag `pre-gallup-ui`; the duplicate branch `backup/pre-gallup-ui` was deleted after the merge, once the new backup bundle held it (D71). The original branch has no redesign commits.

The open-issues fixes are on the branch `open-issues`, which starts from the redesign's last commit, `b576bdd`. That commit is also saved as the tag `pre-open-issues`.

On November 3, 2026, after the two green full checks (ENG-05), the work merged into `main` with two `--no-ff` merges (ENG-09, D71):

- `ac522b2` merges `ux-audit-implementation` (`c2f70f9`).
- `9f80746` merges `open-issues` (`c808259`), which brings the redesign and the open-issues fixes.

`main` then held exactly the tree of `open-issues`. The branches themselves are unchanged.

The items held back for the owner, the review fixes and D149 are on the branch `finish-open-items`, which starts from `main` at `80a6026`. That commit is also saved as the tag `pre-finish-open-items`. On November 4, 2026, after two consecutive green full checks at `727c74b` (D150), `e55d25c` merges `finish-open-items` (`5ce3c6b`) into `main` with `--no-ff`. `main` then held exactly the tree of `finish-open-items`, and the branch itself is unchanged.

## Backups

The repo has no remote. The backup files are in `C:\Users\yusuf\impactloop-backup\`, outside the repo and outside the Google Drive-synced Desktop (D65).

Made after the merge of `finish-open-items`, on November 4, 2026:

- `impactloop-2026-11-04-finished.bundle`: a git bundle of every branch and tag, with complete history. It holds the branches `main`, `ux-audit-implementation`, `gallup-ui-redesign`, `open-issues` and `finish-open-items`, and the tags `pre-ux-audit`, `pre-gallup-ui`, `pre-open-issues` and `pre-finish-open-items`.
- `artifacts-2026-11-04.zip`: the same ignored folders as the November 3 zip, as they were after this merge, with a consistent copy of `db/impactloop.db` that holds the release check's two test reports. It holds no `.env`.

Made after the first merge, on November 3, 2026:

- `impactloop-2026-11-03-merged.bundle`: a git bundle of every branch and tag, with complete history. It holds the branches `main`, `ux-audit-implementation`, `gallup-ui-redesign`, `open-issues` and `backup/pre-gallup-ui` (deleted from the repo afterwards; the tag `pre-gallup-ui` names the same commit), and the tags `pre-ux-audit`, `pre-gallup-ui` and `pre-open-issues`.
- `artifacts-2026-11-03.zip`: the ignored files that are hard to recreate, as they were after the merge. It holds `design-review/before`, `design-review/after` and `design-review/gallup-ref`, `reports/` (the eval reports and the spend ledger), `db/impactloop.db` (a consistent copy of the local demo database) and `.impeccable/`. It holds no `.env`.

Made before the open-issues fixes, on November 1, 2026:

- `impactloop-2026-11-01.bundle` (about 2 MB): every branch and tag as they were then. It holds the branches `main`, `ux-audit-implementation`, `gallup-ui-redesign`, `backup/pre-gallup-ui` and `open-issues`, and the tags `pre-ux-audit`, `pre-gallup-ui` and `pre-open-issues` (the restore point at `b576bdd`).
- `artifacts-2026-11-01.zip` (about 48 MB): the same folders as they were then. It holds no `.env`.

One more file, `impactloop-db-before-eng11.db`, is `db/impactloop.db` as it was on November 2, 2026, before ENG-11 added the approved example leadership summary to it (ENG-11 changed nothing else). Since then the app and the four full checks have added rows (test reports, AI spending, the audit log), so copying it back loses those; the November 4 zip holds the newest copy. To go back to any of these copies, stop the app and copy it over `db/impactloop.db`.

All of these files are still only on this computer. Copy them off the PC, to a USB drive, another disk or a manual cloud upload, and make new ones after each milestone.

**Restore from the backups:**

```powershell
git bundle verify C:\Users\yusuf\impactloop-backup\impactloop-2026-11-04-finished.bundle
git clone C:\Users\yusuf\impactloop-backup\impactloop-2026-11-04-finished.bundle C:\dev\impactloop-restore
```

The clone checks out `main` and lists the other branches under `origin/` (`git branch -a`). The zip keeps each folder at its top level: put `before`, `after` and `gallup-ref` in `design-review/`, `impactloop.db` in `db/`, and `reports` and `.impeccable` at the repo root. Then `npm run setup` installs the packages and writes a new `.env` (put the key in it by hand); it keeps the restored database.

**Undo a merge on `main`.** Each merge is one commit that `git revert -m 1` undoes. Undo the newest first:

```bash
git switch main
git revert -m 1 e55d25c   # undoes the finish-open-items work, keeps everything merged on November 3
git revert -m 1 9f80746   # afterwards, only to undo the redesign and the open-issues fixes, keeps the UX audit
git revert -m 1 ac522b2   # afterwards, only to undo the UX audit as well
```

**Throw away the redesign on the branches.** The original branch is untouched:

```bash
git switch ux-audit-implementation
git branch -D gallup-ui-redesign   # optional
```

Deleting the branch does not change `main`; there, use the revert above.

**Restore the exact pre-redesign state anywhere:**

```bash
git switch -c restore-pre-gallup pre-gallup-ui
```

**Restore the state before the open-issues fixes:**

```bash
git switch -c restore-pre-open-issues pre-open-issues
```

**Restore `main` as it was before the merge of `finish-open-items`:**

```bash
git switch -c restore-pre-finish-open-items pre-finish-open-items
```

**Undo the redesign's final polish in one file** (`1602497`, the redesign's last change to the app):

```bash
git restore --source 1602497^ -- <file>
```

The file goes back to how it was before that commit. Later fixes to the same file, from `open-issues` and now in `main`, go with it, so read `git diff` before committing.
