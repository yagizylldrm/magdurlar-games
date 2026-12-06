export type GameCategory = "tile" | "board" | "card";

export interface GameCatalogEntry {
  id: string;
  /** Turkish display name. */
  name: string;
  /** Short Turkish description. */
  description: string;
  category: GameCategory;
  minPlayers: number;
  maxPlayers: number;
  /** Allowed room capacities when not every count between min and max is playable (Pişti: 2 or 4). */
  seatCounts?: readonly number[];
  teams: boolean;
}

/** Room capacities a game can actually be played with. */
export function allowedCapacities(game: Pick<GameCatalogEntry, "minPlayers" | "maxPlayers" | "seatCounts">): number[] {
  return Array.from({ length: game.maxPlayers - game.minPlayers + 1 }, (_, i) => game.minPlayers + i).filter(
    (n) => !game.seatCounts || game.seatCounts.includes(n),
  );
}

/** The eight planned production games. Availability is decided by the server registry. */
export const GAME_CATALOG: readonly GameCatalogEntry[] = [
  {
    id: "okey-101",
    name: "101 Okey",
    description: "Perlerle 101 açma yarışı; eşli ya da tekli oynanır.",
    category: "tile",
    minPlayers: 4,
    maxPlayers: 4,
    teams: true,
  },
  {
    id: "okey",
    name: "Okey",
    description: "Klasik okey: taşları diz, ilk eli bitiren kazanır.",
    category: "tile",
    minPlayers: 4,
    maxPlayers: 4,
    teams: false,
  },
  {
    id: "tavla",
    name: "Tavla",
    description: "Zar at, pullarını topla, rakibini mars et.",
    category: "board",
    minPlayers: 2,
    maxPlayers: 2,
    teams: false,
  },
  {
    id: "dama",
    name: "Türk Daması",
    description: "Düz hamle, zorunlu alma, dama çıkınca güç senin.",
    category: "board",
    minPlayers: 2,
    maxPlayers: 2,
    teams: false,
  },
  {
    id: "satranc",
    name: "Satranç",
    description: "Klasik satranç, iki oyunculu strateji.",
    category: "board",
    minPlayers: 2,
    maxPlayers: 2,
    teams: false,
  },
  {
    id: "ihaleli-batak",
    name: "İhaleli Batak",
    description: "İhaleyi al, kozu seç, sözünü tut.",
    category: "card",
    minPlayers: 4,
    maxPlayers: 4,
    teams: false,
  },
  {
    id: "esli-batak",
    name: "Eşli Batak",
    description: "Karşındakiyle ortak, el sayısı ortak hedef.",
    category: "card",
    minPlayers: 4,
    maxPlayers: 4,
    teams: true,
  },
  {
    id: "pisti",
    name: "Pişti",
    description: "Yerdeki kartı al, pişti yap, puanı topla.",
    category: "card",
    minPlayers: 2,
    maxPlayers: 4,
    seatCounts: [2, 4],
    teams: true,
  },
];

/** Catalog entry plus server-computed availability, as returned by GET /api/games. */
export interface GameListItem extends GameCatalogEntry {
  available: boolean;
  /** True for test-only games (never present in production). */
  testOnly: boolean;
}
