# Phase 5C + 5D: open registration, 300 s disconnect grace (plan)

Base: 49df2d3 on feat/phase5-gameplay-ux (production d13b1ad). No DB migration in either part. Web and API ship and roll back together. Line numbers refer to 49df2d3.

## 1. Findings (current behaviour)

**Registration (5C)**

- `apps/api/src/env.ts:33-34` `REGISTRATION_MODE` = open|invite|closed (default open), plus `REGISTRATION_INVITE_CODE`. `:48-54` stops startup when invite mode has a code shorter than 8 characters.
- `apps/api/src/auth/routes.ts:64-72`: closed gives 403 REGISTRATION_CLOSED. Invite mode compares `input.inviteCode` in constant time (`:34-38`, the only user of createHash/timingSafeEqual) and fails with INVALID_INVITE. `:55` `GET /api/config` returns `{registrationMode}`. `:61` per-IP register limit (`REGISTER_RATE_LIMIT_MAX`, 5 per 10 min).
- `packages/shared/src/auth.ts:64` `RegisterSchema.inviteCode` is optional; `:85` `RegistrationMode`. INVALID_INVITE appears in `packages/shared/src/errors.ts:20`, `apps/api/src/errors.ts:10` and `apps/web/src/lib/errors.ts:31`.
- Web `apps/web/src/pages/auth.tsx:113-250`: `inviteCode` field/state/error, `mode === "invite"` branches. The closed-mode card (`:152-161`) stays.
- No invite data is stored in the database (`schema.prisma` has no invite table), so nothing needs a migration. Config copies: `compose.yaml:11-12`, `.env.example:21-24`, `infrastructure/scripts/worktree-env.sh:84-85`. Tests: `env.test.ts:34-37`, `auth.int.test.ts:262-275`, `e2e/lobby.e2e.ts:183-211`. Docs: DECISIONS.md:35, DEPLOYMENT.md:8.
- These are room links, not registration invites, and they stay: `InviteCode`/"Davet bağlantısı" in `components/game/game-header.tsx:9-45` and room codes.

**Presence and cleanup (5D)**

- `room_member.disconnectedAt` (`schema.prisma:130`) is the only presence state. A member is online when it is null (`room-service.ts:94`).
- `setPresence` (`room-service.ts:282-297`) writes `new Date()` under the room lock and calls touch() (version and lastActivityAt). Socket presence (`lobby/gateway.ts:208-226`) is serialized per user through presenceQueue. Disconnect marks the user offline only when `realtime.isUserOnline` (`realtime/server.ts:149-151`, the user:<id> channel of the local adapter, so all tabs and pages count) is false. Multiple tabs are already handled. This assumes a single API instance, which compose guarantees.
- Memberships are created only by socket events (`room:create`/`room:join`, gateway.ts:139-159, followed by reconcilePresence). The HTTP lobby routes are read-only (`lobby/routes.ts`). New rows default to `disconnectedAt = null`, so a crash or a failed reconcile can leave an online row with no socket. Today only a restart repairs it.
- The sweep runs every 15 s (`gateway.ts:52`, `:230-264`).
  - (1) `findExpiredMembers` (`room-service.ts:342-349`) covers **WAITING rooms only**, with a strict `disconnectedAt < now-grace`. `expireMember` (`:309-321`) re-checks under the lock, and `removeMemberLocked` (`:387-407`) transfers the host to the earliest joinedAt and closes the room when it is empty.
  - (2) Idle closure: `findIdleRooms` (`:351-361`) selects rooms with lastActivityAt older than 30 min. The guard (`gateway.ts:250-254`) requires **zero connected members**, so connected-but-idle players and finished-game rooms (WAITING with members) are never closed. **A disconnected player in an IN_GAME room holds the seat indefinitely** while anyone else stays connected.
