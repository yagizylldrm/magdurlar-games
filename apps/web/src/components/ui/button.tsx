import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "@/lib/cn.ts";

/** Controls are weight 500. md and lg meet the 44 px touch target; sm is for dense desktop areas only. */
export const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-[background-color,color,border-color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-canvas hover:bg-accent-hover",
        secondary: "border border-edge bg-surface text-fg hover:bg-table",
        ghost: "text-secondary hover:bg-table hover:text-fg",
        link: "h-auto min-h-0 px-0 text-accent underline decoration-accent-dim underline-offset-4 hover:text-accent-hover",
        danger: "border border-danger/60 text-danger hover:bg-danger/15",
      },
      size: {
        sm: "h-9 px-3 text-sm",
        md: "h-11 px-4 text-sm",
        lg: "h-12 px-6 text-base",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  ref?: Ref<HTMLButtonElement>;
  busy?: boolean;
}

export function Button({ className, variant, size, busy = false, disabled, children, type, ...props }: ButtonProps) {
  return (
    <button
      type={type === "submit" || type === "reset" ? type : "button"}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {children}
    </button>
  );
}
