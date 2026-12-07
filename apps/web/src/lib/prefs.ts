import { useSyncExternalStore } from "react";

/** Gameplay preferences. Local to the device (localStorage); nothing is sent to the server. */
export interface Prefs {
  soundEnabled: boolean;
  /** 0–1. */
  volume: number;
  /** Play a short chime when it becomes the viewer's turn. */
  turnSound: boolean;
  /** "system" follows prefers-reduced-motion; "on" always animates; "off" disables nonessential motion. */
  motion: "system" | "on" | "off";
  vibration: boolean;
  /** Chess and Dama: preview a move and send it only after "Gönder". */
  confirmMoves: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  soundEnabled: true,
  volume: 0.6,
  turnSound: true,
  motion: "system",
  vibration: false,
  confirmMoves: false,
};
export const PREFS_KEY = "mg.prefs.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Parses stored JSON defensively: unknown keys and wrong types fall back to the defaults. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return { ...DEFAULT_PREFS };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PREFS };
  }
  if (typeof data !== "object" || data === null) return { ...DEFAULT_PREFS };
  const d = data as Record<string, unknown>;
  const bool = (key: keyof Prefs, fallback: boolean) => (typeof d[key] === "boolean" ? (d[key] as boolean) : fallback);
  const volume =
    typeof d.volume === "number" && Number.isFinite(d.volume)
      ? Math.min(1, Math.max(0, d.volume))
      : DEFAULT_PREFS.volume;
  const motion = d.motion === "on" || d.motion === "off" || d.motion === "system" ? d.motion : DEFAULT_PREFS.motion;
  return {
    soundEnabled: bool("soundEnabled", DEFAULT_PREFS.soundEnabled),
    volume,
    turnSound: bool("turnSound", DEFAULT_PREFS.turnSound),
    motion,
    vibration: bool("vibration", DEFAULT_PREFS.vibration),
    confirmMoves: bool("confirmMoves", DEFAULT_PREFS.confirmMoves),
  };
}

/** Whether nonessential animation may run, given the preference and the system setting. */
export function motionAllowed(prefs: Pick<Prefs, "motion">, systemReduced: boolean): boolean {
  if (prefs.motion === "off") return false;
  if (prefs.motion === "on") return true;
  return !systemReduced;
}

export function createPrefsStore(storage: StorageLike | null) {
  let current = (() => {
    try {
      return parsePrefs(storage?.getItem(PREFS_KEY) ?? null);
    } catch {
      return { ...DEFAULT_PREFS };
    }
  })();
  const listeners = new Set<() => void>();
  return {
    get: (): Prefs => current,
    set(patch: Partial<Prefs>): void {
      current = parsePrefs(JSON.stringify({ ...current, ...patch }));
      try {
        storage?.setItem(PREFS_KEY, JSON.stringify(current));
      } catch {
        // Private mode or a full quota: the preference still applies for this session.
      }
      for (const l of listeners) l();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const prefsStore = createPrefsStore(browserStorage());

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefsStore.subscribe, prefsStore.get, () => DEFAULT_PREFS);
}

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void): () => void {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True when nonessential animation may run (preference and system setting combined). */
export function useMotion(): boolean {
  const prefs = usePrefs();
  const systemReduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  return motionAllowed(prefs, systemReduced);
}

// The in-app motion preference is a data attribute on <html> so plain CSS can honour it everywhere.
if (typeof document !== "undefined") {
  const apply = () => {
    document.documentElement.dataset.motion = prefsStore.get().motion;
  };
  apply();
  prefsStore.subscribe(apply);
}
