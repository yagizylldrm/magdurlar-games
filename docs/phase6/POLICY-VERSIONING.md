# Policy versioning (Phase 6D)

## Registry

`packages/shared/src/legal.ts`, shared by the API (validation, acceptance, launch gate) and the web app (rendering). Per document an ordered list of versions:

| Field                                      | Meaning                                                                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                                  | ISO date (`YYYY-MM-DD`), unique, ascending. It is the permanent address of that text.                                                          |
| `status`                                   | `draft` or `approved`. **Only a human sets `approved`, after counsel and the owner approve.**                                                  |
| `approvedAt`, `publishedAt`, `effectiveAt` | Set only when approved (dates that really happened). A draft cannot carry any of them.                                                         |
| `reacceptance`                             | Terms only. `true` = material change, every existing account must accept again. `false` = informational. The first version is always material. |
| `contentHash`                              | SHA-256 of the canonical content (Turkish and English together). Required once approved.                                                       |
| `summary`                                  | One line per language for the version list.                                                                                                    |

`validateRegistry` enforces these rules (and runs at start-up and in tests). Approving a version changes the registry in a reviewed commit, never at run time.

## Immutability

An approved version's text never changes. A test (`apps/web/test/legal.test.ts`) recomputes the hash of every approved version's content and compares it to `contentHash`; editing an approved text without a new version fails the build. A correction is a new version with its own date, linked from the older one. Old versions stay reachable at `/<…>/<version>` so a user can read exactly what they accepted. Drafts may be edited freely until approved (their hash is null).

To approve a version (procedure for the owner after counsel):

1. Remove every `review` block (resolve each question), fill the controller configuration (`LEGAL-CONFIGURATION.md`).
2. `bun infrastructure/scripts/legal-hash.ts <document> <version>` prints the hash.
3. In the registry set `status: "approved"`, the three dates, `contentHash`, and `reacceptance` as decided. Commit.
4. Deploy; `effectiveAt` decides when a version is in force.

## Renewed acceptance versus information

| Change                                                           | `reacceptance`                              | What users see                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| Terms: new or materially changed obligation                      | `true`                                      | Banner and panel; creating/joining tables needs acceptance. Privacy controls stay open. |
| Terms: typo, clarification, layout                               | `false`                                     | Published and linked; nothing asked.                                                    |
| Privacy Policy, KVKK notice, Cookie Policy, Guidelines, Requests | not allowed (`validateRegistry` rejects it) | Published and linked. Notices are information, not agreements.                          |

An account satisfies the requirement if it accepted the required version **or a later one**. `requiredTermsVersion` is the newest approved, in-force version marked `reacceptance`; versions that arrive later without `reacceptance` do not raise it.

## Acceptance records

Table `legal_acceptance` (additive migration `20261209120000_legal_acceptance`): `id`, `userId` (cascade on account deletion), `termsVersion`, `adultDeclared`, `privacyNoticeVersion`, `kvkkNoticeVersion`, `locale`, `context` (`registration` / `later`), `acceptedAt` (server time). Unique per (user, terms version). Included in the JSON export. Written only by the server, only after validation. The retention period for these records is a counsel question (L-14): they live as long as the account today.

## Launch gate

`launchBlockers(registry, operator, now)` (shared) returns machine codes; the API computes it at start-up. In production any blocker makes `REGISTRATION_MODE=open` behave as closed, in addition to the existing `COMPLIANCE_LAUNCH_APPROVED` requirement (E6-4). Blockers: operator configuration missing or invalid, placeholder text still present, an informal identity (a name on a short list such as the bare team name), missing joint-controller arrangement or transfer-safeguard statement, missing counsel-review record, and any required document that is a draft or not yet effective. Today every document is a draft, so the gate is closed by construction. The start-up log lists the codes (not values) so an operator can see what is missing.
