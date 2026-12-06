import type { GameStateMessage, RoomSnapshot } from "@magdurlar/shared";

/**
 * Which of two projections is current. Within a session, the higher version. Across sessions, the
 * room snapshot's active session is authoritative; otherwise the later-started session wins.
 */
export function newerGame(
  prev: GameStateMessage | null,
  next: GameStateMessage,
  activeSessionId: string | null,
): GameStateMessage {
  if (!prev) return next;
  if (prev.gameSessionId === next.gameSessionId) return next.version >= prev.version ? next : prev;
  if (activeSessionId === next.gameSessionId) return next;
  if (activeSessionId === prev.gameSessionId) return prev;
  return next.startedAt > prev.startedAt ? next : prev;
}

/**
 * A live push as the first projection of a room page is only taken when the room already runs a session.
 * Pushes carry no room id, so this stops a delayed push from the room the player just left from becoming the
 * table of a fresh room; the real game is then fetched by `game:sync` once the room snapshot names its session.
 */
export function applyPush(
  prev: GameStateMessage | null,
  next: GameStateMessage,
  activeSessionId: string | null,
): GameStateMessage | null {
  if (prev === null && activeSessionId === null) return null;
  return newerGame(prev, next, activeSessionId);
}

/**
 * How the room page shows the game table:
 * - "live": the current game is running; the board accepts actions.
 * - "finished": the last game this player took part in has ended (completed or aborted) and no new game
 *   has started. The board stays visible read-only so the final position, result, move history and score
 *   breakdowns remain readable until a rematch starts or the player leaves the room.
 * - "hidden": no game yet, a newer game is starting (its first projection has not arrived), or the
 *   ended game is one this member did not play in.
 */
export type TableMode = "hidden" | "live" | "finished";

export function tableMode(
  room: Pick<RoomSnapshot, "status" | "gameSessionId">,
  message: GameStateMessage | null,
): TableMode {
  if (!message) return "hidden";
  // The room already runs another session: never show a stale table in its place.
  if (room.gameSessionId !== null && room.gameSessionId !== message.gameSessionId) return "hidden";
  if (message.status === "ACTIVE") return "live";
  return message.seat === null ? "hidden" : "finished";
}

/** Actions may only be sent for a running game. */
export function canAct(message: GameStateMessage | null): message is GameStateMessage {
  return message !== null && message.status === "ACTIVE";
}

const synced = new WeakSet<object>();

/** Marks a projection that arrived through a sync reply (not a live push): it may skip versions, so it must not play effects. */
export function markSynced<T extends object>(message: T): T {
  synced.add(message);
  return message;
}

export function isSynced(message: object | null): boolean {
  return message !== null && synced.has(message);
}
