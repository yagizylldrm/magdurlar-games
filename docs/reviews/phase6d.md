# Phase 6D review: legal pages, policy versioning and registration notices

Branch `feat/phase6-privacy-compliance`, starting at `bf60110`; production base `dd47a9c`. Nothing was pushed, merged or deployed; no production system, setting or vendor was touched. **Every legal text is an unapproved draft. This is an engineering review, not legal advice and not a GDPR or KVKK certification. Registration was not opened.**

## Scope

Policy registry and approval model, validated operator configuration and launch gate, six bilingual draft documents and public pages, registration declarations and acceptance records, existing-user transition, browser-storage audit, account-wide password reauthentication limit, and a narrow independent review.

## Verification

Run on the final code with an isolated local PostgreSQL and Redis (the pre-existing `mg-int-*` containers were not used).

| Check                                  | Result                                     |
| -------------------------------------- | ------------------------------------------ |
| Unit                                   | 638 passed, 0 failed                       |
| Integration                            | 261 passed, 0 failed                       |
| Typecheck, lint (including Markdown)   | passed                                     |
| Production build and engine-leak check | passed                                     |
| Chromium end-to-end, retries disabled  | 82 passed (12 of them new legal tests)     |
| Legal tests on WebKit                  | 11 passed, 1 skipped (see below)           |
| Legal tests on Firefox                 | 11 passed, 1 failed (axe crash, see below) |
| Docker smoke                           | passed                                     |
| `git diff --check dd47a9c..HEAD`       | clean                                      |

**Firefox.** The pending-terms test on the signed-in profile page crashes the Playwright Firefox page inside the axe scan ("Page crashed"). The same crash happened in 6C and affects the older `a11y.e2e.ts` lobby and Tavla pages, which this phase did not change. The Firefox scan was not disabled; every public legal page and the registration form pass the same scan on Firefox. The crash is not explained.

**WebKit.** WebKit on macOS leaves links and checkboxes out of the Tab order, so the keyboard tests focus directly there and the skip-link test is skipped on WebKit. The behaviour under Tab on a real Safari with the "all controls" setting was not tested.

**Two earlier Chromium failures, both fixed or explained.** (1) Two full runs failed the İhaleli Batak test (and one also Tavla) because a registration or lobby load received HTTP 429 from the shared 300-per-minute address budget; the failing screenshot shows "Çok hızlı işlem yapıyorsunuz". The new per-page legal status request pushed the suite over the budget. `GLOBAL_RATE_LIMIT_MAX` (default 300, production cannot raise it, e2e stack uses 3000) fixed it; the final run is clean. (2) The earlier unexplained Pişti 390×520 timeout from 6C did not recur.

Tests added: registry and operator-schema rules, production launch gate (ready and blocked cases), registration declarations (missing, wrong, stale, unknown versions), terms transition (informational versus renewed acceptance, running games, privacy controls without acceptance, no fabricated acceptance, no adult flag for existing users), operator endpoint, account-wide reauth ceiling (cross-session bypass, recovery, expiry, other accounts, no password in keys), web content/registry consistency (hash of approved text, no review notes in approved text, forbidden claims, paths), and the legal e2e suite (public TR/EN pages, axe, mobile no-overflow, keyboard, unticked separate declarations, storage audit, pending-terms banner).

## Schema change

One additive migration `20261209120000_legal_acceptance`: table `legal_acceptance`. See `SCHEMA-CHANGES.md`.

## Independent review (Codex High, read only, static, narrow)

Covered the three previously unreviewed session-handling fixes (`5020d25`) and the account-wide reauthentication limit. No broad second round.

| Finding                                                                                                                                                | Severity | Disposition                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in limiter is keyed by username only: anyone can keep an account's sign-in budget exhausted, so the owner cannot sign in to clear counters        | Medium   | Pre-existing (not introduced here); not changed. Needs an owner decision (key by name and address, or an unlock path); noted for 6E   |
| One stolen cookie can use up the account-wide budget over ~45 minutes, blocking reauthentication elsewhere until the window ends or a password sign-in | Low      | Accepted by design: bounded to one hour, no lockout of sign-in, no data exposure                                                      |
| An in-flight export can recreate the opaque account counter after deletion (lives up to one hour)                                                      | Low      | Not changed; key holds only an opaque id. The deletion test is weaker than it looks (a successful password check also clears the key) |
| Web socket retry after a password change can race the auth gate and effect cleanup                                                                     | Low      | Not changed; edge timing in the UI, worst case a reconnect that cleanup closes                                                        |
| Sliding-refresh can read a session just before natural expiry and write after revocation                                                               | Low      | Not changed; needs a revocation inside the expiry instant                                                                             |

Confirmed absent: a multi-session bypass of the account ceiling, a reserve-before-check race, a path from password material to logs or Redis keys, and cross-account enumeration or timing differences from the new limiter.

## Security notes

- Operator file is validated strictly; errors name field paths only, never values; `counselReview` is never served.
- Acceptance is written only by the server after validation; stale or invented versions are rejected; an account created but not recorded is removed.
- Legal pages are static React text nodes: no raw HTML, CSP unchanged, no new dependency.
- `GET /api/legal/operator` is public by design; it exposes only what the pages show.

## Known limitations and remaining launch blockers

- All six documents are drafts with review notes; none can open registration. The owner and counsel must settle `LEGAL-REVIEW-PACK.md` §10 (controller identity and address, joint-controller arrangement, transfer safeguards, VERBIS, representatives, backups, Cloudflare cookies, which language prevails, effective dates) and approve each version (`POLICY-VERSIONING.md`).
- Deployment must supply `LEGAL_CONFIG_FILE` (`LEGAL-CONFIGURATION.md`) and `DELETION_LEDGER_KEY`; the owner must verify closed registration on production and set `COMPLIANCE_LAUNCH_APPROVED` only when ready; mail delivery for `privacy@magdurlar.dev` is still unverified.
- Age: a self-declaration is not proof of age; sufficiency is a counsel question.
- Moderation: the product has no reporting or moderation tools; the texts say so.
- The application outside the legal pages stays Turkish (6E).
- The English document title for the data-requests page is "Personal data requests"; its Turkish address is unchanged (`/veri-talepleri`).
