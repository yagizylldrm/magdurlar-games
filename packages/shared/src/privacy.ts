/**
 * Allowlist for the self-service data export (`POST /api/me/export`). Every object is strict: a field that is not
 * listed here cannot be exported by accident. Raw game state, game events, other players' ids or names,
 * session tokens, password hashes and the internal placeholder email are deliberately absent.
 */
import { z } from "zod";
import { PASSWORD_MAX, UsernameSchema } from "./auth.ts";

export const PRIVACY_CONTACT = "privacy@magdurlar.dev";

const password = z.string().min(1).max(PASSWORD_MAX);

/** Sensitive actions carry the password themselves, so reauthentication is never older than the request. */
export const ReauthSchema = z.strictObject({ password });
export const ChangeUsernameSchema = z.strictObject({ username: UsernameSchema, password });
export type ChangeUsernameInput = z.input<typeof ChangeUsernameSchema>;
export const DeleteAccountSchema = z.strictObject({ password, confirmation: z.string().max(64) });
export type DeleteAccountInput = z.input<typeof DeleteAccountSchema>;

export interface SessionListItem {
  /** Row id, not the session token. */
  id: string;
  current: boolean;
  createdAt: string;
  lastRefreshedAt: string;
  expiresAt: string;
  userAgent: string | null;
  ipAddress: string | null;
}

/** What deleting the account would do to the table the requester sits at right now. */
export interface DeletionPreview {
  room: { name: string; inGame: boolean; isOwner: boolean; otherPlayers: number } | null;
}

const timestamp = z.iso.datetime();

export const AccountExportSchema = z.strictObject({
  version: z.literal(1),
  exportedAt: timestamp,
  /** False when the game list was cut at the size limit; the rest is available on request. */
  complete: z.boolean(),
  /** Where to ask for anything this file does not contain. */
  contact: z.literal(PRIVACY_CONTACT),
  profile: z.strictObject({
    id: z.string(),
    username: z.string(),
    displayName: z.string(),
    createdAt: timestamp,
    updatedAt: timestamp,
    lastActiveAt: timestamp,
    passwordChangedAt: timestamp.nullable(),
  }),
  /** Terms acceptances recorded for this account. Empty for an account that never accepted (nothing is invented). */
  legalAcceptances: z.array(
    z.strictObject({
      termsVersion: z.string(),
      adultDeclared: z.boolean(),
      privacyNoticeVersion: z.string().nullable(),
      kvkkNoticeVersion: z.string().nullable(),
      locale: z.enum(["tr", "en"]),
      context: z.enum(["registration", "later"]),
      acceptedAt: timestamp,
    }),
  ),
  currentSeat: z
    .strictObject({ roomName: z.string(), gameId: z.string(), seat: z.number().int(), joinedAt: timestamp })
    .nullable(),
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
