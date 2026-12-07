import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

interface ShellState {
  /** True while a game table is on screen: the mobile bottom navigation steps out of the way. */
  immersive: boolean;
  setImmersive: (value: boolean) => void;
}

const ShellContext = createContext<ShellState | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [immersive, setImmersive] = useState(false);
  const value = useMemo(() => ({ immersive, setImmersive }), [immersive]);
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useImmersiveState(): boolean {
  return useContext(ShellContext)?.immersive ?? false;
}

/** Declares that the current page is an active game table. Resets when the page unmounts. */
export function useImmersive(active: boolean): void {
  const ctx = useContext(ShellContext);
  const set = ctx?.setImmersive;
  useEffect(() => {
    if (!set) return;
    set(active);
    return () => set(false);
  }, [active, set]);
}
