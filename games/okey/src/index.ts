/**
 * Okey ve 101 Okey (okey, okey-101). Server-only game rules: pure functions over JSON state.
 */
import type { AnyGameDefinition } from "@magdurlar/game-engine";
import { okeyGame } from "./okey.ts";
import { okey101Game } from "./okey101.ts";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const OKEY_MARKER = "__MAGDURLAR_GAME_OKEY__";

export { cloneJson, dealTiles, without } from "./common.ts";
export {
  classifyFinish,
  FINISH_LOSS,
  OkeyActionSchema,
  type OkeyConfig,
  OkeyConfigSchema,
  type OkeyState,
  okeyGame,
} from "./okey.ts";
export {
  isPlayable,
  Okey101ActionSchema,
  type Okey101Config,
  Okey101ConfigSchema,
  type Okey101State,
  okey101Game,
  perform,
  shapeOf,
  type TableMeld,
  UNOPENED_PENALTY,
} from "./okey101.ts";
export { findMeldPartition, findOkeyFinish, findSevenPairs, leastUsefulTile, tileUsefulness } from "./solver.ts";

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [
  okeyGame as unknown as AnyGameDefinition,
  okey101Game as unknown as AnyGameDefinition,
];
