# Phase 6 — Decisions

Product decisions approved by the owner on 2026-12-08. They are product policy **subject to legal review**, not statutory requirements. This file does not certify KVKK or GDPR compliance.

| ID    | Decision                                                                                             | Resolves     |
| ----- | ---------------------------------------------------------------------------------------------------- | ------------ |
| P6-1  | The Mağdurlar team jointly operates the platform                                                     | O-1 (partly) |
| P6-2  | Minimum age 18                                                                                       | O-3          |
| P6-3  | Proposed privacy contact `privacy@magdurlar.dev` (proposed, not verified as operational)             | O-2 (partly) |
| P6-4  | Inactive accounts: 24 months                                                                         | O-11         |
| P6-5  | Finished game history: 12 months                                                                     | O-13         |
| P6-6  | Deleting an account during a game follows the existing leave and game-termination rules              | O-18         |
| P6-7  | New registration stays closed until the compliance release is approved                               | —            |
| P6-8  | International audience; Turkish and English                                                          | O-4          |
| P6-9  | Free to play; no real-money wagering; no advertising, analytics or tracking                          | O-9          |
| P6-10 | No mandatory email or real name; no identity-document collection; no chat or public profiles for now | —            |

## Owner decisions and statements, 2026-12-08 (before Phase 6C)

Recorded as given; not legal certification.

| ID    | Statement or decision                                                                                                | Verification state                                       |
| ----- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| P6-11 | `privacy@magdurlar.dev` was created by the operator                                                                  | Verified by the owner (D-2, 2026-12-09); owner statement |
| P6-12 | Registration on production was set to closed by the operator                                                         | Runtime config and direct rejection not verified by us   |
| P6-13 | 1 h expired-session cleanup, 24 h closed-room and 7 day raw-event retention are accepted as product-policy proposals | Legal review open                                        |
| P6-14 | 12 month history and 24 month inactive-account retention remain accepted                                             | Legal review open                                        |
| P6-15 | Destructive automatic retention stays disabled pending legal and operational approval                                | —                                                        |
| P6-16 | Legal-hold scope is unresolved                                                                                       | —                                                        |
| P6-17 | Account deletion uses the existing leave and game-termination rules                                                  | Implemented in 6C                                        |
| P6-18 | No identity documents, mandatory email, analytics, advertising or tracking                                           | —                                                        |

## Still unresolved (launch blockers)

- Legal identity and responsibilities of each team member, a postal contact, and any joint-controller arrangement. "The team" is not a legally sufficient controller identity.
- A working privacy contact.
- L-6 (KVKK transfer safeguard for Cloudflare), L-8 (Law 5651 logging), L-20 (Law 7578 game-platform duties).

## Engineering decisions (Phase 6B)

| ID   | Decision                                                                                                                                                        |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E6-1 | No cascade may reach another person's history: room owner is nullable (`SET NULL`), game→room and membership→user are `RESTRICT`. See SCHEMA-CHANGES.md         |
| E6-2 | Deleted participants get a random per-game tombstone, never a shared placeholder account                                                                        |
| E6-3 | Retention runs inside the API, guarded by a Postgres advisory lock; dry-run by default; execution needs an explicit policy list                                 |
| E6-4 | Production treats `REGISTRATION_MODE=open` as closed unless `COMPLIANCE_LAUNCH_APPROVED=true`                                                                   |
| E6-5 | The session cleanup keeps full rows until expiry; IP truncation (O-12) is still open and not implemented                                                        |
| E6-6 | A legal hold protects the whole record, including other people named in it; erasure is refused when anything it would change is held (needs legal confirmation) |
| E6-7 | The deletion ledger is bound to one `DELETION_LEDGER_KEY`; it has no expiry until backup retention is decided                                                   |

## Engineering decisions (Phase 6C)

| ID    | Decision                                                                                                                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------- |
| E6-8  | Reauthentication is the password inside each sensitive request; no stored "fresh session" state                            |
| E6-9  | Revoking sessions needs no password                                                                                        |
| E6-10 | Username change is self-service; the old name is released at once (O-16 still open)                                        |
| E6-11 | The export carries no individual moves: they are stored with data that can reveal hidden information                       |
| E6-12 | Legal-hold rule unchanged (E6-6); the open cases are listed in ACCOUNT-DELETION.md                                         |
| E6-13 | Tables showing a rewritten game get their normal view again; a surviving table owned by the deleted user is renamed "Masa" |

