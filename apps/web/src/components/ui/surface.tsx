import type { ReactNode } from "react";
import { cn } from "@/lib/cn.ts";

/** Flat surface: a lighter fill, no border. Use for one level of grouping; never nest a Surface in a Surface. */
export function Surface({
  children,
  className,
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "aside";
}) {
  return <Tag className={cn("rounded-lg bg-surface p-5", className)}>{children}</Tag>;
}
