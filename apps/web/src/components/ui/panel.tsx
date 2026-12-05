import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn.ts";

export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-lg border border-line bg-felt-800 p-5 sm:p-6", className)} {...props} />;
}

export function PanelTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("font-display text-xl text-cream-50", className)} {...props} />;
}
