/**
 * Every production game definition. Each game package exports `registration`; a game becomes available
 * as soon as its package registers a definition, without editing this file again.
 */
import { registration as batak } from "@magdurlar/game-batak";
import { registration as dama } from "@magdurlar/game-dama";
import type { AnyGameDefinition } from "@magdurlar/game-engine";
import { registration as okey } from "@magdurlar/game-okey";
import { registration as pisti } from "@magdurlar/game-pisti";
import { registration as satranc } from "@magdurlar/game-satranc";
import { registration as tavla } from "@magdurlar/game-tavla";

export const PRODUCTION_GAME_PACKAGES = { pisti, satranc, tavla, dama, okey, batak } as const;

export const productionGames: readonly AnyGameDefinition[] = Object.values(PRODUCTION_GAME_PACKAGES).flat();
