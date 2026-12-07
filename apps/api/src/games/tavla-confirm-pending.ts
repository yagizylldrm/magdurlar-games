/**
 * Rollback helper (docs/DEPLOYMENT.md). The release before transactional turns cannot advance a Tavla turn
 * that is complete but not yet confirmed, so this commits those turns. Incomplete turns keep their board (the
 * older rules can continue them) but lose their draft: the older release would carry it along untouched, and
 * a later position could match it again and make committed moves undoable. Run with the API stopped:
 *   bun apps/api/src/games/tavla-confirm-pending.ts
 */
import { createPrismaClient, type Prisma, type PrismaClient } from "@magdurlar/database";
import type { AnyGameDefinition, Rng } from "@magdurlar/game-engine";
import { tavlaGame } from "@magdurlar/game-tavla";
import { finishRoomGame, lockRoomById } from "../lobby/room-service.ts";

const noRng = (): never => {
  throw new Error("confirming a turn must not use randomness");
};
const NO_RNG: Rng = { kind: "seeded", int: noRng, shuffle: noRng };
const CONFIRM = { type: "confirm" } as const;

/** Returns the ids of the sessions whose pending turn was confirmed. */
export async function confirmPendingTavlaTurns(prisma: PrismaClient, game: typeof tavlaGame): Promise<string[]> {
  const def = game as unknown as AnyGameDefinition;
  const sessions = await prisma.gameSession.findMany({
    where: { gameId: def.id, status: "ACTIVE" },
    select: { id: true, roomId: true },
  });
  const confirmed: string[] = [];
  for (const { id, roomId } of sessions) {
    const done = await prisma.$transaction(async (tx) => {
      await lockRoomById(tx, roomId);
      const session = await tx.gameSession.findUnique({ where: { id } });
      if (session?.status !== "ACTIVE") return false;
      const state = structuredClone(session.state) as unknown as Parameters<typeof game.validate>[0];
      if (state.phase !== "move") return false;
      const seat = state.turn;
      if (!def.validate(state, seat, CONFIRM).ok) {
        if (!state.draft) return false;
        await tx.gameSession.update({
          where: { id },
          data: {
            version: session.version + 1,
            state: { ...state, draft: null } as unknown as Prisma.InputJsonValue,
          },
        });
        await tx.gameEvent.create({
          data: { gameSessionId: id, version: session.version + 1, type: "system_draft_cleared", payload: { seat } },
        });
        return false;
      }
      const result = def.apply(state, seat, CONFIRM, { rng: NO_RNG });
      const outcome = def.outcome(result.state);
      const version = session.version + 1;
      await tx.gameSession.update({
        where: { id },
        data: {
          version,
          state: result.state as Prisma.InputJsonValue,
          ...(outcome
            ? { status: "COMPLETED", outcome: outcome as unknown as Prisma.InputJsonValue, endedAt: new Date() }
            : {}),
        },
      });
      await tx.gameEvent.create({
        data: {
          gameSessionId: id,
          version,
          type: "system_confirm",
          payload: { seat, events: result.events } as unknown as Prisma.InputJsonValue,
        },
      });
      if (outcome) await finishRoomGame(tx, roomId);
      return true;
    });
    if (done) confirmed.push(id);
  }
  return confirmed;
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const prisma = createPrismaClient(url);
  try {
    const confirmed = await confirmPendingTavlaTurns(prisma, tavlaGame);
    console.log(`confirmed ${confirmed.length} pending Tavla turn(s)`);
  } finally {
    await prisma.$disconnect();
  }
}
