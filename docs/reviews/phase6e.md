# Phase 6E review: internationalisation and global player experience

Branch `feat/phase6-privacy-compliance`, starting at `562b08a`; production base `dd47a9c`. Nothing was pushed, merged or deployed; registration is still closed by default; no legal text was approved or changed; no production system was touched. This is an engineering checkpoint, not a legal compliance certification.

## Scope

Typed Turkish and English dictionaries, language selection and persistence, translation of the whole interface and all eight games, error-code mapping, bilingual How to Play, legal-page language integration, tests and documentation. Design and wording rules: `docs/phase6/I18N.md`, `TRANSLATION-GLOSSARY.md`, `GAME-INSTRUCTIONS.md`.

## Verification

Run on the final code. Integration tests used a throwaway PostgreSQL and Redis created for this run (the existing `mg-int-*` containers and the repository `.env` were not used).

| Check                                                   | Result                                                                              |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Unit                                                    | 657 passed, 0 failed                                                                |
| Integration                                             | 261 passed, 0 failed                                                                |
| Typecheck (all packages and `e2e`), lint incl. Markdown | passed                                                                              |
| Production build and engine-leak check                  | passed (38 files scanned)                                                           |
| Chromium end-to-end, retries disabled                   | 97 passed, 2 skipped (the screenshot spec, which runs only with `I18N_SCREENSHOTS`) |
| New i18n spec on Chromium and WebKit                    | 30 passed (15 tests × 2)                                                            |
| Firefox: i18n and legal specs                           | all passed except one test that crashes the page inside axe (see below)             |
| WebKit: i18n and legal specs                            | passed                                                                              |
| Docker smoke                                            | passed                                                                              |
| `git diff --check`                                      | clean                                                                               |

**Firefox.** `legal.e2e.ts` "an existing account with pending terms sees a banner, not a gate" crashes the Playwright Firefox page inside the axe scan ("Page crashed"). The same crash was reported in 6C and 6D; it is a harness problem, not a result of 6E.

## Findings fixed during the phase

- A real accessibility bug caught by axe in the first full run: the language buttons showed "tr" but were named "Türkçe diline geç" (label-content-name mismatch). The accessible name is now "TR – Türkçe".
- Contrast failure on the unpressed language button in Firefox and WebKit, caused by a colour transition caught mid-way by the scan; the transition was removed.
- Header overflow at 390 px (public header) and at 844×390 (signed-in header with a long display name) after adding the selector. Spacing and wordmark size were tightened on narrow screens and the display name now appears from `lg`.
- Rules-of-hooks: several board wrappers called `useT()` inside an early-return branch; all hoisted.
- `matchBrowserLanguage` now skips non-string entries instead of throwing.
- The WebKit English-play test slowed down when the same four pages hosted many tables in a row (4 s for the first table, over a minute by the fifth). It does not happen on Chromium or with fresh pages; the test now registers fresh accounts per test. The cause of the WebKit slowdown was not investigated further.

## Not done or limited

- The optional single Codex review was not run.
- URL paths stay Turkish (documented decision E6-28).
- Transient action errors inside the game session hook keep the wording of the language active when they were raised.
- Both languages ship in the main bundle: `index` 572.87 → 660.62 kB (gzip 177.04 → 205.64 kB), the legal chunk is unchanged at 59.4 kB, the how-to page is a 2.4 kB lazy chunk. Splitting the dictionaries per language would recover part of this and is a candidate for a later phase.
- English legal texts are the 6D drafts; their approval status is unchanged.
- Screenshots (both languages): `docs/phase6/screenshots/i18n-{tr,en}-*.png` — landing, lobby, account, legal, How to Play, Chess, Tavla, Okey, İhaleli Batak and Batak on a phone.

## Carried to Phase 6F

Username-only sign-in limiter lockout, account-ceiling denial of service, rate-limit counter recreation after deletion, socket retry race, refresh-versus-revoke race (all from 6D), plus the launch blockers in `docs/phase6/DECISIONS.md` (counsel review, operator identity, approvals, `COMPLIANCE_LAUNCH_APPROVED`).
