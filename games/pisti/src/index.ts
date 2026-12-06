/**
 * Pişti (pisti). Server-only game rules for 2 players, or 4 players as partners or individuals.
 * Rules and variant decisions: docs/games/pisti.md.
 */
import type { AnyGameDefinition } from "@magdurlar/game-engine";
import { pistiGame } from "./rules.ts";

export * from "./rules.ts";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const PISTI_MARKER = "__MAGDURLAR_GAME_PISTI__";

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [pistiGame as unknown as AnyGameDefinition];
