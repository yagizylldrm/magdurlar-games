import { Checkbox } from "@/components/ui/field.tsx";
import { useT } from "@/i18n/index.ts";
import { prefsStore, usePrefs } from "@/lib/prefs.ts";

/** In-game switch for the "confirm moves" preference (also in Profil → Oyun tercihleri). */
export function ConfirmToggle() {
  const t = useT().room;
  const { confirmMoves } = usePrefs();
  return (
    <Checkbox
      label={t.confirmMoves}
      checked={confirmMoves}
      data-testid="confirm-moves"
      onChange={(e) => prefsStore.set({ confirmMoves: e.target.checked })}
    />
  );
}
