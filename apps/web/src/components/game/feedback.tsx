import type { GameStateMessage } from "@magdurlar/shared";
import { Volume2, VolumeX } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { audio } from "@/lib/audio.ts";
import { deriveGameEvents, type GameEvent, soundFor } from "@/lib/game-events.ts";
import { prefsStore, useMotion, usePrefs } from "@/lib/prefs.ts";

/** How long a batch of events stays visible to the board (longest effect is about 700 ms). */
const BATCH_MS = 900;

interface Batch {
  token: number;
  events: readonly GameEvent[];
}
const FeedbackContext = createContext<{ batch: Batch; motion: boolean; reject: () => void }>({
  batch: { token: 0, events: [] },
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
  const prev = useRef<GameStateMessage | null>(null);
  const timers = useRef<number[]>([]);
  const counter = useRef(0);

  // Browsers only allow audio after a gesture: unlock on the first one, then stop listening.
  useEffect(() => {
    const unlock = () => {
      audio.unlock();
      if (audio.ready) off();
    };
    const off = () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      off();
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
    const events = deriveGameEvents(before, message, mySeat);
    if (events.length === 0) return;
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

  const value = useMemo(() => ({ batch, motion, reject: () => audio.play("error") }), [batch, motion]);
  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>;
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
  const { soundEnabled } = usePrefs();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={!soundEnabled}
      aria-label={soundEnabled ? "Sesi kapat" : "Sesi aç"}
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
