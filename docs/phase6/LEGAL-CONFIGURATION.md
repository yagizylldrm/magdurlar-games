# Operator configuration (Phase 6D)

The legal pages must show the controller's real identity. It is **not** in the repository: real names, addresses and registration numbers are supplied at run time from a JSON file and are validated when the API starts. Nothing in this repository is a real operator detail; the example file contains placeholders only.

## Setting

`LEGAL_CONFIG_FILE`: path of a JSON file readable by the API process. Unset means "not configured". In compose, set `LEGAL_CONFIG_HOST_PATH` to the file on the host and use the additional file:

```bash
LEGAL_CONFIG_HOST_PATH=/srv/magdurlar/legal-config.json LEGAL_CONFIG_FILE=/run/legal/operator.json \
  docker compose -f compose.yaml -f compose.legal.yaml up -d
```

The file is public information (the controller's details are shown on the pages); keep it outside the repository and out of `.env`. It may be read-only.

## Format

Schema `OperatorConfigSchema` in `packages/shared/src/legal.ts` (strict: unknown keys are errors). Example: `infrastructure/legal-config.example.json`.

| Key                  | Required                         | Meaning                                                                                                                                                                                                                         |
| -------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`      | yes                              | `1`                                                                                                                                                                                                                             |
| `controller`         | yes                              | `legalName`, `legalForm` (`company`, `association`, `sole_proprietor`, `partnership`, `other`), optional `registrationNumber`, `address` (`lines`, `postalCode`, `city`, `country`), optional `representative` (`name`, `role`) |
| `jointControllers`   | yes (may be empty)               | Same party shape, for each other joint controller                                                                                                                                                                               |
| `jointArrangement`   | when there are joint controllers | `{ tr, en }` summary of the arrangement users are told about (KVKK Art. 10, GDPR Art. 26)                                                                                                                                       |
| `transferSafeguards` | yes for launch                   | `{ tr, en }` statement of the mechanism for transfers abroad (L-6, L-7)                                                                                                                                                         |
| `verbis`             | optional                         | Registration or exemption statement                                                                                                                                                                                             |
| `euUkRepresentative` | optional                         | If counsel decides one is needed (L-2)                                                                                                                                                                                          |
| `counselReview`      | yes for launch                   | `reviewedOn` (date) and `reference` (an internal reference, not a document). **Never published.**                                                                                                                               |

A private home address must not be used as a postal address unless the owner decides to publish it. Use a business address, a registered address or a PO box, or a KEP address if available. The privacy contact stays `privacy@magdurlar.dev`.

## Behaviour

| State                                                                  | Effect                                                                                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unset, unreadable, invalid                                             | API starts; pages say the controller is not configured; production registration stays closed (blockers listed in the log by code, never by value) |
| Valid but with placeholders (`<…>`, "example") or an informal identity | Same: pages show nothing for the controller; launch blocked                                                                                       |
| Valid and complete                                                     | `GET /api/legal/operator` returns the public form (`counselReview` stripped); pages show it; operator-related blockers clear                      |

Validation messages name the failing field paths only, never the values. `GET /api/legal/operator` is public; the web app caches the answer for five minutes.

## What this does not do

It does not decide that a legal identity is sufficient: "an informal team name is not a legal identity" is only detected by simple rules (a short list of informal names such as the bare team name, and placeholder text). The owner and counsel must still confirm the real details (O-1, O-2). Completing this file does not open registration: that also needs approved, effective documents and `COMPLIANCE_LAUNCH_APPROVED=true`.
