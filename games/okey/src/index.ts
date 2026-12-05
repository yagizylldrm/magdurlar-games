/**
 * Okey ve 101 Okey (okey, okey-101). Server-only game rules; implemented by Phase 2 track E
 * (see docs/phase2/tracks). Until then the package registers nothing, so the catalog shows it as unavailable.
 */
import type { AnyGameDefinition } from "@magdurlar/game-engine";

/** Marker used by infrastructure/scripts/check-engine-leak.ts. Do not remove. */
export const OKEY_MARKER = "__MAGDURLAR_GAME_OKEY__";

/** Production definitions of this package, picked up by apps/api/src/games/production-games.ts. */
export const registration: readonly AnyGameDefinition[] = [];
