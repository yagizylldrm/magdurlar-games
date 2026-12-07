import { useState } from "react";

/**
 * Runs `reset` during render whenever `stamp` changes, so an unsent choice never survives (even for one frame)
 * into a new version, session or connection state.
 */
export function useResetOn(stamp: string, reset: () => void): void {
  const [seen, setSeen] = useState(stamp);
  if (seen !== stamp) {
    setSeen(stamp);
    reset();
  }
}
