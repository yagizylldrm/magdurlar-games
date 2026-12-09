import { OKEY_STARTING_POINTS, OKEY101_HANDS } from "@magdurlar/shared/games/okey";
import { useId } from "react";
import { Checkbox, selectClass } from "@/components/ui/field.tsx";
import { useT } from "@/i18n/index.ts";
import type { OptionsProps } from "../common/types.ts";

const DEFAULT_STARTING_POINTS = 20;
const DEFAULT_HANDS = 5;

function pick<T extends number>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((n) => n === value) ?? fallback;
}

/** Okey: starting points. 101 Okey: pairs mode and number of hands. Emits only those keys. */
export default function OkeyOptions({ gameId, value, onChange, disabled }: OptionsProps) {
  const t = useT().okey.options;
  const id = useId();
  if (gameId === "okey") {
    const startingPoints = pick(OKEY_STARTING_POINTS, value.startingPoints, DEFAULT_STARTING_POINTS);
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-points`} className="text-sm font-medium text-fg">
          {t.startingPoints}
        </label>
        <select
          id={`${id}-points`}
          className={selectClass}
          value={startingPoints}
          disabled={disabled}
          onChange={(e) => onChange({ startingPoints: Number(e.target.value) })}
        >
          {OKEY_STARTING_POINTS.map((n) => (
            <option key={n} value={n}>
              {t.pointsOption(n)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (gameId === "okey-101") {
    const pairs = value.pairs === true;
    const hands = pick(OKEY101_HANDS, value.hands, DEFAULT_HANDS);
    return (
      <div className="flex flex-col gap-4">
        <Checkbox
          checked={pairs}
          disabled={disabled}
          onChange={(e) => onChange({ pairs: e.target.checked, hands })}
          label={t.pairs}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-hands`} className="text-sm font-medium text-fg">
            {t.hands}
          </label>
          <select
            id={`${id}-hands`}
            className={selectClass}
            value={hands}
            disabled={disabled}
            onChange={(e) => onChange({ pairs, hands: Number(e.target.value) })}
          >
            {OKEY101_HANDS.map((n) => (
              <option key={n} value={n}>
                {t.handsOption(n)}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }
  return null;
}
