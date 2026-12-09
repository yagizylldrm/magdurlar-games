import type { PrismaClient } from "@magdurlar/database";
import type { TavlaView } from "@magdurlar/shared/games/tavla";
import type { GameTable } from "../helpers/game-flow.ts";

const TABLES = [
  "legal_acceptance",
  "user",
  "session",
  "account",
  "verification",
  "room",
  "room_member",
  "game_session",
  "game_event",
];
const EXTRA = ["account_deletion", "legal_hold"];

/** Every application row as text, in a stable order: used to prove "nothing changed" and "no trace left". */
export async function dumpDatabase(prisma: PrismaClient): Promise<Record<string, string[]>> {
  const dump: Record<string, string[]> = {};
  for (const table of [...TABLES, ...EXTRA]) {
    const rows = await prisma.$queryRawUnsafe<{ row: string }[]>(
      `SELECT row_to_json(t)::text AS row FROM "${table}" t ORDER BY 1`,
    );
    dump[table] = rows.map((r) => r.row);
  }
  return dump;
}

export const ALL_GAMES: readonly { gameId: string; players: number }[] = [
  { gameId: "pisti", players: 2 },
  { gameId: "satranc", players: 2 },
  { gameId: "tavla", players: 2 },
  { gameId: "dama", players: 2 },
  { gameId: "okey", players: 4 },
  { gameId: "okey-101", players: 4 },
  { gameId: "ihaleli-batak", players: 4 },
  { gameId: "esli-batak", players: 4 },
];

/** Play until the player on turn has one unconfirmed step. */
export async function draftOneStep(t: GameTable<TavlaView>): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const view = t.seats[0]?.latest?.view as TavlaView;
    if (view.phase === "opening") {
      const [a, b] = view.openingRolls;
      await t.actOk(a !== null && b === null ? 1 : 0, { type: "roll" });
      continue;
    }
    if (view.phase === "roll") {
      await t.actOk(view.turn, { type: "roll" });
      continue;
    }
    const step = t.seats[view.turn]?.latest?.view.legalSteps[0];
    if (!step) throw new Error("no legal step");
    await t.actOk(view.turn, { type: "move", ...step });
    return;
  }
  throw new Error("never reached a move");
}
