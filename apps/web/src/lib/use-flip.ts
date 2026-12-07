import { type RefObject, useLayoutEffect, useRef } from "react";
import { useMotion } from "./prefs.ts";

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * Smooth rearrangement (FLIP): children marked `data-flip="<key>"` glide from their previous position to
 * the new one when `order` (a string of the keys in display order) changes. Pure presentation: the DOM
 * is already in its final state, so input and focus are never blocked, and a resize alone never animates.
 */
export function useFlip(ref: RefObject<HTMLElement | null>, order: string): void {
  const motion = useMotion();
  const last = useRef<{ order: string; rects: Map<string, DOMRect> } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const els = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    const rects = new Map(els.map((el) => [el.dataset.flip ?? "", el.getBoundingClientRect()]));
    const before = last.current;
    last.current = { order, rects };
    if (!motion || !before || before.order === order || typeof els[0]?.animate !== "function") return;
    for (const el of els) {
      const old = before.rects.get(el.dataset.flip ?? "");
      const now = rects.get(el.dataset.flip ?? "");
      if (!old || !now) continue;
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 180,
        easing: EASE,
      });
    }
  });
}

/**
 * Slides the piece now standing on `to` from the square `from` (board cells carry `data-square`). Runs
 * once per confirmed move (`token`); the piece is already in place, so the move is never delayed.
 */
export function useSlide(
  root: RefObject<HTMLElement | null>,
  token: number | null,
  from: string | null,
  to: string | null,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: one slide per confirmed move
  useLayoutEffect(() => {
    if (token === null || !from || !to || !root.current) return;
    const dest = root.current.querySelector<HTMLElement>(`[data-square="${to}"]`);
    const origin = root.current.querySelector<HTMLElement>(`[data-square="${from}"]`);
    const piece = dest?.querySelector<HTMLElement | SVGElement>(":scope > :not(.absolute)");
    if (!dest || !origin || !piece || typeof piece.animate !== "function") return;
    const a = origin.getBoundingClientRect();
    const b = dest.getBoundingClientRect();
    dest.style.zIndex = "30";
    const run = piece.animate(
      [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }],
      {
        duration: 200,
        easing: EASE,
      },
    );
    const done = () => {
      dest.style.zIndex = "";
    };
    run.onfinish = done;
    run.oncancel = done;
    return () => run.cancel();
  }, [token]);
}
