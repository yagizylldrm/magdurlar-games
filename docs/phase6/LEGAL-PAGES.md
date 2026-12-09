# Legal pages (Phase 6D)

Status: **engineering checkpoint. Every text is an unapproved draft.** Nothing here is legal advice, an approved notice or a compliance claim. Registration stays closed until the owner approves a compliance launch.

## Documents

Six documents, each in Turkish and English, one draft version `2026-12-09`:

| Id          | Turkish page                 | English page          | Kind                                     |
| ----------- | ---------------------------- | --------------------- | ---------------------------------------- |
| `privacy`   | `/yasal/gizlilik`            | `/en/legal/privacy`   | Notice (no acceptance)                   |
| `kvkk`      | `/yasal/kvkk`                | `/en/legal/kvkk`      | Notice (no acceptance)                   |
| `terms`     | `/yasal/kosullar`            | `/en/legal/terms`     | Contract: separate acceptance at sign-up |
| `cookies`   | `/yasal/cerezler`            | `/en/legal/cookies`   | Notice                                   |
| `community` | `/yasal/topluluk`            | `/en/legal/community` | Part of the Terms                        |
| `requests`  | `/veri-talepleri` (existing) | `/en/legal/requests`  | Procedure; extends the 6C contact page   |

Index pages: `/yasal` and `/en/legal`. A permanent address per version: append `/<version>` (for example `/en/legal/terms/2026-12-09`). `/yasal/basvuru` redirects to `/veri-talepleri`. The footer of public pages, the login page and the profile page (section "Yasal") link to them. All pages are public: no account is needed and they do not depend on the registration mode.

The existing data-request page was **extended, not duplicated**: `/veri-talepleri` now renders the `requests` document, and its original contact block (`ContactDetails`) is the shared `contact` block that the other documents embed too.

## How content is built

- Structured typed data, rendered as React text nodes: `apps/web/src/legal/types.ts` (`Block`: paragraph, bullet and numbered lists, table, review note, operator block, contact block), `dsl.ts` (helpers), `documents/<doc>.ts` (one file per document with both languages), `documents/index.ts` (map by document and version), `render.tsx`, `pages/legal.tsx`.
- No markdown renderer, no `dangerouslySetInnerHTML`, no new dependency, CSP unchanged.
- Wording around the documents (navigation, draft notice, labels) lives in `legal/chrome.ts` per language. Only the legal pages are bilingual: the rest of the application stays Turkish (full localisation is Phase 6E).
- Each page sets `lang` on its `article`; the language switch keeps the same document and version.

## What a page shows

1. Title, lead, version, status (Draft/Approved), effective date or "not yet in force", published date.
2. For a draft: a visible warning that the text is not legally approved. Review notes (`review` blocks) mark every point that waits for the owner or counsel, with the question id from `LEGAL-REVIEW-QUESTIONS.md`. They are rendered **only for drafts**: a test fails if an approved version still contains one.
3. A newer version, when one exists, is linked from older ones.
4. Table of contents, the sections, and the version history with a summary line per version.
5. The controller block (`operator`) comes from runtime configuration (`GET /api/legal/operator`, see `LEGAL-CONFIGURATION.md`). Without it the page says the controller's identity and address are not configured yet; it never prints a placeholder as if it were real.

## Accuracy rules applied to the drafts

The texts are written from the repository's data inventory and flows (`DATA-INVENTORY.md`, `DATA-FLOWS.md`, `LOGGING-AND-BACKUPS.md`, `RETENTION-IMPLEMENTATION.md`) and were checked against these rules, partly by `apps/web/test/legal.test.ts`:

