import { PISTI_TARGET_SCORES, type PistiConfigInput, type PistiTargetScore } from "@magdurlar/shared/games/pisti";
import { useId } from "react";
import { inputClass } from "@/components/ui/field.tsx";
import type { OptionsProps } from "../common/types.ts";

function isTarget(value: unknown): value is PistiTargetScore {
  return PISTI_TARGET_SCORES.includes(value as PistiTargetScore);
}

/** Pişti room options: target score, and partners for four players. Emits only schema keys. */
export default function PistiOptions({ capacity, value, onChange, disabled }: OptionsProps) {
  const id = useId();
  const targetScore = isTarget(value.targetScore) ? value.targetScore : 101;
  const partners = typeof value.partners === "boolean" ? value.partners : true;

  const emit = (next: PistiConfigInput) => {
    const out: PistiConfigInput = { targetScore: next.targetScore ?? targetScore };
    if (capacity === 4) out.partners = next.partners ?? partners;
    onChange({ ...out });
  };

  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled} data-testid="pisti-options">
      <legend className="text-sm font-medium text-cream-100">Pişti ayarları</legend>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-target`} className="text-sm text-cream-100">
          Bitiş puanı
        </label>
        <select
          id={`${id}-target`}
          className={inputClass}
          value={targetScore}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (isTarget(n)) emit({ targetScore: n });
          }}
        >
          {PISTI_TARGET_SCORES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {capacity === 4 ? (
        <label className="flex items-center gap-2 text-sm text-cream-100">
          <input
            type="checkbox"
            className="size-4 accent-brass-400"
            checked={partners}
            onChange={(e) => emit({ partners: e.target.checked })}
          />
          Eşli oyna (karşılıklı oturanlar ortak)
        </label>
      ) : (
        <p className="text-xs text-cream-500">Pişti 2 veya 4 kişiyle oynanır.</p>
      )}
    </fieldset>
  );
}
