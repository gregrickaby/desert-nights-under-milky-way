---
name: commit
description: Commit the working tree as small conventional commits, one per logical chunk of work. Use when the user says "commit", "micro commit", "commit this", or "/commit". Pushes straight to main.
context: fork
agent: committer
background: false
---

# Commit rules for desert-nights

Commit the uncommitted work and push it to `main`. CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm run build`. The lefthook pre-push hook runs `npm run check` first.

- Branch: if it isn't `main`, `git switch main` first; the uncommitted work comes along.
- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Group a WGSL change with the JS that binds or feeds it, and an `AGENTS.md` status update with the step it describes.
- Never commit `index.html` or `dev.html` on their own; they go with the `src/` change that regenerated them.
- Follow the `humanizer` skill's plain-words rules.