- `markAllDisconnected` (`room-service.ts:300-306`, called on boot at `gateway.ts:49`) sets **every** member's disconnectedAt to now and refreshes lastActivityAt. Each restart therefore resets every grace period, so repeated restarts keep abandoned seats alive indefinitely.
- `closeRoom` (`:324-340`) runs in one transaction: it locks the room, checks the guard, calls `abortActive` (`game-service.ts:207-224`: ABORTED, `winnerSeats: []`, reason, game_aborted event), deletes the memberships and sets CLOSED with code=null. `afterAbort` (`:226-235`) evicts the runtime cache and broadcasts. History (room row, game_session, game_event) is kept. Game commits reject a non-IN_GAME room under the same lock (`game-service.ts:437-439`).
- Defaults: grace is 60 s (`env.ts:36`, `compose.yaml:14`, `.env.example:27`, `e2e.sh:47`, `test/helpers/server.ts:84`). The web shows only `online` (waiting-table.tsx:164,200-213, player-seat.tsx:41-53, presence.tsx). `room:closed` reasons are handled in `pages/room.tsx:48-60,127-136`, and unknown reasons fall back to "Masa kapandı.".

## 2. Decisions

**5C**

- D1. Registration is open by default. `REGISTRATION_MODE` becomes `open | closed`. `closed` is an operator emergency switch, not invite infrastructure, and is kept. The invite field, schema key, error code, constant-time compare and copy are removed. `RegisterSchema` stays strict, so a stale tab that posts `inviteCode` gets 400 VALIDATION_ERROR and a reload fixes it.
- D2. **Leftover `REGISTRATION_MODE=invite` or `REGISTRATION_INVITE_CODE`:** the API accepts them, treats them as `open`, and logs one `warn` per variable at boot ("REGISTRATION_MODE=invite is no longer supported; registration is open. Set REGISTRATION_MODE=open and delete REGISTRATION_INVITE_CODE."). Why:
  - Failing fast would turn config drift into a production outage, because compose replaces the old container before the new one proves healthy.
  - Mapping to closed would silently block sign-ups.
  - Open is the stated intended configuration, and the release notes require the env change before deploying, so the mapping is only a logged safety net. Any other unknown value still stops startup, as today.
- D3. **Required production env change (document only, do not apply):** `REGISTRATION_MODE=open` and delete `REGISTRATION_INVITE_CODE`. Both the old API (d13b1ad) and the new one start with this, so rollback is safe. Do not leave `invite` without a code: d13b1ad refuses to start in that state (env.ts:48).

**5D**

- D4. **A single authoritative rule:** a member's deadline is `max(disconnectedAt + GRACE, bootedAt + BOOT_WINDOW)`, with GRACE = `ROOM_RECONNECT_GRACE_SEC` (default **300**) and BOOT_WINDOW = min(30 s, GRACE). A member is expired when `now >= deadline`, so it holds at 299 s and is expired at 300 s. All timestamps come from the API clock. That clock is injectable, and disconnectedAt is written with it.
- D5. **Sweep actions in order** (interval lowered to **5 s**, so expiry lands in [300 s, 305 s + sweep time]):
  - (a) Reconcile stale presence: members with `disconnectedAt = null` whose user has no local socket get disconnectedAt = now. This covers never-connected rows and missed disconnects; the grace starts at detection.
  - (b) WAITING: expire individual members with the existing `expireMember`, host transfer and close-when-empty. This also handles the abandoned single-player room (closes at 300 s) and the all-disconnected waiting room (the last member expires 300 s after the last disconnect, which is exactly "5 continuous minutes with nobody connected"). Connected members are never touched.
  - (c) IN_GAME: every member is a player, because join refuses non-WAITING rooms (room-service.ts:182) and start seats all members. When any member is expired, `closeRoom(roomId, "disconnect_timeout")` aborts the game (ABORTED, no winners, no score) and closes the room for everyone. In an all-disconnected game this fires at the first expired player, as the active-game rule requires.
  - (d) The existing idle closure stays unchanged as a backstop. It never closes rooms with a connected member.
