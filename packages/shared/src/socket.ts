import type { AckFn } from "./errors.ts";
import type { GameActionEnvelope, GameActionResult, GameStateMessage } from "./game.ts";
import type {
  CreateRoomInput,
  JoinRoomInput,
  RoomClosedReason,
  RoomClosureInput,
  RoomListItem,
  RoomSnapshot,
  RoomTargetInput,
  SetReadyInput,
  UpdateRoomSettingsInput,
} from "./room.ts";

type Empty = Record<string, never>;

/** Every client event carries a payload object and an acknowledgment callback. */
export interface ClientToServerEvents {
  "room:create": (payload: CreateRoomInput, ack: AckFn<RoomSnapshot>) => void;
  "room:join": (payload: JoinRoomInput, ack: AckFn<RoomSnapshot>) => void;
  "room:leave": (payload: RoomTargetInput, ack: AckFn<null>) => void;
  "room:setReady": (payload: SetReadyInput, ack: AckFn<RoomSnapshot>) => void;
  "room:updateSettings": (payload: UpdateRoomSettingsInput, ack: AckFn<RoomSnapshot>) => void;
  "room:start": (payload: RoomTargetInput, ack: AckFn<{ gameSessionId: string }>) => void;
  "room:sync": (payload: Empty, ack: AckFn<RoomSnapshot | null>) => void;
  /** Why the caller's seat in this room is gone: "timeout" when a disconnect closed the game they were in. */
  "room:closure": (payload: RoomClosureInput, ack: AckFn<"timeout" | null>) => void;
  "lobby:subscribe": (payload: Empty, ack: AckFn<RoomListItem[]>) => void;
  "lobby:unsubscribe": (payload: Empty, ack: AckFn<null>) => void;
  "game:action": (payload: GameActionEnvelope, ack: AckFn<GameActionResult>) => void;
  "game:sync": (payload: Empty, ack: AckFn<GameStateMessage | null>) => void;
}

export interface ServerToClientEvents {
  "room:state": (snapshot: RoomSnapshot) => void;
  "room:closed": (payload: { roomId: string; reason: RoomClosedReason }) => void;
  "lobby:rooms": (rooms: RoomListItem[]) => void;
  "game:state": (message: GameStateMessage) => void;
  "session:ended": (payload: { reason: "signed_out" | "expired" }) => void;
}

export const CLIENT_EVENTS = [
  "room:create",
  "room:join",
  "room:leave",
  "room:setReady",
  "room:updateSettings",
  "room:start",
  "room:sync",
  "room:closure",
  "lobby:subscribe",
  "lobby:unsubscribe",
  "game:action",
  "game:sync",
] as const satisfies readonly (keyof ClientToServerEvents)[];
