---
name: commit
description: Commit the working tree as small conventional commits, one per logical chunk of work. Use when the user says "commit", "micro commit", "commit this", or "/commit". Pushes straight to main and watches CI.
model: claude-haiku-5-5
---

# Commit

Group the uncommitted work into micro commits and push them to `main`. Runs in this session right after `code-review`: you already know the diff, so don't re-read it, review it again, or run the checks again. If `code-review` hasn't run on the current diff, run it first.

CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build` on every push to `main`. The pre-push hook in `lefthook.yml` runs `npm run check` first.

## Steps

1. Check the state:

   ```bash
   git status --short && git diff --stat HEAD && ls .git/MERGE_HEAD .git/rebase-merge .git/rebase-apply 2>/dev/null
   ```

   Stop if the last command lists anything (a merge or rebase is in progress), or if `code-review` ended with `Ready to commit: no`. If you're on another branch, `git switch main` first; the uncommitted work comes along.

2. Group from what you already know: each commit is one change a reviewer could revert. Tests go with their code, `package-lock.json` with `package.json`, a WGSL change with the JS that binds or feeds it, and an `AGENTS.md` status update with the step it describes. A file with two changes goes in the commit of its main one. Read a file's diff only if you don't know what changed in it. Never commit `index.html` or `dev.html` changes on their own; they go with the `src/` change that regenerated them. Never force-add gitignored files.
3. Commit each group with `git add <paths> && git commit -m "<subject>"`. Never pass `--no-verify`. If a hook fails, fix it and retry once; otherwise stop and report.
4. Push, then watch the CI run for the pushed commit:

   ```bash
   git pull --rebase origin main && git push origin main
   sha=$(git rev-parse HEAD)
   until id=$(gh run list --commit "$sha" --limit 1 --json databaseId -q '.[0].databaseId') && [ -n "$id" ]; do sleep 5; done
   gh run watch --exit-status "$id"
   ```

   If the rebase conflicts, `git rebase --abort` and report. If CI fails, fix it and push again before starting anything else.

## Rules

- Format: `type: subject`, type one of `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Subject: lowercase, imperative, no period, under 72 characters. Add a body only for a reason the subject can't give.
- Write subjects and bodies with the `humanizer` skill's rules: plain words, no inflated claims.
- No trailers, co-authors, or "Generated with" lines. Never force-push or open a pull request.

## Report

The commits as `sha subject` and the CI result with its run URL.
