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

## Still unresolved (launch blockers)

- Legal identity and responsibilities of each team member, a postal contact, and any joint-controller arrangement. "The team" is not a legally sufficient controller identity.
- A working privacy contact.
- L-6 (KVKK transfer safeguard for Cloudflare), L-8 (Law 5651 logging), L-20 (Law 7578 game-platform duties).

## Engineering decisions (Phase 6B)

| ID   | Decision                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E6-1 | No cascade may reach another person's history: room owner is nullable (`SET NULL`), game→room and membership→user are `RESTRICT`. See SCHEMA-CHANGES.md |
| E6-2 | Deleted participants get a random per-game tombstone, never a shared placeholder account                                                                |
| E6-3 | Retention runs inside the API, guarded by a Postgres advisory lock; dry-run by default; execution needs an explicit policy list                         |
| E6-4 | Production treats `REGISTRATION_MODE=open` as closed unless `COMPLIANCE_LAUNCH_APPROVED=true`                                                           |
| E6-5 | The session cleanup keeps full rows until expiry; IP truncation (O-12) is still open and not implemented                                                |
