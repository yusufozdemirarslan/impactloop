# Rolling back the Gallup UI redesign

The redesign is on the branch `gallup-ui-redesign`. It starts from `ux-audit-implementation` (the original branch) at `c2f70f9`. That commit is also saved as the tag `pre-gallup-ui` and the branch `backup/pre-gallup-ui`. The original branch has no redesign commits.

The repo has no remote, so these backups exist only on this computer.

**Throw away the redesign.** The original branch is untouched:

```bash
git switch ux-audit-implementation
git branch -D gallup-ui-redesign   # optional
```

**Restore the exact pre-redesign state anywhere:**

```bash
git switch -c restore-pre-gallup pre-gallup-ui
```

**Undo just the last step on the redesign branch:**

```bash
git revert HEAD
```