- D6. **Restart.** `markAllDisconnected` touches only rows with `disconnectedAt IS NULL` (users connected at a crash). Members who were already offline keep their timestamp, so restarts never extend them. BOOT_WINDOW gives everyone at least 30 s after boot to reconnect (client backoff is at most 5 s, socket.tsx:26). This covers downtime that crossed a deadline, and graceful shutdowns, where disconnect handlers already stamp `disconnectedAt`. A crash loop delays closure only while the API cannot serve anyway, and never by more than 30 s of stable uptime. `bootedAt` is set in `LobbyGateway.start()` from the clock.
- D7. **Contract** (optional fields, so an older API or web tolerates it): `RoomMemberView.reconnectDeadline?: number | null` (epoch ms, the D4 deadline; null when online). `RoomSnapshot.serverNow?: number` (epoch ms when the snapshot was built). `RoomClosedReason` gains `"timeout"`, which an older web shows as "Masa kapandı.". Abort outcome reason: `"disconnect_timeout"`. No new events.
- D8. **Clock skew.** On every applied snapshot the client stores `offset = serverNow - Date.now()` and shows `max(0, deadline - (Date.now() + offset))`, ticking every second for display only. Error is about one network latency. Without the fields there is no countdown, only the offline indicator. At 0:00 the text stays until the server pushes the closure (at most one sweep later).
- D9. **Copy.** Seat indicators keep "bağlantı koptu". The room banner reads "**{Ad}**: Bağlantı kesildi — yeniden bağlanması bekleniyor. 4:12". Reason `timeout` shows "Bağlantı süresi dolduğu için masa kapatıldı." with the existing closed view and its "Lobiye dön" link. A reconnect clears the deadline through `room:state`, so the countdown disappears. The user whose own seat expired keeps the existing `expired`/`default` lost texts.

## 3. Race analysis

- **Reconnect vs sweep (WAITING):** the existing per-user presenceQueue task first checks `isUserOnline`; if online it runs setPresence(true) and returns. `expireMember` re-reads disconnectedAt under the room lock. setPresence also takes the room lock, so exactly one of them wins. If expiry wins, the reconnecting socket's `subscribeVerified` finds no membership and the page shows the lost state.
- **Reconnect vs IN_GAME close:** the guard runs under the room lock. It re-reads the members and returns true only if an expired member exists whose user is **not** `isUserOnline` right now. Expired members that are online get a queued reconcilePresence instead. A socket that connects after the guard is a reconnect at or after the deadline: it is in the user channel when `room:closed` is emitted, so it sees the timeout notice.
- **Game actions:** commit locks the room and requires IN_GAME (game-service.ts:437), so an action either commits before the abort or fails as stale. afterAbort evicts the runtime. Game actions never change deadlines.
- **Simultaneous joins:** join locks by code and close locks by id (same row). After close, `code = null` gives NOT_FOUND. Capacity is still checked under the lock.
- **Multiple sockets:** unchanged. A disconnect counts only when the user's last socket closes, and tabs on other pages count as connected.
- **Restarts:** D6. Overlapping sweeps are prevented by `this.sweeping`. All mutations re-check under the lock and are idempotent, so a duplicate close or expire returns null.
- **Stale membership:** close and expire delete the room_member rows in the same transaction, so the unique `userId` frees the user to create or join another room at once.

## 4. Changes (file by file)

