/**
 * Builds the self-service export. Only the columns named here are read, and the result must pass the strict
 * `AccountExportSchema`. Game state and events are never queried.
 */
import type { PrismaClient } from "@magdurlar/database";
import { type AccountExport, AccountExportSchema, PRIVACY_CONTACT } from "@magdurlar/shared";

const PAGE = 1_000;
/** Bounds memory and response size. A game row here is a few hundred bytes. */
export const EXPORT_GAME_LIMIT = 20_000;
const SESSION_LIMIT = 500;
const ROOM_LIMIT = 5_000;

interface StoredOutcome {
  winnerSeats?: number[];
  scores?: Record<string, number>;
  reason?: string;
}

async function ownGames(
  prisma: PrismaClient,
  userId: string,
  limit: number,
): Promise<{ games: AccountExport["games"]; complete: boolean }> {
  const games: AccountExport["games"] = [];
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.gameSession.findMany({
      where: { players: { array_contains: [{ userId }] } },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, gameId: true, status: true, createdAt: true, endedAt: true, players: true, outcome: true },
    });
    for (const row of rows) {
      const seat = (row.players as unknown as { userId: string; seat: number }[]).find(
        (p) => p.userId === userId,
      )?.seat;
      if (seat === undefined) continue;
      if (games.length >= limit) return { games, complete: false };
      const outcome = row.outcome as StoredOutcome | null;
      games.push({
        gameId: row.gameId,
        status: row.status,
        startedAt: row.createdAt.toISOString(),
        endedAt: row.endedAt?.toISOString() ?? null,
        seat,
        outcome: outcome
          ? {
              won: outcome.winnerSeats?.includes(seat) ?? false,
              score: outcome.scores?.[String(seat)] ?? null,
              reason: outcome.reason ?? "",
            }
          : null,
      });
    }
    if (rows.length < PAGE) return { games, complete: true };
    cursor = rows.at(-1)?.id;
  }
}

export async function buildAccountExport(
  prisma: PrismaClient,
  userId: string,
  currentSessionId: string,
  options: { gameLimit?: number } = {},
): Promise<AccountExport> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      name: true,
      createdAt: true,
      updatedAt: true,
      lastActiveAt: true,
      accounts: { where: { providerId: "credential" }, select: { updatedAt: true } },
      legalAcceptances: {
        orderBy: { acceptedAt: "asc" },
        take: 100,
        select: {
          termsVersion: true,
          adultDeclared: true,
          privacyNoticeVersion: true,
          kvkkNoticeVersion: true,
          locale: true,
          context: true,
          acceptedAt: true,
        },
      },
      membership: { select: { seat: true, joinedAt: true, room: { select: { name: true, gameId: true } } } },
      sessions: {
        orderBy: { createdAt: "desc" },
        take: SESSION_LIMIT + 1,
        select: { id: true, createdAt: true, updatedAt: true, expiresAt: true, ipAddress: true, userAgent: true },
      },
      ownedRooms: {
        orderBy: { createdAt: "desc" },
        take: ROOM_LIMIT + 1,
        select: { name: true, gameId: true, visibility: true, createdAt: true, closedAt: true },
      },
    },
  });
  const { games, complete } = await ownGames(prisma, userId, options.gameLimit ?? EXPORT_GAME_LIMIT);
  games.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return AccountExportSchema.parse({
    version: 1,
    exportedAt: new Date().toISOString(),
    complete: complete && user.sessions.length <= SESSION_LIMIT && user.ownedRooms.length <= ROOM_LIMIT,
    contact: PRIVACY_CONTACT,
    profile: {
      id: user.id,
      username: user.username ?? "",
      displayName: user.name,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      lastActiveAt: user.lastActiveAt.toISOString(),
      passwordChangedAt: user.accounts[0]?.updatedAt.toISOString() ?? null,
    },
    legalAcceptances: user.legalAcceptances.map((a) => ({
      termsVersion: a.termsVersion,
      adultDeclared: a.adultDeclared,
      privacyNoticeVersion: a.privacyNoticeVersion,
      kvkkNoticeVersion: a.kvkkNoticeVersion,
      locale: a.locale,
      context: a.context,
      acceptedAt: a.acceptedAt.toISOString(),
    })),
    currentSeat: user.membership
      ? {
          roomName: user.membership.room.name,
          gameId: user.membership.room.gameId,
          seat: user.membership.seat,
          joinedAt: user.membership.joinedAt.toISOString(),
        }
      : null,
    sessions: user.sessions.slice(0, SESSION_LIMIT).map((s) => ({
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      current: s.id === currentSessionId,
    })),
    ownedRooms: user.ownedRooms.slice(0, ROOM_LIMIT).map((r) => ({
      name: r.name,
      gameId: r.gameId,
      visibility: r.visibility,
      createdAt: r.createdAt.toISOString(),
      closedAt: r.closedAt?.toISOString() ?? null,
    })),
    games,
  });
}
