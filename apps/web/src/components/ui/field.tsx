import { type InputHTMLAttributes, type ReactNode, useId } from "react";
import { cn } from "@/lib/cn.ts";

export const inputClass =
  "h-10 w-full rounded-md border border-line bg-felt-950 px-3 text-cream-50 placeholder:text-cream-500 aria-invalid:border-danger-500 disabled:opacity-60";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

/** Labelled input with hint and error wired up through aria-describedby. */
export function Field({ label, hint, error, className, ...props }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-cream-100">
        {label}
      </label>
      <input
        id={id}
        className={cn(inputClass, className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        {...props}
      />
      {hint ? (
        <p id={hintId} className="text-xs text-cream-500">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-danger-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