- Data categories, purposes, recipients, retention, deletion limits and rights are listed from the inventory; unverified facts are marked unverified (host in Türkiye, backups, Cloudflare cookies).
- The texts do not claim that all data stays in Türkiye, that retained game history is anonymous, that deletion removes every backup or log at once, that retention jobs are active (they run in counting mode), or any certification or compliance.
- Legal bases and transfer mechanisms are shown as **proposals** with a review note; none is stated as a conclusion.
- The Terms contain no limitation of liability, arbitration, governing law or venue clause: those are review notes (L-16). They do not limit statutory rights.
- The Community Guidelines and Terms say plainly that the product has no in-app reporting, automated moderation or moderator tool, so they do not imply one.
- The Cookie Policy lists only what the application stores (below) and states that there is no optional storage and therefore no banner.

## Browser storage audit (after 6C and 6D)

| Item                                                    | Purpose              | Lifetime                             | Type                           |
| ------------------------------------------------------- | -------------------- | ------------------------------------ | ------------------------------ |
| `magdurlar.session_token` (`__Secure-` prefix on HTTPS) | Sign-in session      | 30 days sliding; cleared on sign-out | Cookie, first party, essential |
| `mg.prefs.v1`                                           | Gameplay preferences | Until deleted                        | `localStorage`, first party    |

No `sessionStorage`, IndexedDB, Cache API or service worker; no analytics, advertising or third-party scripts, fonts or frames (CSP allows `'self'` only). `e2e/legal.e2e.ts` ("the browser stores only the session cookie and the local preferences") fails if anything else appears, and checks that the Cookie Policy names both items. Cloudflare may set `__cf_bm` or `cf_clearance` depending on zone settings; that is **not verified** and is a review item (L-5, O-6).

Because nothing optional is stored, there is **no consent banner**. If optional storage is ever proposed, the policy already states the requirement: a new review first, nothing starts before agreement, refusal as easy as acceptance, consent separate from the notices, withdrawable. No such mechanism is built.

## Registration and existing accounts

See `POLICY-VERSIONING.md` (acceptance model) and `REGISTRATION-FREEZE.md` (the freeze is unchanged).

- The registration form has two **separate, unticked** controls: acceptance of the Terms (a link opens the Terms) and "I declare that I am at least 18" (help text: it is a declaration, not verified). Links to the Privacy Policy and the KVKK Information Notice sit above them, with the sentence that they are information texts and no consent is asked. There is no bundled checkbox and no consent to the notices.
- The browser sends the versions it showed (taken from `GET /api/config`). The server rejects missing declarations (`TERMS_NOT_ACCEPTED`, `ADULT_DECLARATION_REQUIRED`) and stale or unknown versions (`POLICY_VERSION_MISMATCH`, after which the form reloads the versions and clears the Terms tick).
- Stored per account: user id, Terms version, server timestamp, the adult self-declaration, the notice versions shown, language, context (`registration` or `later`). No date of birth, identity document or extra IP address is collected for this.
- **An 18+ self-declaration is not proof of age.** The service cannot tell whether the person is an adult and does not try to. Its value is an evidence record that the person was told the rule and said they meet it. Whether this is sufficient, and what a minor's account means legally, are counsel questions (L-10, L-11, L-20).
- Existing accounts: see below.

### Existing-user transition

- Nothing is requested while no **approved, in-force** Terms version exists (today: always). The banner, the acceptance panel and the lobby gate are all driven by `requiredTermsVersion`, which is null in that case.
- Once an approved, effective version requiring reacceptance exists, a non-blocking banner appears in the app ("Kullanım Koşulları güncellendi"), linking to the Profile "Yasal metinler" panel, which has the same two separate controls. Until accepted, creating or joining a table is refused with `TERMS_REQUIRED` (a clear message); **a running game is never interrupted**, and already seated players can finish.
- Sign-out, data export, deletion, session control and all privacy controls never depend on acceptance. The banner is not shown inside a game.
- Informational versions (notices, typo-level Terms changes) trigger no acceptance: they are published and linked, and nothing is asked.
- **No historical acceptance is created.** Existing accounts have no `legal_acceptance` row until they accept, and are never marked adult-declared. Tests assert both.
