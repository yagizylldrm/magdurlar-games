# Phase 6G.1: final release verification

Date: 2026-12-09. Branch `feat/phase6-privacy-compliance`, product revision `84dc221` (production base `dd47a9c`). This was a verification task: **no product code changed**; this commit adds documentation only. Nothing was deployed, merged, tagged or run on Nitro; no timer, systemd unit, Cloudflare or Kopia setting was touched. This is an engineering verification, not a legal or compliance approval.

## 1. Repository audit

| Check | Result |
| ----- | ------ |
| Branch / HEAD / ancestry | `feat/phase6-privacy-compliance` at `84dc221`; `dd47a9c` (= `origin/main`) is an ancestor; 52 commits ahead, 287 files changed (+21,018 / -1,028). The working tree was clean before this documentation commit. |
| Other worktrees and branches | Eleven sibling worktrees (games, UI, integration) left untouched. |
| Tracked secrets, credentials, dumps, personal data | None found: no `.env`, key, certificate, dump, archive or log files are tracked (only `.env.example`); a scan of every added line for private-key headers, cloud/API token formats and quoted password literals found only fixed test passwords in tests; the only address in added lines is the proposed privacy mailbox plus RFC 5737 documentation IPs and loopback. Three screenshots of the draft legal pages (about 1 MB each) are tracked; they show draft text only. The repository is public. |
| Migrations | Two, strictly after the init migration: `20261208120000_privacy_lifecycle` then `20261209120000_legal_acceptance`; `migration_lock.toml` unchanged. Applied from empty and from the Phase 5 schema in the upgrade rehearsal and the integration suite. |
| Legal documents | `packages/shared/src/legal.ts` holds six documents, every version `status: "draft"`; there is no `"approved"` version anywhere in the registry. |
| Destructive retention | Defaults: `RETENTION_MODE=dry-run`, `RETENTION_EXECUTE_POLICIES` empty (code, `compose.yaml`, `.env.example`); `execute` still needs named policies. |
| Registration | Fail-closed: default `closed`; production forces closed unless `COMPLIANCE_LAUNCH_APPROVED=true`; `.env.example` and `compose.yaml` default it to `false`; a leftover `invite` value means closed. |

## 2. Final verification (same product revision `84dc221`)

| Check | Result |
| ----- | ------ |
| Unit tests (`bun test`, excluding integration and E2E) | 661 passed, 0 failed |
| API integration suite (isolated Postgres 18 and Redis 8, new database, `migrate deploy` first) | 321 passed, 0 failed (22 files) |
| Typecheck (`bun run typecheck`) | passed |
| Lint (`biome check .`, 472 files; also over `git ls-files`) | clean |
| Markdown | Biome does not lint Markdown and none of the repository's tools does; checked with a script instead: balanced code fences, no trailing whitespace or tabs, one final newline, every relative link resolves, over all tracked and new `.md` files: no problem |
| `git diff --check` | clean |
| Production build (`bun run build`) | passed; engine-leak check passed (38 files scanned) |
| Chromium E2E, retries 0, full suite | **97 passed, 2 skipped, 0 failed** (5.7 minutes) |
| Docker smoke (`smoke.sh`) | SMOKE PASSED |
| Permission rehearsal (`permission-rehearsal.sh`, Debian container, stand-in `docker`) | PASSED, 73 checks |
| Recovery rehearsal (`recovery-rehearsal.sh`, Docker) | PASSED, 51 checks |
| Phase 5 upgrade and code rollback rehearsal (`upgrade-rehearsal.sh`, isolated Docker, small data) | PASSED |
| Firefox and WebKit, the full E2E suite | 189 passed, 5 skipped, **4 failed** (Firefox only; below) |

All Docker work used the isolation controls (own project names, subnets, ports, heavy-run lock, disk preflight); the rehearsal stacks were removed afterwards.

### Firefox and WebKit

WebKit: 96 passed, 0 failed (the skip-link test is skipped on WebKit because WebKit on macOS leaves links out of the Tab order; the screenshot-generation specs are skipped on both). Firefox: 93 passed, **4 failed**, all with the same error, `frame.evaluate: Page crashed`, raised inside the axe accessibility scan (`AxeBuilder.analyze`):

1. `a11y.e2e.ts` lobby, dialogs and profile (older, Phase 5)
2. `a11y.e2e.ts` Tavla mid-turn (older, Phase 5)
3. `legal.e2e.ts` pending-terms banner on the signed-in profile (6D)
4. `privacy.e2e.ts` phone layout (6C)

These are the **known Firefox axe crashes** recorded in `phase6c.md`, `phase6d.md` and `phase6e.md`: the Playwright Firefox page dies inside axe on a few pages; the cause is not understood. They are not new, are not caused by this phase's changes (two of them are in tests this phase did not touch), and were not hidden: the Firefox scan was not disabled, and the same pages pass the axe scan in Chromium and WebKit. The accessibility scans of those four pages therefore passed in **Chromium and WebKit only**. Firefox without the scan passed the phone layout test in an earlier run (6C); it was not re-run without the scan here.

### What was not verified

Real systemd, real Docker on Nitro, CachyOS, a production-sized dataset, a Kopia or R2 restore, Safari with the "all controls" Tab setting, the Nitro Cloudflare Tunnel, and mail delivery to the privacy mailbox.

## 3. Release preparation

- `docs/phase6/NITRO-DEPLOYMENT.md`: one sequential operator procedure (pre-checks, log preservation, protected backups, release identification, root-owned installation and tarball verification, `stack.env` and trusted Compose, ledger key generation without printing, offline key backup, edge-gateway check, migration, deployment, post-deployment and privacy checks, direct confirmation that registration is rejected, manual backup and snapshot, real-Docker sandbox check through systemd before any timer, timer activation, rollback with code rollback and database restoration distinguished). Every command was compared with `magdurlar-release`, the backup scripts, `ledger-cli.ts`, `compose.yaml` and the API routes. One ordering defect was found and fixed while checking: the first draft ran `verify` before the environment files existed.
- `docs/phase6/RESTRICTED-RELEASE.md`: suitability of each user-facing item for the restricted deployment, the owner decisions D-1 (account deletion without independent journal durability), D-2 (privacy mailbox) and D-3 (operator identity), and the restricted-deployment and global-launch blockers.
- Rollback never restores the database to fix an application fault; code rollback leaves deleted accounts deleted and holds in place; a database restore goes through `restore.sh` with the independent hold register.

## 4. Remaining blockers

Restricted deployment: no existing off-host copy of the application's data; D-1 recorded; D-2 checked; the unit sandbox proven against real Docker before any timer; the offline key copy. Global launch: independent off-host deletion-journal durability and freshness; hold register operations; operator legal identities and postal contact; joint-controller arrangements; privacy mailbox as an operated channel; approval of the legal policies; Cloudflare and R2 transfer assessments; Turkish and international obligations; backup retention approval; actual Nitro systemd verification. None is resolved here; no launch flag was set.

## 5. Difference between tested and final code

None in product code: the verification above ran on `84dc221`; the final commit adds only the three documents named in this file and small pointers in `docs/HANDOFF.md`, `docs/TASKS.md` and `docs/phase6/OPERATOR-CHECKLIST.md`.
