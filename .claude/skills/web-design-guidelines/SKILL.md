---
name: web-design-guidelines
description: Review UI code for Web Interface Guidelines compliance. Use when asked to "review my UI", "check accessibility", "audit design", "review UX", or "check my site against best practices".
metadata:
  author: vercel
  version: "1.0.0"
  argument-hint: <file-or-pattern>
---

# Web Interface Guidelines

Review files for compliance with Web Interface Guidelines.

## How It Works

1. Read the guidelines in `command.md`, next to this file
2. Read the specified files (or prompt user for files/pattern)
3. Check against all rules in the guidelines
4. Output findings in the terse `file:line` format

## Guidelines Source

The guidelines are vendored in this skill's folder:

```
.claude/skills/web-design-guidelines/command.md
```

Read that file; don't fetch the rules from the network. It holds all the rules and the output format, copied from vercel-labs/web-interface-guidelines at commit 4ecfb9f (the version on `main` on November 1, 2026) under the MIT license. Its header gives the source, the date and the license. Every review therefore applies the same rules; to take a newer upstream version, replace `command.md` on purpose and review the diff.

Local change: upstream, this skill fetched `main/command.md` before each review. `skills-lock.json` still records the upstream `SKILL.md` hash, so updating the skill from vercel-labs/agent-skills brings the fetch back; re-apply this change after an update.

## Usage

When a user provides a file or pattern argument:
1. Read the guidelines in `command.md`, next to this file
2. Read the specified files
3. Apply all rules from the guidelines
4. Output findings using the format specified in the guidelines

If no files specified, ask the user which files to review.
