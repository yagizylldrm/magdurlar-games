import type { ReactNode } from "react";
import { cn } from "@/lib/cn.ts";

/** Inline message. Errors use role="alert" so screen readers announce them immediately. */
export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "error" | "success";
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        tone === "error" && "border-danger/50 bg-danger/10 text-danger",
        tone === "success" && "border-success/50 bg-success/10 text-success",
        tone === "info" && "border-line bg-table text-fg",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Spinner({ label = "Yükleniyor" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-secondary">
      <span
        className="size-4 animate-spin rounded-full border-2 border-muted border-t-transparent"
        aria-hidden="true"
      />
      <span>{label}…</span>
    </div>
  );
}
