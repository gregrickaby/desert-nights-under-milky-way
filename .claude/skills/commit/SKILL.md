---
name: commit
description: Commit the working tree as small conventional commits, one per logical chunk of work. Use when the user says "commit", "micro commit", "commit this", or "/commit". Pushes a task branch and opens a pull request for the owner to merge.
---

# Commit

Group the uncommitted work into micro commits, push the branch, and open a pull request. Runs in this session right after `code-review`: you already know the diff, so don't re-read it, review it again, or run the checks again. If `code-review` hasn't run on the current diff, run it first.

CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build` on every pull request to `main`. Open the pull request and leave the merge to the owner.

## Steps

1. Check the state:

   ```bash
   git status --short && git diff --stat HEAD && ls .git/MERGE_HEAD .git/rebase-merge .git/rebase-apply 2>/dev/null
   ```

   Stop if the last command lists anything (a merge or rebase is in progress), or if `code-review` ended with `Ready to commit: no`. On `main`, or on a branch whose pull request already merged (`gh pr view --json state -q .state` prints `MERGED`), run `git fetch origin main && git switch -c <type>/<short-slug> origin/main` first; the uncommitted work comes along. `<type>` is the type of the main change, and `<short-slug>` is two to four words of its subject in kebab case, such as `feat/owl-eyeshine`.
2. Group from what you already know: each commit is one change a reviewer could revert. Tests go with their code, `package-lock.json` with `package.json`, a WGSL change with the JS that binds or feeds it, and an `AGENTS.md` status update with the step it describes. A file with two changes goes in the commit of its main one. Read a file's diff only if you don't know what changed in it. Never commit `index.html` or `dev.html` changes on their own; they go with the `src/` change that regenerated them. Never force-add gitignored files.
3. Commit each group with `git add <paths> && git commit -m "<subject>"`. Never pass `--no-verify`. If a hook fails, fix it and retry once; otherwise stop and report.
4. Push, then open the pull request unless the branch already has an open one:

   ```bash
   git push -u origin HEAD && {
     [ "$(gh pr view --json state -q .state 2>/dev/null)" = OPEN ] ||
       gh pr create --base main --title "<type: subject for the whole pull request>" --body "<one line per commit>"
   }
   ```

   Don't merge it. The pull request squashes into one commit on `main` when the owner merges it, and its title becomes that commit's subject, so it follows the format below.

## Rules

- Format: `type: subject`, type one of `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Subject: lowercase, imperative, no period, under 72 characters. Add a body only for a reason the subject can't give.
- Write subjects and bodies with the `humanizer` skill's rules: plain words, no inflated claims.
- No trailers, co-authors, or "Generated with" lines. Never push to `main`.

## Report

The commits as `sha subject` and the pull request URL.
