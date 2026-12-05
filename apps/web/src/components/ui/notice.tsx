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
        tone === "error" && "border-danger-500/50 bg-danger-500/10 text-danger-300",
        tone === "success" && "border-ok-500/50 bg-ok-500/10 text-ok-300",
        tone === "info" && "border-line bg-felt-700 text-cream-100",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Spinner({ label = "Yükleniyor" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-cream-300">
      <span
        className="size-4 animate-spin rounded-full border-2 border-cream-500 border-t-transparent"
        aria-hidden="true"
      />
      <span>{label}…</span>
    </div>
  );
}
