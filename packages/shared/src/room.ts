import { z } from "zod";
import { DisplayNameSchema } from "./auth.ts";

/** Unambiguous alphabet: no 0/O, 1/I/L. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;
export const ROOM_MIN_CAPACITY = 2;
export const ROOM_MAX_CAPACITY = 8;

export const RoomCodeSchema = z
  .string()
  .max(16)
  .transform((v) => v.trim().toUpperCase())
  .refine((v) => v.length === ROOM_CODE_LENGTH && [...v].every((c) => ROOM_CODE_ALPHABET.includes(c)), {
    message: "room_code_invalid",
  });

export const GameIdSchema = z.string().regex(/^[a-z0-9-]{1,32}$/);
export const RoomVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type RoomVisibility = z.infer<typeof RoomVisibilitySchema>;
export const RoomNameSchema = DisplayNameSchema;
const CapacitySchema = z.number().int().min(ROOM_MIN_CAPACITY).max(ROOM_MAX_CAPACITY);

/** Game rule options; validated by the game's own config schema on the server. */
export const GameConfigSchema = z
  .record(z.string().max(32), z.unknown())
  .refine((v) => Object.keys(v).length <= 16, { message: "too_many_options" });

export const CreateRoomSchema = z.strictObject({
  name: RoomNameSchema,
  gameId: GameIdSchema,
  visibility: RoomVisibilitySchema,
  capacity: CapacitySchema,
  gameConfig: GameConfigSchema.optional(),
});
export type CreateRoomInput = z.input<typeof CreateRoomSchema>;

export const JoinRoomSchema = z.strictObject({ code: RoomCodeSchema });
export type JoinRoomInput = z.input<typeof JoinRoomSchema>;

/**
 * Optional target room for room mutations. When present, the server verifies under the room lock
 * that the caller is still in this room, so a stale or delayed command cannot act on another room.
 */
const TargetRoomId = z.uuid().optional();

export const RoomTargetSchema = z.strictObject({ roomId: TargetRoomId });
export type RoomTargetInput = z.input<typeof RoomTargetSchema>;

export const SetReadySchema = z.strictObject({ ready: z.boolean(), roomId: TargetRoomId });
export type SetReadyInput = z.input<typeof SetReadySchema>;

export const UpdateRoomSettingsSchema = z
  .strictObject({
    name: RoomNameSchema.optional(),
    visibility: RoomVisibilitySchema.optional(),
    capacity: CapacitySchema.optional(),
    roomId: TargetRoomId,
  })
  .refine((v) => v.name !== undefined || v.visibility !== undefined || v.capacity !== undefined, {
    message: "empty_update",
  });
export type UpdateRoomSettingsInput = z.input<typeof UpdateRoomSettingsSchema>;

export const EmptyPayloadSchema = z.strictObject({});

export const RoomClosureSchema = z.strictObject({ roomId: z.uuid() });
export type RoomClosureInput = z.infer<typeof RoomClosureSchema>;

export type RoomStatus = "WAITING" | "IN_GAME" | "CLOSED";

export interface RoomMemberView {
  userId: string;
  username: string;
  displayName: string;
  seat: number;
  ready: boolean;
  online: boolean;
  /** Server time (epoch ms) at which an offline member loses the seat; null when online. Absent on an older API. */
  reconnectDeadline?: number | null;
}

export interface RoomSnapshot {
  /** Server time (epoch ms) when this snapshot was built, to correct the browser's clock. Absent on an older API. */
  serverNow?: number;
  id: string;
  code: string;
  name: string;
  gameId: string;
  visibility: RoomVisibility;
  capacity: number;
  ownerId: string;
  status: RoomStatus;
  version: number;
  members: RoomMemberView[];
  gameSessionId: string | null;
  /**
   * Public team of every room seat (index = room seat, length = capacity), exactly as the game would assign
   * teams if it started now; null where the game has no teams or the seat is empty. Seat numbers only, no game state.
   */
  teams: (number | null)[];
  /** Room seats of the current members in the order turns pass (the game numbers its seats in this order). */
  turnOrder: number[];
}

export interface RoomListItem {
  id: string;
  code: string;
  name: string;
  gameId: string;
  capacity: number;
  memberCount: number;
  ownerName: string;
  status: RoomStatus;
}

export type RoomClosedReason = "left" | "closed" | "expired" | "removed" | "timeout";
