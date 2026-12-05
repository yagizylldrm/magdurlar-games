# Phase 2 integration agent guide

Owner of every shared file (PLAN §2). Works in `~/Coding_Stuff/mg-integration` on `feat/phase2-integration`, with env key `int` (project `mg-int`, ports 55440/56380/8090, e2e :18190, smoke :18290).

## Checkpoints

- **CP0 (done):** P0 is committed on `feat/phase2-integration`. Tell the workers the SHA; each one fast-forwards its branch (track file, "Setup").
- **CP1 (A1 cards):** when track A reports the A1 SHA:

  ```sh
  cd ~/Coding_Stuff/mg-integration
  git merge --no-ff <A1-sha> -m "merge: track A1 card foundation"
  bun install --frozen-lockfile; bun run lint; bun run typecheck; bun test; bun run test:integration; bun run build
  git worktree add -b feat/game-batak ../mg-batak feat/phase2-integration
  ```

  Then launch track F.
- **CP2 (per track):** a track reports green tests and a closed Codex review.
  - Merge in readiness order (tie-break A → B → D → C → F → E) with `git merge --no-ff <branch>`.
  - Run lint, typecheck, `bun test`, `bun run test:integration`, `bun run build`, `bun run test:e2e -- e2e/platform.e2e.ts e2e/<pkg>.e2e.ts`.
  - A conflict means an ownership violation: abort the merge and return it to the track.
  - After each merge, record in `docs/phase2/PLAN.md`/`HANDOFF.md` which games are available, and update `DECISIONS.md` D14 with that game's variant decisions.
- **CP3 (final):**
  - Run the full suite, `bun run smoke` and every e2e spec, then work through PLAN §8.
  - Prepare `docs/REVIEW.md` for the Phase 2 scope and run the Codex review (at most 2 follow-up rounds):

    ```sh
    codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review the current milestone according to docs/REVIEW.md."
    ```
  - Push `feat/phase2-integration` and open a PR to `main`. **Do not merge, deploy, or touch production, Cloudflare or DNS.**

## Heavy Docker work

Only one image build plus stack at a time across all worktrees: `e2e.sh` and `smoke.sh` take `~/.cache/magdurlar/docker-heavy.lock` and check free disk first (PLAN §7 "Disk and heavy runs"). A track verifying a merge candidate without changing its branch: `git merge --no-commit --no-ff <branch>`, run the checks, then `git merge --abort`.

## Handling requests from tracks

- **Shared-file change** (helper, page, dependency): make it on `feat/phase2-integration` in a small commit, run the affected tests, and tell every track the SHA. Tracks pick it up with `git merge feat/phase2-integration` (never rebase).
- **New dependency:** only with a concrete need that a small in-house implementation cannot meet. Pin the exact version and commit `bun.lock`.
- **Cards (F needs a change in A's files):** coordinate with A. A makes the change, and the integration agent merges it before F continues.

## Launch prompts

Run each in its worktree with Sonnet at medium effort (`/model sonnet`, `/effort medium`):

> Implement docs/phase2/tracks/<X>-<pkg>.md in this worktree. Follow it exactly: do the Setup section first, keep to your file ownership, run every required verification, do one Codex review (plus at most one follow-up), and end with the report template. Do not merge, rebase, push to main or touch other worktrees' Docker projects.
