import { BATAK_DEFAULT_HANDS, BATAK_HAND_OPTIONS } from "@magdurlar/shared/games/batak";
import { useId } from "react";
import { selectClass } from "@/components/ui/field.tsx";
import { useT } from "@/i18n/index.ts";
import type { OptionsProps } from "../common/types.ts";

/** Room options for İhaleli and Eşli Batak: how many hands the game lasts. Emits only `hands`. */
export default function BatakOptions({ value, onChange, disabled }: OptionsProps) {
  const t = useT().batak.options;
  const id = useId();
  const current = BATAK_HAND_OPTIONS.find((n) => n === value.hands) ?? BATAK_DEFAULT_HANDS;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t.hands}
      </label>
      <select
        id={id}
        className={selectClass}
        value={current}
        disabled={disabled}
        onChange={(e) => onChange({ hands: Number(e.target.value) })}
      >
        {BATAK_HAND_OPTIONS.map((n) => (
          <option key={n} value={n}>
            {t.option(n)}
          </option>
        ))}
      </select>
    </div>
  );
}
