import type { PrismaClient } from "@magdurlar/database";

const TABLES = ["user", "session", "account", "verification", "room", "room_member", "game_session", "game_event"];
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
