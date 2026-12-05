@AGENTS.md

## Orchestration

- Plan: `docs/PLAN.md` (approved; do not replan without an architectural blocker).
- Resume after a context reset from `docs/HANDOFF.md` and `docs/TASKS.md`. Update both before compaction and at milestone ends.
- Codex reviews at checkpoints only (after M1, M2+M3, M4, M5+M6). Prepare `docs/REVIEW.md`, then run:
  `codex exec -m gpt-6.2-sol -c 'model_reasoning_effort="high"' --sandbox read-only "Review the current milestone according to docs/REVIEW.md."`
  Verify each finding before fixing. At most two follow-up rounds per checkpoint, then escalate.
- Never pass conversation history to other agents; share commit SHAs, diffs and concise findings.
- Do not modify global Claude, Codex or OmniRoute settings, production servers, Cloudflare or DNS.
