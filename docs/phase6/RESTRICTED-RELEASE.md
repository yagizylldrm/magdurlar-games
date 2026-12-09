# Restricted release: what Phase 6 with registration closed can and cannot offer

Scope: the **initial deployment** (`PRODUCTION-DEPLOYMENT.md`): Phase 6 on the production host, registration closed, existing known accounts only, every legal text an unapproved draft. This is an engineering assessment. It is not legal advice, not an approval of any text, and not a claim of GDPR or KVKK compliance. Nothing here sets a launch flag.

## 1. Suitability per user-facing item

"Suitable" means: it can be present in a closed deployment for existing, known users without making a claim the system cannot back. It does not mean legally approved.

| Item                                                             | Restricted release                                                                     | Condition / what is not claimed                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Registration                                                     | **Closed, fail-closed**                                                                | Open only with `REGISTRATION_MODE=open` **and** `COMPLIANCE_LAUNCH_APPROVED=true` **and** a complete operator file **and** approved documents. Production without the approval flag is forced closed. Verified directly in `PRODUCTION-DEPLOYMENT.md` §9.                                        |
| Legal pages (privacy, KVKK, terms, cookies, community, requests) | Suitable **as visibly labelled drafts**                                                | Each shows a draft warning and "not yet in force". They are not an approved notice. Do not link them as approved, and do not email them to users as the controller's notice. Without the operator file the controller block says the identity is "not configured yet" and prints no placeholder. |
| Terms acceptance                                                 | Not required                                                                           | Only an approved version can require acceptance; there is none. No existing user is asked to accept anything.                                                                                                                                                                                    |
| Privacy Center: active sessions and sign-out of all sessions     | Suitable                                                                               | Works for existing accounts; sessions are revocable.                                                                                                                                                                                                                                             |
| Password change                                                  | Suitable                                                                               | Rotates the session and ends the others in one transaction.                                                                                                                                                                                                                                      |
| Data export                                                      | Suitable                                                                               | A convenience copy of structured account data; it does not contain logs, backups, Redis data or other people's data (`DATA-EXPORT.md`). Password re-entry required.                                                                                                                              |
| Account deletion (self-service)                                  | **Blocked by D-1: do not deploy until independent off-host journal durability exists** | The deletion works and is journalled, but "deletion survives the loss of the host" is not guaranteed. The owner decided to wait (D-1).                                                                                                                                                           |
| Data-request contact page and the privacy mailbox                | Suitable                                                                               | The owner verified delivery to and reply from the mailbox (D-2); an owner statement, not checked by the repository.                                                                                                                                                                              |
| Retention                                                        | Dry-run only                                                                           | `RETENTION_MODE=dry-run`, `RETENTION_EXECUTE_POLICIES` empty. No destructive automatic retention. A deployment that executes any policy is a different release and needs its own approval.                                                                                                       |
| Turkish/English interface, How to Play                           | Suitable                                                                               | Translations of the application are not legal text.                                                                                                                                                                                                                                              |
| Sign-in rate limiting, session hardening, redacted logs          | Suitable                                                                               | Technical controls; no compliance claim.                                                                                                                                                                                                                                                         |
| Traffic logs (Law 5651)                                          | Unchanged                                                                              | nginx keeps its access log in Docker's log (redacted URL form); its retention is an open question (L-8). Docker logs are preserved before the deployment (`PRODUCTION-DEPLOYMENT.md` §3).                                                                                                        |
| Off-host copies (Kopia/R2)                                       | **Disabled**                                                                           | Not configured by this release. Stop condition B1 if an existing job already covers the data.                                                                                                                                                                                                    |

## 2. Owner decisions (recorded 2026-12-09; see `DECISIONS.md`, D-6G2)

These are the owner's statements, recorded as given. Engineering did not verify them.

### D-1: wait for independent off-host deletion-journal durability before deployment

**Decision: Phase 6 is not deployed until independent off-host durability and freshness of the deletion journal exists.** This is a **restricted-deployment blocker**, and it is open.

Why it matters: the account-deletion feature writes a signed record to a journal on the host and a ledger row in the database, so that a restore from an older backup removes the person again. If the host or its disk is lost, the journal, the snapshots and the backups are lost together: the 15-minute snapshots are on the same disk and do **not** make the journal durable (`BACKUP-RUNBOOK.md` §5, "The remaining off-host durability gap"). The only other source is the data-subject request register kept by hand. The application has no switch that hides the deletion control, so the choice is between deploying with it and not deploying.

What closing it needs, and this repository does not contain: a second location or processor that receives each deletion record soon after it is made (before the person is told it succeeded), kept fresh and checked for staleness, with a decided legal basis (a recipient of pseudonymous identifiers, a possible transfer; L-22 to L-26). Until then:

- do not start `PRODUCTION-DEPLOYMENT.md` (its stop condition B2);
- do not describe local snapshots as meeting this requirement;
- do not enable any off-host copy of the database without an equally fresh off-host copy of the journal.

### D-2: the privacy mailbox

The owner states that delivery to `privacy@magdurlar.dev` and a reply from it were verified. This replaces the earlier pre-deployment check. It remains an owner statement; whether someone reads and answers the mailbox over time is part of launch readiness.

### D-3: legal documents

All six legal documents remain **unapproved drafts**, visibly labelled. The deployment shows no controller identity until an operator file exists. No approval flag is set.

### D-4: infrastructure-specific details in public documentation

Unnecessary host-specific details were replaced with placeholders or generic wording in 6G.2 (host nickname, Linux distribution, operator account and group names, Docker version). Generic deployment paths, configuration, commands and public service addresses are kept. Git history is not rewritten.

## 3. Remaining blockers

### Restricted-deployment blockers (clear these before §0 of `PRODUCTION-DEPLOYMENT.md`)

1. **Independent off-host deletion-journal durability and freshness (D-1): open; the deployment waits for it.**
2. B1: no existing off-host copy covers this application's data (an off-host copy of the database without a fresh off-host journal is the gap itself).
3. The unit sandbox with real Docker on the production host (`PRODUCTION-DEPLOYMENT.md` §10) passes **before** any timer is enabled. Until then no automatic backup exists.
4. Offline copy of the `DELETION_LEDGER_KEY` made (`PRODUCTION-DEPLOYMENT.md` §6.1).

### Global-launch blockers (carried forward; none is resolved by this release)

- Independent **off-host deletion-journal durability and freshness**.
- Legal-hold **case register operations** (who keeps the register, how often, how it is checked against the application).
- Operator legal identities and postal contact.
- Joint-controller arrangements.
- Privacy mailbox as an operated, monitored channel (delivery was verified by the owner, D-2).
- Approval of the legal policies (all six texts are drafts).
- Cloudflare and R2 transfer assessments.
- Applicable Turkish and international legal obligations (Law 5651 / 7578, KVKK, VERBIS, DSA, UK OSA, minors, L-1 to L-26).
- Backup retention approval.
- Actual systemd verification on the production host (the permission model is rehearsed on Debian only).

Launch approval flags are not set by this release and are not set by anyone but the owner.
