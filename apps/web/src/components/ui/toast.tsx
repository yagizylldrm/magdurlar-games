import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { Button } from "./button.tsx";
import { CloseIcon } from "./icons.tsx";
import { StatusLabel, type Tone } from "./status.tsx";

interface ToastItem {
  id: number;
  tone: Tone;
  text: string;
}

const ToastContext = createContext<((tone: Tone, text: string) => void) | null>(null);

/** Minimal toast host. Messages persist until dismissed or for 6 s; errors are announced assertively. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((cur) => cur.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (tone: Tone, text: string) => {
      const id = Date.now() + Math.random();
      setItems((cur) => [...cur.slice(-2), { id, tone, text }]);
      setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === "danger" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-lg bg-table px-4 py-2 shadow-xl shadow-black/40",
            )}
          >
            <StatusLabel tone={item.tone} className="text-fg [&>svg]:text-current">
              <span className="font-normal">{item.text}</span>
            </StatusLabel>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t.app.close}
              onClick={() => dismiss(item.id)}
              className="-mr-2 size-9"
            >
              <CloseIcon />
            </Button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (tone: Tone, text: string) => void {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast needs a ToastProvider");
  return ctx;
}
