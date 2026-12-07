import type { TurnTransition } from "../../lib/game-events.ts";

/**
 * The one status vocabulary of every board. Each game describes its own phase (`kind` mine, opponent, confirm or
 * finished); `overlayStatus` adds what is common to all: connection, sending, an absent player, a finished turn.
 */
export type StatusKind =
  | "mine"
  | "opponent"
  | "confirm"
  | "sending"
  | "completed"
  | "offline"
  | "peerOffline"
  | "finished";

export interface StatusLine {
  kind: StatusKind;
  text: string;
  detail?: string | null;
}

export interface StatusEnv {
  me: number | null;
  /** The game is still running. */
  live: boolean;
  /** An action of this browser is in flight. */
  sending: boolean;
  /** This browser's socket is live and synced. */
  connected: boolean;
  activeSeat: number | null;
  online(seat: number): boolean;
  nameOf(seat: number): string;
  transition: TurnTransition;
}

export function overlayStatus(base: StatusLine, env: StatusEnv): StatusLine {
  // A completed or aborted game keeps its last position; never repeat that position's instruction.
  if (!env.live) return base.kind === "finished" ? base : { kind: "finished", text: "Oyun bitti" };
  if (!env.connected) {
    return {
      kind: "offline",
      text: "Bağlantı koptu — yeniden bağlanılıyor",
      detail: "Bağlantı gelene kadar hamle gönderilemez.",
    };
  }
  if (env.sending) return { kind: "sending", text: "Gönderiliyor…", detail: base.text };
  if (base.kind === "confirm") return base;
  const seat = env.activeSeat;
  if (seat !== null && seat !== env.me && !env.online(seat)) {
    return {
      kind: "peerOffline",
      text: `${env.nameOf(seat)} bağlantısı koptu — dönmesi bekleniyor`,
      detail: base.text,
    };
  }
  if (env.transition === "completed" && base.kind === "opponent") {
    return { ...base, kind: "completed", text: `Turun tamamlandı — ${base.text}` };
  }
  return base;
}
