import type { ReactNode } from "react";
import { cn } from "@/lib/cn.ts";
import { AlertIcon, ErrorIcon, InfoIcon, SuccessIcon } from "./icons.tsx";

export type Tone = "info" | "success" | "warning" | "danger";

const TONE = {
  info: { text: "text-accent", icon: InfoIcon },
  success: { text: "text-success", icon: SuccessIcon },
  warning: { text: "text-warning", icon: AlertIcon },
  danger: { text: "text-danger", icon: ErrorIcon },
} as const;

/** Status as icon + word + colour; the shape and the text carry the meaning, the colour only reinforces it. */
export function StatusLabel({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const { text, icon: Icon } = TONE[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", text, className)}>
      <Icon className="size-4 shrink-0" />
      {children}
    </span>
  );
}

/** A presence dot is never alone: it always sits next to its words (e.g. "çevrim içi"). */
export function PresenceDot({ online, label }: { online: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span
        aria-hidden="true"
        className={cn("size-2 rounded-full", online ? "bg-success" : "border border-muted bg-transparent")}
      />
      {label}
    </span>
  );
}