## Phase 6D prerequisites

- Owner: controller identity and postal contact; verify mail delivery to and from `privacy@magdurlar.dev`; approve periods; verify closed registration on production (runtime config and a direct `POST /api/register` rejection).
- Counsel: L-6, L-8, L-18, L-20; the hold questions in ACCOUNT-DELETION.md; whether own moves belong in an access answer; response deadlines.
- Deployment: set `DELETION_LEDGER_KEY` and export the ledger with each backup.
- Engineering: legal pages and acceptance records (6D); English strings and localised API errors (6E).

## Engineering decisions (Phase 6D)

All of these are engineering choices inside the owner's decisions; none approves a legal text.

| ID    | Decision                                                                                                                                                                                                                                                                                                        |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E6-14 | Legal documents are structured typed data with one draft version each (`2026-12-09`); the registry in `packages/shared/src/legal.ts` is the single source for pages, acceptance and the launch gate                                                                                                             |
| E6-15 | Approved versions are immutable and carry a SHA-256 of their content; a test fails if approved text changes. Review notes show on drafts only and may not remain in approved text                                                                                                                               |
| E6-16 | Only Terms can require renewed acceptance (`reacceptance`); notices are information and never ask for consent or acknowledgement                                                                                                                                                                                |
| E6-17 | Operator identity comes from a validated runtime file (`LEGAL_CONFIG_FILE`), never the repository; missing, invalid, placeholder or informal details keep production registration closed                                                                                                                        |
| E6-18 | Registration needs two separate unticked declarations (Terms, 18+) and the notice versions shown; the server validates them and rejects stale versions                                                                                                                                                          |
| E6-19 | Acceptance evidence is a `legal_acceptance` row (user, version, server time, adult declaration, notice versions, language, context); no date of birth, ID or extra IP                                                                                                                                           |
| E6-20 | Existing accounts get no fabricated acceptance and are never marked adult-declared. A banner (not a gate) appears only for an approved, in-force version that needs renewed acceptance; table creation and joining wait for it, running games never do; export, deletion, sign-out and session control never do |
| E6-21 | The Privacy Policy and KVKK notice are information, not consent: no checkbox for them anywhere                                                                                                                                                                                                                  |
| E6-22 | No cookie banner: the only storage is an essential cookie and a user-chosen local preference. If optional storage is ever added it needs a new review and a separate, withdrawable consent                                                                                                                      |
| E6-23 | Password reauthentication has an account-wide ceiling (20 per hour per account, Redis `rl:reauth-acct:`) on top of the per-session limit (5 per 15 minutes); a password sign-in clears both; keys hold only opaque ids                                                                                          |
| E6-24 | Localisation is in-house and typed: `define({tr, en})` checked at compile time against Turkish; no library, no runtime request, no HTML interpolation                                                                                                                                                           | One small module; a missing key or parameter is a build error                          |
| E6-25 | The language lives in the existing `mg.prefs.v1` record; first visit follows the browser (English if unsupported); an older record without `language` stays Turkish; the first write pins the detected language                                                                                                 | No extra data, no cookie; existing users see no change                                 |
| E6-26 | The browser shows text chosen from the stable error code, never a server `message`; unknown codes show a generic message; rate-limit errors carry `details.limit`                                                                                                                                               | Protocol unchanged apart from one additive field; no behaviour depends on Turkish text |
| E6-27 | Legal routes stay language-matched (`/yasal`, `/en/legal`); opening one adopts that language once; acceptance records the interface language                                                                                                                                                                    | Counsel texts, ids, versions, hashes and the launch gate untouched                     |
| E6-28 | URLs stay Turkish; traditional game names are kept with an English gloss in the catalogue                                                                                                                                                                                                                       | Stable addresses; names players know                                                   |
| E6-29 | How to Play is public (`/nasil-oynanir`) and written from the implemented rules                                                                                                                                                                                                                                 | Players can read the rules before joining; no account needed                           |

