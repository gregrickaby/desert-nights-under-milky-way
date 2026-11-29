---
name: commit
description: Commit the working tree as small conventional commits, one per logical chunk of work. Use when the user says "commit", "micro commit", "commit this", or "/commit". Pushes straight to main.
model: haiku
context: fork
background: false
---

# Commit

Group the uncommitted work into micro commits and push them to `main`. CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build` on every push. The pre-push hook in `lefthook.yml` runs `npm run check` first.

You run in a fresh context on Haiku: you can't see the conversation, and nobody answers questions. Make each call yourself with the rules below, and explain it in the report. Never force-push, tag, or open a pull request.

## 1. Check the review

The `code-review` skill records a hash of the tree it passed. Compare it with the current tree before anything else:

```bash
cmp -s <(~/.claude/scripts/tree-hash.sh) "$(git rev-parse --git-dir)/review-passed" && echo reviewed || echo not-reviewed
```

If it prints `not-reviewed`, commit nothing and report: "The tree changed since the last passing review, or none ran. Run code-review first." Don't edit any file before committing; the hash covers the whole tree.

## 2. Commit

1. Check the state:

   ```bash
   git status --short && git diff --stat HEAD && ls .git/MERGE_HEAD .git/rebase-merge .git/rebase-apply 2>/dev/null
   ```

   Stop and report if the last command lists anything (a merge or rebase is in progress). If you're on another branch, `git switch main` first; the uncommitted work comes along.

2. Read the diff one file or group at a time (`git diff HEAD -- <paths>`), and new text files in full.
3. Group: each commit is one change a reviewer could revert. Tests go with their code, `package-lock.json` with `package.json`, a WGSL change with the JS that binds or feeds it, and an `AGENTS.md` status update with the step it describes. A file with two changes goes in the commit of its main one. Never commit `index.html` or `dev.html` changes on their own; they go with the `src/` change that regenerated them. Never force-add gitignored files.
4. Commit each group with `git add <paths> && git commit -m "<subject>"`. Never pass `--no-verify`. If a hook fails on formatting, fix it and retry once; otherwise stop and report.
5. Push and find the run:

   ```bash
   git pull --rebase origin main && git push origin main
   gh run list --commit "$(git rev-parse HEAD)" --limit 1 --json databaseId,url -q '.[0]'
   ```

   If the rebase conflicts, `git rebase --abort` and report. Don't wait for CI; the main session watches it.

## Rules

- Format: `type: subject`, type one of `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Subject: lowercase, imperative, no period, under 72 characters. Before each commit, check `git diff --cached` against the subject. Add a body only for a reason the subject can't give.
- Plain words and no inflated claims, per the `humanizer` skill.
- No trailers, co-authors, or "Generated with" lines.

## Report

The commits as `sha subject`, the CI run ID and URL (or the pushed SHA if none is listed yet), files left uncommitted and why, and any call you made on your own.
