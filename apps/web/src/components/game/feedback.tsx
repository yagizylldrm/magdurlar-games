import type { GameStateMessage } from "@magdurlar/shared";
import { Volume2, VolumeX } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/index.ts";
import { audio } from "@/lib/audio.ts";
import {
  deriveGameEvents,
  type GameEvent,
  isCleanTransition,
  soundFor,
  type TurnTransition,
  turnTransition,
} from "@/lib/game-events.ts";
import { isSynced } from "@/lib/game-session.ts";
import { prefsStore, useMotion, usePrefs } from "@/lib/prefs.ts";
import { useSlide } from "@/lib/use-flip.ts";

/** How long a batch of events stays visible to the board (longest effect is about 700 ms). */
const BATCH_MS = 900;

interface Batch {
  token: number;
  events: readonly GameEvent[];
}
/** What the latest live step did. Unlike a batch it does not expire: it holds until the next version. */
interface Confirmed {
  key: string;
  events: readonly GameEvent[];
  transition: TurnTransition;
}
const NOTHING: Confirmed = { key: "", events: [], transition: null };
const keyOf = (m: GameStateMessage) => `${m.gameSessionId}:${m.version}`;

const FeedbackContext = createContext<{ batch: Batch; confirmed: Confirmed; motion: boolean; reject: () => void }>({
  batch: { token: 0, events: [] },
  confirmed: NOTHING,
  motion: false,
  reject: () => {},
});

function vibrate(pattern: number | number[]): void {
  if (!prefsStore.get().vibration) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Unsupported or blocked: vibration is optional.
  }
}

/**
 * Turns confirmed state transitions into effects. Only a clean +1 version of the same session produces
 * events (see deriveGameEvents), so the first snapshot, reconnect syncs and duplicates never replay
 * sounds or animations. Effects are presentation only: nothing here sends or delays an action.
 */
export function FeedbackProvider({
  message,
  mySeat,
  actionError,
  children,
}: {
  message: GameStateMessage | null;
  mySeat: number | null;
  /** Latest rejected-action text; a new value plays the error cue. */
  actionError: string | null;
  children: ReactNode;
}) {
  const motion = useMotion();
  const [batch, setBatch] = useState<Batch>({ token: 0, events: [] });
  const [confirmed, setConfirmed] = useState<Confirmed>(NOTHING);
  const prev = useRef<GameStateMessage | null>(null);
  const timers = useRef<number[]>([]);
  const counter = useRef(0);

  // Browsers only allow audio after a gesture: unlock on the first one, then stop listening.
  useEffect(() => {
    // Touch only grants user activation on release, so listen for pointerup too, and keep listening: a
    // context the browser suspends again is resumed by the next gesture. unlock() is cheap and idempotent.
    const unlock = () => audio.unlock();
    const kinds = ["pointerdown", "pointerup", "keydown"] as const;
    for (const k of kinds) window.addEventListener(k, unlock);
    return () => {
      for (const k of kinds) window.removeEventListener(k, unlock);
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      audio.dispose();
    };
  }, []);

  useEffect(() => {
    if (message === prev.current) return;
    const before = prev.current;
    prev.current = message;
    if (!message) return;
    // A sync reply (reconnect) can skip versions: it only resets the baseline and cancels queued cues.
    if (isSynced(message)) {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      setBatch((b) => (b.events.length > 0 ? { token: b.token, events: [] } : b));
      setConfirmed(NOTHING);
      return;
    }
    const events = deriveGameEvents(before, message, mySeat);
    if (isCleanTransition(before, message)) {
      setConfirmed({ key: keyOf(message), events, transition: turnTransition(before, message, mySeat) });
    }
    if (events.length === 0) {
      // A confirmed but silent transition (a taken-back move) ends the previous effects at once.
      if (isCleanTransition(before, message)) {
        setBatch((b) => (b.events.length > 0 ? { token: b.token, events: [] } : b));
      }
      return;
    }
    const token = ++counter.current;
    setBatch({ token, events });
    timers.current.push(
      window.setTimeout(() => setBatch((b) => (b.token === token ? { token, events: [] } : b)), BATCH_MS),
    );
    const { main, turn } = soundFor(events);
    if (main) audio.play(main);
    if (turn) {
      timers.current.push(window.setTimeout(() => audio.play("turn"), main ? 180 : 0));
      vibrate(40);
    }
    if (events.some((e) => e.type === "end" && e.won === true)) vibrate([40, 60, 40]);
  }, [message, mySeat]);

  const lastError = useRef<string | null>(null);
  useEffect(() => {
    if (actionError && actionError !== lastError.current) {
      audio.play("error");
      vibrate(120);
    }
    lastError.current = actionError;
  }, [actionError]);

  const value = useMemo(
    () => ({ batch, confirmed, motion, reject: () => audio.play("error") }),
    [batch, confirmed, motion],
  );
  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>;
}

