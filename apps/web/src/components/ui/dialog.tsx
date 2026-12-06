import { type ReactNode, useEffect, useId, useRef } from "react";
import { cn } from "@/lib/cn.ts";
import { Button } from "./button.tsx";
import { CloseIcon } from "./icons.tsx";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** "sheet" docks to the bottom edge on narrow screens and centres from sm up. */
  variant?: "dialog" | "sheet";
  className?: string;
}

/**
 * Modal built on the native <dialog>: focus trap, Escape, inert background and top-layer stacking come from the
 * browser. Backdrop clicks close it. The title labels the dialog.
 */
export function Dialog({ open, onClose, title, description, children, variant = "dialog", className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // Move focus to the first control of the form (not the close button) so typing can start at once.
      el.querySelector<HTMLElement>("[data-autofocus], input:not([type=hidden]), select, textarea")?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto max-h-[calc(100dvh-1rem)] w-[min(32rem,calc(100vw-2rem))] max-w-none overflow-y-auto overscroll-contain rounded-lg bg-surface p-0 text-fg shadow-2xl shadow-black/50 backdrop:bg-canvas/80",
        variant === "sheet" &&
          "max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)]",
        className,
      )}
    >
      {variant === "sheet" ? (
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-edge sm:hidden" aria-hidden="true" />
      ) : null}
      <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-2">
        <div>
          <h2 id={titleId} className="text-lg">
            {title}
          </h2>
          {description ? (
            <p id={descId} className="mt-1 text-sm text-secondary">
              {description}
            </p>
          ) : null}
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Kapat" className="-mt-1 -mr-2 shrink-0">
          <CloseIcon />
        </Button>
      </div>
      <div className="px-5 pt-2 pb-5">{open ? children : null}</div>
    </dialog>
  );
}