## Phase 6D prerequisites for launch (not part of this phase)

- Owner and counsel: every item in `LEGAL-REVIEW-PACK.md` §10, resolved; approve each document; set registry status, dates, hashes; fill the operator file; confirm Cloudflare cookies and transfers.
- Deployment: `LEGAL_CONFIG_FILE` (and `compose.legal.yaml`), `DELETION_LEDGER_KEY`, verify closed registration on production, explicit `COMPLIANCE_LAUNCH_APPROVED=true` only on the owner's decision.
- Engineering: English application strings and error messages — done in 6E (`I18N.md`).

Operational note (6D): `GLOBAL_RATE_LIMIT_MAX` (default 300 requests per minute per address) can be raised only outside production; the throwaway e2e stack uses 3000 because every browser shares one gateway address.

## D-6F1 — Deletion journal outside the database, restore gate, layered sign-in limits (2026-12-09)

1. Deletions are written to an HMAC-authenticated, hash-chained journal on its own volume, so a restored old database cannot bring deleted accounts back unnoticed. A restore is **not public** until reconciled: the API answers 503 (health excepted) and refuses sockets while a `RESTORE_PENDING` marker exists, while the database holds an account the journal lists (unless held), or while the journal does not verify.
2. Ledger files are signed (v3) and carry an export time; a restore refuses sources that are stale, unsigned, foreign-key or tampered. Legal holds from every source are restored before any deletion runs.
3. Backups are never pruned by the scripts and are not described as erased on deletion. Redis is not backed up.
4. Sign-in limits are layered (source, address+name, account with a known-address exception); only attempts that pass the address limits count against the account.
5. nginx's rotation is **not** enabled by default (Law 5651, L-8); the nginx access log is redacted and its error log is `crit` only.
6. Production without `DELETION_LEDGER_KEY` forces registration closed.
   Alternatives rejected: hold-only journal (loses deletions), backing up Redis (nothing to keep), shortening nginx logs (unknown legal duty).

## D-6F2 — Root-owned operational installation for a root-only Docker host (2026-12-09)

**Decision (engineering, repository only):** on the production host, where only root may use Docker, the backup/ledger/status units run as root from a root-owned, versioned, hash-verified release under `/opt/magdurlar-ops`, with root-owned environment files and a root-owned, group-readable (`2750`) backup directory. No `docker` group membership, no service account, no passwordless sudo, no execution from the operator-writable checkout. Legal holds from the operator's own register are applied before any erasure in a restore (`restore.sh` requires `--holds-register` or an explicit `--no-holds-register`).
**Not decided:** Kopia/R2 upload (stays disabled, L-22 to L-26); closing the off-host journal durability gap (needs a mechanism and a legal decision).
**Why:** Docker access is root-equivalent, so root must not run anything unprivileged users can change. See `PRODUCTION-INSTALL.md`.

## D-6G2: Owner decisions before deployment (2026-12-09, recorded in 6G.2)

Recorded from the owner's statement; not independently verified by engineering.

| Id  | Decision                                                                                                                                                  | Effect                                                                                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1 | **Wait for independent off-host deletion-journal durability before deployment.** Self-service account deletion is not offered on a deployment without it. | Independent journal durability is a **restricted-deployment blocker**: Phase 6 is not deployed until a mechanism exists and its legal basis is decided. Nothing in the repository provides it; periodic local snapshots do not (BACKUP-RUNBOOK).                                            |
| D-2 | The owner verified delivery to and reply from the privacy mailbox.                                                                                        | Owner statement only; the repository cannot check it. Mailbox verification is no longer a pre-deployment step, but it stays a launch item as an operated, monitored channel.                                                                                                                |
| D-3 | The legal documents remain **unapproved drafts**.                                                                                                         | No approval flag or text change. Registration stays closed.                                                                                                                                                                                                                                 |
| D-4 | Remove unnecessary infrastructure-specific information from the public documentation.                                                                     | Done in 6G.2: host nickname, distribution, operator account and group names, Docker version replaced by placeholders or generic wording. Generic paths, configuration and commands are kept. Git history is not rewritten; earlier published commits may still contain the removed details. |