- `apps/api/src/env.ts`: REGISTRATION_MODE `z.enum(["open","closed","invite"]).default("open").transform(v => v === "invite" ? "open" : v)` with output type `"open" | "closed"`. `REGISTRATION_INVITE_CODE: z.string().optional()` is accepted and ignored. Remove `:48-54`. Add an exported `deprecatedEnvWarnings(source): string[]`. Grace default 300.
- `apps/api/src/main.ts`: after createAppServer, `for (w of deprecatedEnvWarnings(process.env)) server.app.log.warn(w)`.
- `apps/api/src/auth/routes.ts`: delete `:68-72`, `constantTimeEquals` and the crypto imports `createHash`/`timingSafeEqual` (keep `randomUUID`). Closed handling, rate limit and `/api/config` stay.
- `packages/shared/src/auth.ts`: drop `inviteCode`; `RegistrationMode = "open" | "closed"`. `shared/errors.ts`, `api/errors.ts`, `web/lib/errors.ts`: drop INVALID_INVITE.
- `apps/web/src/pages/auth.tsx`: remove the inviteCode field, state, FIELD_ERROR entry, INVALID_INVITE branch and conditional payload. The closed card stays.
- `compose.yaml`: drop `:12`; grace default `:-300`. `.env.example`: `# open | closed`, drop the invite lines, grace 300. `worktree-env.sh`: drop `:85`.
- New `apps/api/src/lobby/presence-policy.ts`: `PresencePolicy { graceMs; bootWindowMs; now(): Date; bootedAt; markBoot(); deadline(disconnectedAt): number; expiredCutoff(now): Date | null }`. The cutoff is null inside the boot window; otherwise it is `now - grace` with an `lte` comparison. Built in `app.ts` from env plus `deps.clock`.
- `apps/api/src/lobby/room-service.ts`: the constructor takes the policy.
  - snapshot adds `reconnectDeadline` and `serverNow`.
  - setPresence and markAllDisconnected use `policy.now()`; markAllDisconnected adds `where: { disconnectedAt: null }`.
  - findExpiredMembers uses `lte`.
  - New `findUnmarkedMembers(): {userId}[]` (disconnectedAt null, room not CLOSED, take 500).
  - New `findTimedOutGames(cutoff): string[]` (IN_GAME rooms with a member `disconnectedAt <= cutoff`, take 200).
  - closeRoom takes the abort reason already; no other change.
- `apps/api/src/lobby/gateway.ts`: `start()` calls `policy.markBoot()` and then markAllDisconnected. Sweep interval default 5_000. `sweep(now = policy.now())` runs D5 a-d: (a) runs through presenceQueue + reconcilePresence; (c) uses the guard from section 3 and then `leaveChannel(u, roomId, "timeout")` for every removed user plus scheduleLobbyBroadcast. When `expiredCutoff` is null, skip b and c.
- `apps/api/src/app.ts`: `AppDeps.clock?: () => number`; construct the policy and pass it to RoomService and LobbyGateway.
- `packages/shared/src/room.ts`: D7 fields plus `"timeout"`.
- Web:
  - `pages/room.tsx`: CLOSED_TEXT.timeout; store the offset ref on attach and on `room:state`; render `<ReconnectNotice>` under the header in both waiting and play modes.
  - New `components/room/reconnect-notice.tsx`: a compact `Notice` with one line per offline member that has a deadline; `role="status"`; countdown digits `aria-hidden`; tabular-nums; wraps on mobile.
  - New `lib/countdown.ts`: `useServerCountdown(deadline, offset)`, a 1 s interval cleared on unmount or when the deadline is null.
  - `waiting-table.tsx` and `player-seat.tsx`: show the mm:ss countdown next to the existing offline label when a deadline is present.
- `infrastructure/scripts/e2e.sh:47`: `ROOM_RECONNECT_GRACE_SEC=20` (boot window 20 s). `test/helpers/server.ts`: `clock` option, default grace "300".
- Docs:
  - DECISIONS: 5C and 5D entries, superseding :35.
  - ARCHITECTURE:113: the seat is held for the grace period in IN_GAME too, then the game is aborted and the room closed.
  - SECURITY (Authorization): "A disconnected seat is held until a server-side deadline (`disconnectedAt` + grace, at least 30 s after boot); never client-driven."
  - DEPLOYMENT: Phase 5C/5D release notes: env change D3; `ROOM_RECONNECT_GRACE_SEC=300` (or unset; a production .env copied from the old example says 60); no migration; rollback below.

## 5. Tests (controlled clock; never wait 5 real minutes)

Integration tests (`bun run test:integration`) use `startTestServer({}, { clock })` with a mutable `let t`, and call `server.lobby.sweep()` directly.

