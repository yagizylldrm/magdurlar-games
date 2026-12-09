import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { AlertIcon, ErrorIcon, InfoIcon, SuccessIcon } from "./icons.tsx";

const ICON = { info: InfoIcon, error: ErrorIcon, success: SuccessIcon, warning: AlertIcon } as const;

/** Inline message: tinted fill, no border, and always an icon so the tone never rests on colour alone. Errors use role="alert". */
export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "error" | "success" | "warning";
  children: ReactNode;
  className?: string;
}) {
  const Icon = ICON[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-md px-4 py-3 text-sm",
        tone === "error" && "bg-danger/12 text-danger",
        tone === "success" && "bg-success/12 text-success",
        tone === "warning" && "bg-warning/12 text-warning",
        tone === "info" && "bg-table text-fg",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div role="status" className="flex items-center gap-3 text-secondary">
      <span
        className="size-4 animate-spin rounded-full border-2 border-muted border-t-transparent"
        aria-hidden="true"
      />
      <span>{label ?? t.app.loading}…</span>
    </div>
  );
}