/** Facts about the step that produced `message`; empty after a reload or reconnect, so nothing is replayed. */
export function useConfirmedEvents(message: GameStateMessage): Pick<Confirmed, "events" | "transition"> {
  const { confirmed } = useContext(FeedbackContext);
  return confirmed.key === keyOf(message) ? confirmed : NOTHING;
}

/** The newest event of `type` when effects are allowed, with a token that changes per batch (use it as a key to restart a CSS animation). */
export function useFx<T extends GameEvent["type"]>(
  type: T,
): { event: Extract<GameEvent, { type: T }>; token: number } | null {
  const { batch, motion } = useContext(FeedbackContext);
  if (!motion) return null;
  const event = batch.events.find((e): e is Extract<GameEvent, { type: T }> => e.type === type);
  return event ? { event, token: batch.token } : null;
}

/** The first current event whose type is in `types` (and motion is allowed), with the batch token. */
export function useFxAny(types: readonly GameEvent["type"][]): { event: GameEvent; token: number } | null {
  const { batch, motion } = useContext(FeedbackContext);
  if (!motion) return null;
  const event = batch.events.find((e) => types.includes(e.type));
  return event ? { event, token: batch.token } : null;
}

/** The batch token while any confirmed event is current (and motion is allowed), else null. */
export function useFxToken(): number | null {
  const { batch, motion } = useContext(FeedbackContext);
  return motion && batch.events.length > 0 ? batch.token : null;
}

/** Whether nonessential motion is allowed right now. */
export function useFxEnabled(): boolean {
  return useContext(FeedbackContext).motion;
}

/** Convenience: the CSS class to apply while an event of `type` is current. */
export function useFxClass(type: GameEvent["type"], className: string): string | undefined {
  return useFx(type) ? className : undefined;
}

/** Compact mute control for the game header. The state is also in Profil → Oyun tercihleri. */
export function SoundToggle() {
  const t = useT().room.sound;
  const { soundEnabled } = usePrefs();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={!soundEnabled}
      aria-label={soundEnabled ? t.off : t.on}
      data-testid="sound-toggle"
      onClick={() => {
        audio.unlock();
        prefsStore.set({ soundEnabled: !soundEnabled });
      }}
    >
      {soundEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
    </Button>
  );
}

/**
 * Board piece effects, rendered inside the element that holds the squares (cells carry `data-square`):
 * slides the moved piece from its origin, flashes a capture, bumps a promoted or crowned piece and the
 * checked king (`data-check`). `square` maps an event square to its data-square value.
 */
export function PieceEffects({ square = (s: string) => s }: { square?: (s: string) => string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const root = useMemo(
    () => ({
      get current() {
        return marker.current?.parentElement ?? null;
      },
    }),
    [],
  );
  const move = useFx("move");
  const capture = useFx("capture");
  const crown = useFxAny(["promote", "king"]);
  const check = useFx("check");
  const from = move?.event.from ? square(move.event.from) : null;
  const to = move?.event.to ? square(move.event.to) : null;
  useSlide(root, move?.token ?? null, from, to);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one flash per confirmed batch
  useLayoutEffect(() => {
    const parent = root.current;
    if (!parent || !to) return;
    const cell = parent.querySelector<HTMLElement>(`[data-square="${to}"]`);
    const piece = cell?.querySelector<HTMLElement | SVGElement>(":scope > :not(.absolute)");
    const runs: Animation[] = [];
    if (capture && cell?.animate)
      runs.push(
        cell.animate([{ filter: "brightness(1.9)" }, { filter: "none" }], { duration: 320, easing: "ease-out" }),
      );
    if (crown && piece?.animate)
      runs.push(
        piece.animate([{ transform: "scale(1)" }, { transform: "scale(1.4)" }, { transform: "scale(1)" }], {
          duration: 520,
          easing: "ease-out",
        }),
      );
    const king = check ? parent.querySelector<HTMLElement>("[data-check]") : null;
    const kingPiece = king?.querySelector<HTMLElement | SVGElement>(":scope > :not(.absolute)");
    if (kingPiece?.animate)
      runs.push(
        kingPiece.animate([{ transform: "scale(1)" }, { transform: "scale(1.3)" }, { transform: "scale(1)" }], {
          duration: 420,
          easing: "ease-out",
        }),
      );
    return () => {
      for (const r of runs) r.cancel();
    };
  }, [move?.token, capture?.token, crown?.token, check?.token]);
  return <span ref={marker} hidden aria-hidden="true" />;
}
