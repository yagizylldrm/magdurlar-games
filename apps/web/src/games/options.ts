import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { OptionsProps } from "./common/types.ts";

type LazyOptions = LazyExoticComponent<ComponentType<OptionsProps>>;

const pisti = lazy(() => import("./pisti/options.tsx"));
const satranc = lazy(() => import("./satranc/options.tsx"));
const tavla = lazy(() => import("./tavla/options.tsx"));
const dama = lazy(() => import("./dama/options.tsx"));
const okey = lazy(() => import("./okey/options.tsx"));
const batak = lazy(() => import("./batak/options.tsx"));

/**
 * Room-creation options per catalog id (lazy chunks); one module may serve several ids
 * (Okey and 101 Okey, İhaleli and Eşli Batak) and branches on `gameId`.
 */
const OPTIONSS: Readonly<Record<string, LazyOptions>> = {
  pisti,
  satranc,
  tavla,
  dama,
  okey,
  "okey-101": okey,
  "ihaleli-batak": batak,
  "esli-batak": batak,
};

export function optionsFor(gameId: string): LazyOptions | null {
  return Object.hasOwn(OPTIONSS, gameId) ? (OPTIONSS[gameId] ?? null) : null;
}
