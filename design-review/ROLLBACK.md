# Rolling back the Gallup UI redesign

The redesign is on the branch `gallup-ui-redesign`. It starts from `ux-audit-implementation` (the original branch) at `c2f70f9`. That commit is also saved as the tag `pre-gallup-ui` and the branch `backup/pre-gallup-ui`. The original branch has no redesign commits.

The open-issues fixes are on the branch `open-issues`, which starts from the redesign's last commit, `b576bdd`. That commit is also saved as the tag `pre-open-issues`.

## Backups

The repo has no remote. On November 1, 2026, before the open-issues fixes, two backup files were made in `C:\Users\yusuf\impactloop-backup\`, outside the repo and outside the Google Drive-synced Desktop (D65):

- `impactloop-2026-11-01.bundle` (about 2 MB): a git bundle of every branch and tag, with complete history. It holds the branches `main`, `ux-audit-implementation`, `gallup-ui-redesign`, `backup/pre-gallup-ui` and `open-issues`, and the tags `pre-ux-audit`, `pre-gallup-ui` and `pre-open-issues` (the restore point at `b576bdd`).
- `artifacts-2026-11-01.zip` (about 48 MB): the ignored files that are hard to recreate. It holds `design-review/before`, `design-review/after` and `design-review/gallup-ref`, `reports/` (the eval reports), `db/impactloop.db` (the local demo database) and `.impeccable/`. It holds no `.env`.

Both files are still only on this computer. Copy them off the PC, to a USB drive, another disk or a manual cloud upload of the two files, and make new ones after each milestone (the merge, the release).

A third file in the same folder, `impactloop-db-before-eng11.db`, is `db/impactloop.db` as it was on November 2, 2026, before ENG-11 added the approved example leadership summary to it (nothing else in that database changed). To go back, stop the app and copy it over `db/impactloop.db`.

**Restore from the backups:**

```powershell
git bundle verify C:\Users\yusuf\impactloop-backup\impactloop-2026-11-01.bundle
git clone C:\Users\yusuf\impactloop-backup\impactloop-2026-11-01.bundle C:\dev\impactloop-restore
```

The clone lists the branches under `origin/` (`git branch -a`). The zip keeps each folder at its top level: put `before`, `after` and `gallup-ref` in `design-review/`, `impactloop.db` in `db/`, and `reports` and `.impeccable` at the repo root. Then `npm run setup` installs the packages and writes a new `.env` (put the key in it by hand); it keeps the restored database.

**Throw away the redesign.** The original branch is untouched:

```bash
git switch ux-audit-implementation
git branch -D gallup-ui-redesign   # optional
```

**Restore the exact pre-redesign state anywhere:**

```bash
git switch -c restore-pre-gallup pre-gallup-ui
```

**Restore the state before the open-issues fixes:**

```bash
git switch -c restore-pre-open-issues pre-open-issues
```

**Undo the redesign's final polish in one file** (`1602497`, the redesign's last change to the app):

```bash
git restore --source 1602497^ -- <file>
```

The file goes back to how it was before that commit. On `open-issues`, later fixes to the same file go with it, so read `git diff` before committing.

**After the merge (ENG-09, D71):** the redesign and the open-issues fixes reach `main` together in the second `--no-ff` merge commit, after the UX-audit merge. `git revert -m 1 <that merge commit>` on `main` undoes both in one step and keeps the UX-audit merge.
