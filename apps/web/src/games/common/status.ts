import { msg } from "../../i18n/index.ts";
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
  const t = msg().room.status;
  // A completed or aborted game keeps its last position; never repeat that position's instruction.
  if (!env.live) return base.kind === "finished" ? base : { kind: "finished", text: t.over };
  if (!env.connected) {
    return {
      kind: "offline",
      text: t.offline,
      detail: t.offlineDetail,
    };
  }
  if (env.sending) return { kind: "sending", text: t.sending, detail: base.text };
  if (base.kind === "confirm") return base;
  const seat = env.activeSeat;
  if (seat !== null && seat !== env.me && !env.online(seat)) {
    return {
      kind: "peerOffline",
      text: t.peerOffline(env.nameOf(seat)),
      detail: base.text,
    };
  }
  if (env.transition === "completed" && base.kind === "opponent") {
    return { ...base, kind: "completed", text: t.turnCompleted(base.text) };
  }
  return base;
}
