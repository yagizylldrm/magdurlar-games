import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { BoardProps } from "./common/types.ts";

type LazyBoard = LazyExoticComponent<ComponentType<BoardProps>>;

const pisti = lazy(() => import("./pisti/board.tsx"));
const satranc = lazy(() => import("./satranc/board.tsx"));
const tavla = lazy(() => import("./tavla/board.tsx"));
const dama = lazy(() => import("./dama/board.tsx"));
const okey = lazy(() => import("./okey/board.tsx"));
const batak = lazy(() => import("./batak/board.tsx"));

/**
 * Game board per catalog id. Each board is a lazy chunk; one module may serve several ids
 * (Okey and 101 Okey, İhaleli and Eşli Batak) and branches on `message.gameId`.
 */
const BOARDS: Readonly<Record<string, LazyBoard>> = {
  pisti,
  satranc,
  tavla,
  dama,
  okey,
  "okey-101": okey,
  "ihaleli-batak": batak,
  "esli-batak": batak,
};

export function boardFor(gameId: string): LazyBoard | null {
  return Object.hasOwn(BOARDS, gameId) ? (BOARDS[gameId] ?? null) : null;
}