- auth.int:
  - Open registration without a code returns 201.
  - A body with `inviteCode` returns 400.
  - Leftover `REGISTRATION_MODE=invite` (with or without a code) returns 201 without a code.
  - Closed still returns 403.
  - Login to an existing account (pre-existing tests stay).
  - The rate-limit test at :85 stays and passes.
  - Replace the old invite test at :262.
- env.test: invite maps to open with 1 warning; an invite code is ignored with a warning; open and closed parse; production config with invite still loads; an unknown mode is rejected.
- lobby.int: joining a PRIVATE room by code works and it is not listed (extend :84). Update :296 (lte), :378 and :393 (the restart grants the boot window, not a full grace). Update the room-teams.int:137 key list to include `reconnectDeadline`.
- New `presence-grace.int.test.ts`:
  1. Waiting non-host disconnects: at t0+299 s the seat is kept and the snapshot deadline equals t0+300 s. At t0+300 s it is removed, the host gets room:state, and the lobby list count drops.
  2. Waiting host expiry: the owner transfers to the remaining connected member.
  3. Single-member room closes at 300 s and becomes CLOSED with code null.
  4. Reconnect at 299 s clears the deadline, and a sweep at 600 s keeps the seat.
  5. Two sockets: closing one keeps it online. Closing both and sweeping at +300 s removes it.
  6. Active game: player B disconnects; at 299 s the game is still ACTIVE. At 300 s the game is ABORTED with `winnerSeats: []` and reason disconnect_timeout, the room is CLOSED, A gets `room:closed {reason:"timeout"}`, there is no COMPLETED row, and the history rows are kept.
  7. Game with everyone disconnected closes at the first deadline. A waiting room with everyone disconnected closes 300 s after the last disconnect.
  8. Restart during grace (second startTestServer on the same DB): an already-offline member keeps disconnectedAt; repeated restarts at +200 s and +250 s still expire at max(t0+300, boot+30). A row that was online at the crash gets a fresh grace from boot.
  9. Concurrent reconnect vs cleanup: hold the room lock (pattern from lobby.int :343-376), connect B and sweep at +300 s. The seat is kept or cleanly removed, never half-applied, and the outcomes match `isUserOnline`.
  10. Never-connected row (insert a member with disconnectedAt null and no socket): sweep (a) marks it; it expires 300 s later.
  11. After expiry and after a timeout close, the removed user can create or join another room.
  12. Connected but idle members past 30 min (lastActivityAt = 0) are not closed.
- Web unit (`bun test`): `useServerCountdown` math with an offset (skew ±60 s), clamping, and a missing field.
- E2E (`bun run test:e2e`, grace 20 s):
  - New `e2e/disconnect.e2e.ts`:
    - Waiting room: a guest page closes. The owner sees the offline indicator, the banner text and a countdown at or below 0:20. The guest reopens; the banner is gone.
    - A second tab of the same user closes; the user stays online.
    - Fixture game in progress: the guest context closes; within 40 s the owner sees "Bağlantı süresi dolduğu için masa kapatıldı.", clicks "Lobiye dön", then creates a new room.
  - Existing platform and restart specs must pass with 20 s. Fall back to 30 s if restart.e2e is flaky.
  - Replace the invite part of lobby.e2e:183 with "no invite field; autocomplete hints".

## 6. Risks and rollback

- **Short e2e grace vs slow CI restarts:** the boot window covers this; tune to 30 s if needed.
- **Host transfer may pick a disconnected member** (existing behaviour, kept on purpose).
- **Per-second re-renders:** limited to the notice and seat labels.
- **Rollback (code only, no data change):**
  - d13b1ad ignores the extra env, resets every grace on boot and uses its own 60 s default unless `ROOM_RECONNECT_GRACE_SEC=300` is set; 300 is valid on both versions.
  - Rooms closed with reason `timeout` remain CLOSED.
  - An older web against the new API ignores the extra fields; the new web against an older API shows no countdown.
  - Keep `REGISTRATION_MODE=open` (D3).
