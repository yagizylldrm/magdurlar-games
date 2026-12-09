import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { Button } from "./button.tsx";
import { ErrorIcon } from "./icons.tsx";

/** Empty state: one sentence of fact, one of direction, one action. No decoration. */
export function EmptyState({
  title,
  children,
  action,
  art,
  className,
}: {
  title: string;
  art?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-2 py-8", className)}>
      {art ? <div className="mb-2 w-40 max-w-full">{art}</div> : null}
      <h3 className="text-base">{title}</h3>
      {children ? <p className="max-w-prose text-sm text-secondary">{children}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  children,
  onRetry,
}: {
  title?: string;
  children?: ReactNode;
  onRetry?: () => void;
}) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-start gap-2 py-8">
      <h3 className="flex items-center gap-2 text-base text-danger">
        <ErrorIcon className="size-5" />
        {title ?? t.app.somethingWrong}
      </h3>
      {children ? <p className="max-w-prose text-sm text-secondary">{children}</p> : null}
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-2">
          {t.app.retry}
        </Button>
      ) : null}
    </div>
  );
}

/** Loading placeholder with the shape of the content it stands in for. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("rounded-md bg-table motion-safe:animate-pulse", className)} />;
}
