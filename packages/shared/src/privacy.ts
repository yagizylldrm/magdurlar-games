/**
 * Allowlist for the Phase 6C data export (no endpoint exists yet). Every object is strict: a field that is not
 * listed here cannot be exported by accident. Raw game state, game events, other players' ids or names,
 * session tokens, password hashes and the internal placeholder email are deliberately absent.
 */
import { z } from "zod";

const timestamp = z.iso.datetime();

export const AccountExportSchema = z.strictObject({
  version: z.literal(1),
  exportedAt: timestamp,
  profile: z.strictObject({
    id: z.string(),
    username: z.string(),
    displayName: z.string(),
    createdAt: timestamp,
    updatedAt: timestamp,
    lastActiveAt: timestamp,
  }),
  sessions: z.array(
    z.strictObject({
      createdAt: timestamp,
      updatedAt: timestamp,
      expiresAt: timestamp,
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      current: z.boolean(),
    }),
  ),
  ownedRooms: z.array(
    z.strictObject({
      name: z.string(),
      gameId: z.string(),
      visibility: z.enum(["PUBLIC", "PRIVATE"]),
      createdAt: timestamp,
      closedAt: timestamp.nullable(),
    }),
  ),
  games: z.array(
    z.strictObject({
      gameId: z.string(),
      status: z.enum(["ACTIVE", "COMPLETED", "ABORTED"]),
      startedAt: timestamp,
      endedAt: timestamp.nullable(),
      /** The requester's own seat. Other participants are not listed. */
      seat: z.number().int().nonnegative(),
      outcome: z
        .strictObject({
          won: z.boolean(),
          score: z.number().nullable(),
          reason: z.string(),
        })
        .nullable(),
    }),
  ),
});
export type AccountExport = z.infer<typeof AccountExportSchema>;
