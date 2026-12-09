# Phase 6G.2: pre-deployment documentation cleanup

Date: 2026-12-09. Branch `feat/phase6-privacy-compliance`, starting at `327549b`. Documentation, example configuration and a test-fixture name only; no application code changed. Nothing was deployed, merged, activated or opened; Git history was not rewritten, so details removed here can still appear in earlier commits.

## Owner decisions recorded

Recorded in `docs/phase6/DECISIONS.md` (D-6G2), `RESTRICTED-RELEASE.md`, `PRODUCTION-DEPLOYMENT.md`, `PRODUCTION-READINESS.md`, `OPERATOR-CHECKLIST.md`, `DATA-SUBJECT-REQUESTS.md`, `TASKS.md` and `HANDOFF.md`:

- **D-1:** wait for independent off-host deletion-journal durability before deployment. Marked as an open **restricted-deployment blocker**; the deployment procedure carries a "BLOCKED" banner and its stop condition B2 now states it. Local snapshots do not count.
- **D-2:** the owner verified delivery to and reply from the privacy mailbox (owner statement, not checked by the repository).
- **D-3:** legal documents remain unapproved drafts.
- **D-4:** unnecessary infrastructure-specific details removed (below).

## Audit and sanitised categories

Every tracked text file was searched for operator names, machine identifiers, private addresses, home-directory paths, other e-mail addresses, credential patterns and long hex strings.

| Category                                                                                                     | Found          | Action                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operator account and group name in ownership tables, commands, example configuration and a rehearsal fixture | yes            | Placeholders (`<operator>`, `<operator-group>`); commands use `id -gn` and `sed` to fill the group in; `backup.env.example` ships a placeholder group that scripts refuse with a clear message; the rehearsal fixture user is `opuser` |
| Host nickname used as a machine identifier (text and two file names)                                         | yes            | "the production host"; the two operations documents, whose names carried it, are now `PRODUCTION-INSTALL.md` and `PRODUCTION-DEPLOYMENT.md`; every reference updated                                                                   |
| Linux distribution of the host                                                                               | yes            | Generic wording                                                                                                                                                                                                                        |
| Docker Engine version of the host                                                                            | yes            | "a current Docker Engine"                                                                                                                                                                                                              |
| Monitoring-agent product name and its port                                                                   | yes            | Generic wording                                                                                                                                                                                                                        |
| Private or internal IP addresses, home-directory paths, other e-mail addresses                               | none           | Only RFC 5737 documentation addresses, loopback and one `.invalid` test address                                                                                                                                                        |
| Credentials, keys, tokens, dumps                                                                             | **none found** | Nothing to report                                                                                                                                                                                                                      |

Kept on purpose: the intentional public service address and privacy mailbox, GitHub repository references, third-party attributions, generic deployment paths (`/srv/...`, `/etc/magdurlar-games`, `/opt/magdurlar-ops`, `/var/lib/magdurlar-ops`), the documented default port, the host's country (legally relevant to the transfer analysis), and the names of the processors the legal documents must describe (Cloudflare, R2, Kopia).

Left as is: `docs/PLAN.md` mentions the development machine's Docker Desktop version; it is not production information.

## Checks

Biome (lint and Markdown formatting), `git diff --check`, a script check of balanced fences, trailing whitespace, final newlines and relative links over all Markdown, a search for any remaining old file names or removed identifiers, the permission rehearsal re-run after the fixture and example changes (73 checks, passed), and GitHub CI (see the pull request).
