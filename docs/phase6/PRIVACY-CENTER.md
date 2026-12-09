# Phase 6C — Account and Privacy Center

Engineering description of what was built. Not a privacy notice and not a certification of KVKK or GDPR compliance.

## What a user sees

`/profil` (signed in):

| Group            | Contents                                                               |
| ---------------- | ---------------------------------------------------------------------- |
| Account          | Username and join date, display name, username change, password change |
| Sessions         | Own active sessions, revoke one, revoke all others, sign out here      |
| Data and privacy | JSON export, request contact, account deletion                         |
| This device      | Gameplay preferences (unchanged, stored only in the browser)           |

`/veri-talepleri` (public, linked from the public footer): how to contact `privacy@magdurlar.dev`, including for people who cannot sign in.

Screenshots: `screenshots/account-desktop.png`, `account-mobile.png`, `delete-dialog-desktop.png`, `delete-dialog-mobile.png`.

Wording lives in `apps/web/src/lib/strings/account.ts` as one typed object, so an English set can be added in 6E. Two things are not covered by it yet: API error messages (Turkish, with stable codes) and the pre-existing display-name, password and preference panels.

## Endpoints

All require a session. Every mutation also requires `Origin == PUBLIC_ORIGIN`. Every `/api/` response carries `Cache-Control: no-store`. No endpoint accepts a user id.

| Endpoint                              | Password | Limits beyond the global one                 |
| ------------------------------------- | -------- | -------------------------------------------- |
| `GET /api/me/sessions`                | no       | —                                            |
| `DELETE /api/me/sessions/:id`         | no       | —                                            |
| `POST /api/me/sessions/revoke-others` | no       | —                                            |
| `POST /api/me/password` (existing)    | yes      | 5 per 10 min per IP; password limit          |
| `POST /api/me/username`               | yes      | 10 per 10 min per IP; 5 changes per day      |
| `POST /api/me/export`                 | yes      | 10 per 10 min per IP; 3 per hour per account |
| `GET /api/me/deletion-preview`        | no       | —                                            |
| `POST /api/me/delete`                 | yes      | 10 per 10 min per IP; typed username         |

**Password limit:** 5 wrong passwords per session per 15 minutes, shared by all four password routes and independent of the address. A correct password clears it. A stolen cookie therefore cannot lock the owner, who signs in anew, out of changing the password. The number of guesses grows only with the number of stolen sessions.

**Reauthentication** is the password inside the sensitive request itself (Better Auth `verifyPassword`, or `changePassword`). No "recently authenticated" state is stored, so there is nothing to expire or steal. Session revocation asks for no password: it only reduces access, and signing in again restores it.

## Sessions

- Returned fields: row id, created, last refreshed, expiry, user agent, IP address, current flag. Never the token. Better Auth's own session listing is not used, and its HTTP handler stays unexposed.
- IP and user agent were already collected; they are shown so a user can recognise a device. Whether to keep collecting them (O-12) is still open. A session created by a password change may carry less of this metadata than one created by signing in.
- Revoking deletes the row, then ends that session's sockets (`session:ended`). Later HTTP requests, socket events, private emits and reconnects fail, because each checks the row.
- Sign-in, password change and revocation of one account run one at a time (in the API process; there is one instance). Only a still-valid session may revoke, so two devices cannot sign each other out, and no sign-in with an old password survives its change.
- While the account is under a legal hold, ending a session (revoke, sign out, password change) keeps the row as a record but expires it and replaces its token.
- Expired sessions are not listed.
- A socket re-checks its session once after joining its channels, closing the gap between the handshake check and a revocation.

### Password change

The API verifies the current password, then in one transaction ends every session (keeping the rows of a held account) and stores the new hash made by Better Auth's own hasher, then signs the browser in again. It does not call Better Auth's `changePassword`, which deletes session rows outside the legal-hold check. A copy of the old cookie stops working. Other browsers are told their session ended; the browser that made the change has its sockets' transport closed after the response (with the new cookie) is sent, so they reconnect on their own, including other tabs. Before this phase that browser was wrongly sent to the sign-in page. If the final sign-in fails, the password is changed and this browser must sign in again.

Remaining edge: a socket event sent from that browser between the database change and the reconnect is refused.

## Username change

Supported: nothing references the username (rooms, games and events use the user id), so history and sessions are unaffected. Better Auth enforces format and uniqueness; a concurrent claim of the same name yields one winner.

Limitations:

- The old name becomes available to others immediately (O-16 undecided).
- "Unavailable" tells a signed-in user that a name exists. It costs the password and one of 5 daily attempts. Registration, when open, reveals the same.
- Login attempt counters are keyed by name and are not moved.

## Not included

Password recovery (there is no email), support tickets, identity documents, legal pages or notices (6D), full translation (6E), any administrative interface.
