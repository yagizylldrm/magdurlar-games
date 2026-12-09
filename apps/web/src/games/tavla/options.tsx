import { TAVLA_DEFAULT_MATCH_POINTS, TAVLA_MATCH_POINTS, type TavlaMatchPoints } from "@magdurlar/shared/games/tavla";
import { useId } from "react";
import { selectClass } from "@/components/ui/field.tsx";
import { useT } from "@/i18n/index.ts";
import type { OptionsProps } from "../common/types.ts";

function current(value: Record<string, unknown>): TavlaMatchPoints {
  const v = value.matchPoints;
  return TAVLA_MATCH_POINTS.find((m) => m === v) ?? TAVLA_DEFAULT_MATCH_POINTS;
}

/** Tavla room options: match length. Emits only `matchPoints`, the single key the server schema accepts. */
export default function TavlaOptions({ value, onChange, disabled }: OptionsProps) {
  const t = useT().tavla.options;
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t.label}
      </label>
      <select
        id={id}
        className={selectClass}
        value={current(value)}
        disabled={disabled}
        onChange={(e) => {
          const picked = TAVLA_MATCH_POINTS.find((m) => m === Number(e.target.value));
          if (picked !== undefined) onChange({ matchPoints: picked });
        }}
        data-testid="tavla-match-points"
      >
        {TAVLA_MATCH_POINTS.map((m) => (
          <option key={m} value={m}>
            {t.option(m)}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted">{t.help}</p>
    </div>
  );
}
