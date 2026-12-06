import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, useId } from "react";
import { cn } from "@/lib/cn.ts";
import { AlertIcon, CheckIcon } from "./icons.tsx";

export const inputClass =
  "h-11 w-full rounded-md border border-edge bg-canvas px-3 text-fg placeholder:text-subtle aria-invalid:border-danger disabled:opacity-60";

/** Native select with a drawn chevron (appearance-none removes the OS arrow, so the control keeps its native behaviour). */
export const selectClass = cn(
  inputClass,
  "appearance-none bg-[length:1rem] bg-[right_0.75rem_center] bg-no-repeat pr-9",
  "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23a3b1c4' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3.500 6 4.500 4.500L12.500 6'/%3E%3C/svg%3E\")]",
);

interface ShellProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (aria: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}

/** Label, hint and error wiring shared by Field and SelectField. Errors carry an icon and role="alert". */
function Shell({ label, hint, error, children }: ShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint ? (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <AlertIcon className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

/** Labelled input with hint and error wired up through aria-describedby. */
export function Field({ label, hint, error, className, ...props }: FieldProps) {
  return (
    <Shell label={label} hint={hint} error={error}>
      {(aria) => <input className={cn(inputClass, className)} {...aria} {...props} />}
    </Shell>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

export function SelectField({ label, hint, error, className, children, ...props }: SelectFieldProps) {
  return (
    <Shell label={label} hint={hint} error={error}>
      {(aria) => (
        <select className={cn(selectClass, className)} {...aria} {...props}>
          {children}
        </select>
      )}
    </Shell>
  );
}

interface ChoiceProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> {
  label: ReactNode;
  help?: ReactNode;
}

/** Checkbox: native input, drawn box. A tick (not just a fill) marks the checked state. */
export function Checkbox({ label, help, className, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        "group flex min-h-11 cursor-pointer items-start gap-3 py-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
        className,
      )}
    >
      <span className="relative mt-0.5 size-5 shrink-0">
        <input
          type="checkbox"
          className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
          {...props}
        />
        <span
          aria-hidden="true"
          className="grid size-5 place-items-center rounded-[4px] border border-edge bg-canvas text-canvas peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100"
        >
          <CheckIcon className="size-3.5" strokeWidth={3.2} />
        </span>
      </span>
      <span className="flex flex-col">
        <span className="text-sm text-fg">{label}</span>
        {help ? <span className="text-xs text-muted">{help}</span> : null}
      </span>
    </label>
  );
}

/** Radio: native input, drawn ring with a centre dot. Group radios inside a fieldset with a legend. */
export function Radio({ label, help, className, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        "group flex min-h-11 cursor-pointer items-start gap-3 py-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
        className,
      )}
    >
      <span className="relative mt-0.5 size-5 shrink-0">
        <input type="radio" className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0" {...props} />
        <span
          aria-hidden="true"
          className="grid size-5 place-items-center rounded-full border border-edge bg-canvas peer-checked:border-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent [&>span]:scale-0 peer-checked:[&>span]:scale-100"
        >
          <span className="size-2.5 rounded-full bg-accent transition-transform duration-100" />
        </span>
      </span>
      <span className="flex flex-col">
        <span className="text-sm text-fg">{label}</span>
        {help ? <span className="text-xs text-muted">{help}</span> : null}
      </span>
    </label>
  );
}
