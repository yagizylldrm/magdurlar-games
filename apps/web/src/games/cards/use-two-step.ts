import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 639px), (pointer: coarse) and (max-width: 1024px)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True on phones and touch tablets, where a card is first selected and then confirmed (no mis-taps). */
export function useTwoStep(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
