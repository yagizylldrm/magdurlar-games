# Restricted release: what Phase 6 with registration closed can and cannot offer

Scope: the **initial deployment** (`NITRO-DEPLOYMENT.md`): Phase 6 on Nitro, registration closed, existing known accounts only, every legal text an unapproved draft. This is an engineering assessment. It is not legal advice, not an approval of any text, and not a claim of GDPR or KVKK compliance. Nothing here sets a launch flag.

## 1. Suitability per user-facing item

"Suitable" means: it can be present in a closed deployment for existing, known users without making a claim the system cannot back. It does not mean legally approved.

| Item                                                             | Restricted release                                | Condition / what is not claimed                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Registration                                                     | **Closed, fail-closed**                           | Open only with `REGISTRATION_MODE=open` **and** `COMPLIANCE_LAUNCH_APPROVED=true` **and** a complete operator file **and** approved documents. Production without the approval flag is forced closed. Verified directly in `NITRO-DEPLOYMENT.md` §9.                                             |
| Legal pages (privacy, KVKK, terms, cookies, community, requests) | Suitable **as visibly labelled drafts**           | Each shows a draft warning and "not yet in force". They are not an approved notice. Do not link them as approved, and do not email them to users as the controller's notice. Without the operator file the controller block says the identity is "not configured yet" and prints no placeholder. |
| Terms acceptance                                                 | Not required                                      | Only an approved version can require acceptance; there is none. No existing user is asked to accept anything.                                                                                                                                                                                    |
| Privacy Center: active sessions and sign-out of all sessions     | Suitable                                          | Works for existing accounts; sessions are revocable.                                                                                                                                                                                                                                             |
| Password change                                                  | Suitable                                          | Rotates the session and ends the others in one transaction.                                                                                                                                                                                                                                      |
| Data export                                                      | Suitable                                          | A convenience copy of structured account data; it does not contain logs, backups, Redis data or other people's data (`DATA-EXPORT.md`). Password re-entry required.                                                                                                                              |
| Account deletion (self-service)                                  | **Owner decision D-1 required before deployment** | See §2. The deletion itself works and is journalled; what is **not** guaranteed is that it survives the loss of the host.                                                                                                                                                                        |
| Data-request contact page and the privacy mailbox                | **Owner decision D-2 required before deployment** | The mailbox `privacy@magdurlar.dev` is stated to exist; delivery to and from it has not been verified. A page that invites requests to an unverified mailbox can lose requests.                                                                                                                  |
| Retention                                                        | Dry-run only                                      | `RETENTION_MODE=dry-run`, `RETENTION_EXECUTE_POLICIES` empty. No destructive automatic retention. A deployment that executes any policy is a different release and needs its own approval.                                                                                                       |
| Turkish/English interface, How to Play                           | Suitable                                          | Translations of the application are not legal text.                                                                                                                                                                                                                                              |
| Sign-in rate limiting, session hardening, redacted logs          | Suitable                                          | Technical controls; no compliance claim.                                                                                                                                                                                                                                                         |
| Traffic logs (Law 5651)                                          | Unchanged                                         | nginx keeps its access log in Docker's log (redacted URL form); its retention is an open question (L-8). Docker logs are preserved before the deployment (`NITRO-DEPLOYMENT.md` §3).                                                                                                             |
| Off-host copies (Kopia/R2)                                       | **Disabled**                                      | Not configured by this release. Stop condition B1 if an existing job already covers the data.                                                                                                                                                                                                    |

## 2. Decisions the owner must record before the deployment (deployment blockers)

These are not accepted silently. The deployment procedure's stop condition B2 refers to D-1. Record each decision in your own notes (not in the repository, if it contains operator identities).

### D-1: self-service account deletion without independent journal durability

The account-deletion feature writes a signed record to a journal on the host and a ledger row in the database, so that a restore from an older backup removes the person again. If the host or its disk is lost, both records are lost together with the backups: the 15-minute snapshots are on the same disk and do **not** make the journal durable (`BACKUP-RUNBOOK.md` §5, "The remaining off-host durability gap"). The only other source is the data-subject request register you keep by hand.

Engineering view for a restricted deployment of known users, **provided no off-host copy of the data exists (B1 is clear)**: after a loss of the host there is nothing to restore from at all, so a resurrection of a deleted person is not possible through this system. That changes the moment any off-host copy of the database exists without an equally fresh off-host copy of the journal. Then the gap becomes a **blocker for that copy**, not a footnote.

Choose one and record it:

1. **Offer deletion** for the restricted period, accepting that "deletion survives loss of the host" is not guaranteed, keeping the request register as the second source (every deletion: who, when), keeping off-host copies off (B1), and promising users nothing beyond what the draft text says (backups are not rewritten; a restore brings the account back until the ledger is replayed).
2. **Do not offer deletion** until independent off-host journal durability exists. The application has no switch to hide the control; this means not deploying, or deploying a build that removes it, which is a new change and a new review.

If neither is recorded, the deployment does not start.

### D-2: the privacy mailbox

Before the deployment, send a test message **to** `privacy@magdurlar.dev` from an outside address and a reply **from** it, and note that both arrived. If you cannot, treat the contact page as a blocker for a public-facing page and do not rely on it for requests; handle requests from known users by another channel you control and say so to them.

### D-3: operator identity on the pages

Without `LEGAL_CONFIG_FILE` (and the legal identity that goes in it) the pages show no controller identity or postal contact. For a closed deployment of known users the engineering view is that this is tolerable as drafts; it is not acceptable for anything public. It remains a launch blocker (§3).

## 3. Remaining blockers

### Restricted-deployment blockers (clear these, or consciously record them, before §0 of `NITRO-DEPLOYMENT.md`)

1. B1: no existing off-host copy covers this application's data.
2. D-1: account-deletion decision recorded.
3. D-2: privacy mailbox delivery checked, or the contact page not relied on.
4. The Nitro unit sandbox with real Docker (`NITRO-DEPLOYMENT.md` §10) passes **before** any timer is enabled. Until then no automatic backup exists.
5. Offline copy of the `DELETION_LEDGER_KEY` made (`NITRO-DEPLOYMENT.md` §6.1).

### Global-launch blockers (carried forward; none is resolved by this release)

- Independent **off-host deletion-journal durability and freshness**.
- Legal-hold **case register operations** (who keeps the register, how often, how it is checked against the application).
- Operator legal identities and postal contact.
- Joint-controller arrangements.
- Privacy mailbox verification (D-2) as an operated channel.
- Approval of the legal policies (all six texts are drafts).
- Cloudflare and R2 transfer assessments.
- Applicable Turkish and international legal obligations (Law 5651 / 7578, KVKK, VERBIS, DSA, UK OSA, minors, L-1 to L-26).
- Backup retention approval.
- Actual Nitro systemd verification (the permission model is rehearsed on Debian only).

Launch approval flags are not set by this release and are not set by anyone but the owner.
