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

| ID    | Statement or decision                                                                                                | Verification state                                     |
| ----- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| P6-11 | `privacy@magdurlar.dev` was created by the operator                                                                  | End-to-end mail delivery not yet verified              |
| P6-12 | Registration on production was set to closed by the operator                                                         | Runtime config and direct rejection not verified by us |
| P6-13 | 1 h expired-session cleanup, 24 h closed-room and 7 day raw-event retention are accepted as product-policy proposals | Legal review open                                      |
| P6-14 | 12 month history and 24 month inactive-account retention remain accepted                                             | Legal review open                                      |
| P6-15 | Destructive automatic retention stays disabled pending legal and operational approval                                | —                                                      |
| P6-16 | Legal-hold scope is unresolved                                                                                       | —                                                      |
| P6-17 | Account deletion uses the existing leave and game-termination rules                                                  | Implemented in 6C                                      |
| P6-18 | No identity documents, mandatory email, analytics, advertising or tracking                                           | —                                                      |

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
