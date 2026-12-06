import { type ReactNode, useId, useState } from "react";
import { ChevronIcon } from "@/components/ui/icons.tsx";
import { cn } from "@/lib/cn.ts";
import { progressPercent } from "@/lib/game-ui.ts";

/** Secondary information (score tables, move history) that stays out of the way until asked for. */
export function ScorePanel({
  title,
  summary,
  children,
  defaultOpen = false,
  className,
}: {
  title: string;
  /** Always visible next to the title, e.g. "Sen 87 · Rakip 64". */
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={cn("rounded-lg bg-surface", className)} data-testid="score-panel">
      <h3 className="text-base">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-2 text-left"
        >
          <span className="min-w-0">
            <span className="block truncate">{title}</span>
            {summary ? <span className="block text-sm font-normal text-secondary tabular-nums">{summary}</span> : null}
          </span>
          <ChevronIcon className={cn("size-5 shrink-0 text-muted transition-transform", open && "rotate-180")} />
        </button>
      </h3>
      <div id={id} hidden={!open} className="px-4 pb-4">
        {children}
      </div>
    </section>
  );
}

/** Progress toward a target (score to win, hands played): a labelled bar with the numbers written out. */
export function ProgressMeter({
  value,
  max,
  label,
  className,
}: {
  value: number;
  max: number;
  label: string;
  className?: string;
}) {
  const pct = progressPercent(value, max);
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-baseline justify-between gap-3 text-xs text-secondary">
        <span>{label}</span>
        <span className="tabular-nums">
          {value}/{max}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(max, Math.max(0, value))}
        className="h-1.5 overflow-hidden rounded-full bg-table"
      >
        <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
