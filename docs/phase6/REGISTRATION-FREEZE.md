# Closing registration on the deployed Phase 5

**Not executed against production.** Rehearsed on a throwaway production-mode stack built from `dd47a9c`. The owner or an operator runs it; it changes one setting and recreates only the API container. No code, image or data changes.

On the host, in the directory that runs the `magdurlar` project:

1. Check that no shell variable overrides the file (the command must print nothing):

   ```bash
   printenv REGISTRATION_MODE
   ```

2. Keep a private copy of the current settings:

   ```bash
   cp -p .env .env.before-freeze
   ```

3. In `.env`, set `REGISTRATION_MODE=closed` (add the line if it is missing; Phase 5 defaults to open).

4. Recreate the API from the existing image:

   ```bash
   docker compose up -d --no-deps --no-build api
   ```

   Expect 10 to 15 seconds of errors (12 s in the rehearsal). Saved games and sessions are kept; players reconnect.

5. Verify. The first command must print `{"registrationMode":"closed"}`, the second `403` (replace the host with the public one):

   ```bash
   curl -s https://games.magdurlar.dev/api/config
   ```

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: https://games.magdurlar.dev' -H 'Content-Type: application/json' -d '{"username":"freeze_check","displayName":"F","password":"not-a-real-password-1"}' https://games.magdurlar.dev/api/register
   ```

   If the second prints `201`, the freeze is not in effect and an account named `freeze_check` now exists.

6. Sign in with an existing account.

Rehearsal results: config changed from open to closed; direct `POST /api/register` returned 403 `REGISTRATION_CLOSED`; sign-in and an existing session returned 200; PostgreSQL, Redis and nginx containers were not recreated. Private room links work for existing accounts (integration test).

To undo: `cp -p .env.before-freeze .env`, then step 4.

Keep `REGISTRATION_MODE=closed` through later upgrades and any rollback to Phase 5. From the Phase 6 release on, production also requires `COMPLIANCE_LAUNCH_APPROVED=true` to open, which is set only on the owner's launch approval.

## Phase 6D: the freeze is unchanged and now has more gates

Registration still opens only when **all** hold: `REGISTRATION_MODE=open`, `COMPLIANCE_LAUNCH_APPROVED=true`, and no launch blocker from the legal configuration (operator file valid, complete, no placeholders, counsel review recorded; every required document approved and in force). Today every document is a draft, so production stays closed even with the other two set. The sign-up form now also requires the two declarations (Terms, 18+). Nothing in 6D opens registration or changes a setting on any deployed system.
