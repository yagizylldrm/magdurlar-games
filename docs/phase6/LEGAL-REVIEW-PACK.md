# Consolidated counsel-review package (Phase 6D)

For the owner to hand to legal counsel. **Nothing in this package is legal advice, an approved text or a compliance statement.** Every text is a draft written from what the code does; counsel decides what is lawful and what must change.

## 1. What to review

| Document                          | Turkish source                            | English source   | Page                                     |
| --------------------------------- | ----------------------------------------- | ---------------- | ---------------------------------------- |
| Privacy Policy                    | `apps/web/src/legal/documents/privacy.ts` | same file (`en`) | `/yasal/gizlilik`, `/en/legal/privacy`   |
| KVKK Information Notice           | `…/kvkk.ts`                               | same             | `/yasal/kvkk`, `/en/legal/kvkk`          |
| Terms of Service                  | `…/terms.ts`                              | same             | `/yasal/kosullar`, `/en/legal/terms`     |
| Cookie and Browser Storage Policy | `…/cookies.ts`                            | same             | `/yasal/cerezler`, `/en/legal/cookies`   |
| Community Guidelines              | `…/community.ts`                          | same             | `/yasal/topluluk`, `/en/legal/community` |
| Data subject requests             | `…/requests.ts`                           | same             | `/veri-talepleri`, `/en/legal/requests`  |

Each draft page prints its own open points as "İnceleme gerekli / Review required" notes with question ids. Supporting facts: `DATA-INVENTORY.md`, `DATA-FLOWS.md`, `LOGGING-AND-BACKUPS.md`, `RETENTION-PROPOSAL.md`, `RETENTION-IMPLEMENTATION.md`, `COMPLIANCE-MATRIX.md`, `ACCOUNT-DELETION.md`, `DATA-EXPORT.md`, `DATA-SUBJECT-REQUESTS.md`. Full ids: `LEGAL-REVIEW-QUESTIONS.md`.

## 2. Owner decisions the texts rely on (product decisions, not confirmed legal requirements)

Operated jointly by the Mağdurlar team; adult-only (18+); privacy contact `privacy@magdurlar.dev`; free to play, no real-money wagering, no advertising, analytics or tracking; no mandatory email, real name or identity document; Turkish and English; proposed retention: inactive accounts 24 months, finished game history 12 months, expired sessions one hour after expiry, closed rooms 24 hours, raw game events seven days. Destructive automatic retention exists but is **disabled** (counting mode). Registration is closed until an explicit launch approval.

## 3. Proposed legal bases (for confirmation, L-3, L-4)

| Purpose                                                  | Proposal                                                 |
| -------------------------------------------------------- | -------------------------------------------------------- |
| Account, authentication, sessions                        | Contract (KVKK 5/2-c; GDPR 6(1)(b))                      |
| Tables, games, multiplayer                               | Contract                                                 |
| Security, abuse prevention, rate limits, troubleshooting | Legitimate interests (KVKK 5/2-f; GDPR 6(1)(f))          |
| Evidence of Terms acceptance and the 18+ declaration     | Legitimate interests / establishing a claim (KVKK 5/2-e) |
| Answering requests, deletion record                      | Legal obligation and legitimate interests                |
| Legally required records                                 | Legal obligation                                         |

No processing relies on consent. Questions: are legitimate-interest assessments needed; is one bilingual Privacy Policy plus a separate KVKK notice right; must anyone confirm having read the notice (L-4)?

## 4. International transfers (L-6, L-7, L-2)

Cloudflare, Inc. (US) proxies and terminates TLS for all traffic, including passwords and WebSocket messages in transit. Origin host reportedly a private server in Türkiye (owner statement, unverified). Possible further transfers: backup target (unverified), administrators connecting from abroad. Needed: KVKK Art. 9 safeguard (standard contract and notification), GDPR Chapter V route, whether an EU/UK representative is required, what the controller block must state. The drafts say that not all data stays in Türkiye.

## 5. Retention and legal holds (L-8, L-14)

Periods in §2. Open: traffic-data retention duty under Law 5651; periods for logs and backups (not set); how long acceptance records and request records are kept; the deletion ledger (keyed hashes, no expiry until backup retention is set). Legal holds protect whole records, including other people named in them, and block erasure (E6-6, ACCOUNT-DELETION.md lists the open cases). Account deletion: not anonymisation; per-game random stand-in; backups and logs not erased at once.

## 6. Children and age (L-10, L-11, L-20)

Adult-only service with a **self-declaration** at registration and at later acceptance; no verification and no date of birth. Questions: sufficiency of a declaration; effect of a minor's account; whether Law 7578 (social-network and game-platform duties) applies to a service with no chat, profiles or friend lists; what to do when a minor is found.

## 7. Platform obligations (L-8, L-10, L-12, L-13, L-20)

The product has no in-app reporting, no moderator or admin tool and no automatic moderation; display names and table names are visible to other players. Questions: Law 5651 hosting-provider status and notice-and-takedown, DSA, UK Online Safety Act, Law 7578. The drafts promise no moderation capability.

## 8. Terms of Service (L-16, L-19)

Deliberately absent: governing law, venue, arbitration, any limit on liability, any restriction of statutory rights. Counsel to decide what, if anything, to add for international users. Existing-user transition: publish and ask for acceptance in the app, with game creation and joining waiting for acceptance while export, deletion, sign-out and session control stay available; running games never interrupted (L-19, O-19).

## 9. Cookies and browser storage (L-5, O-6)

Session cookie and `mg.prefs.v1` only (`LEGAL-PAGES.md` has the table). To confirm: exemption from consent; which cookies the Cloudflare zone sets (not verified). No banner is shown.

## 10. Unresolved operator details (launch blockers, owner, no invented values)

O-1 legal identity of the controller and joint controllers; O-2 postal address and a contact channel that does not need email; joint-controller arrangement (to be summarised for users); transfer-safeguard statement; VERBIS position (L-15); EU/UK representative decision; O-5 hosting facts; O-6 Cloudflare plan and cookies; O-7 backups; O-8 production access; O-14 which language prevails; O-15 incident decision-maker; O-17 moderation responsibility; O-19 effective date and notice period. These are entered through the runtime configuration (`LEGAL-CONFIGURATION.md`), never into the repository.

## 11. How approval works afterwards

`POLICY-VERSIONING.md`: counsel and owner approve a version; an engineer removes the review notes, records dates and the content hash, and commits; approved text is immutable; later changes are new versions. The registry is the single source for the launch gate.
