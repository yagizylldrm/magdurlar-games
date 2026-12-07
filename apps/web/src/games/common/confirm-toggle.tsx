import { Checkbox } from "@/components/ui/field.tsx";
import { prefsStore, usePrefs } from "@/lib/prefs.ts";

/** In-game switch for the "confirm moves" preference (also in Profil → Oyun tercihleri). */
export function ConfirmToggle() {
  const { confirmMoves } = usePrefs();
  return (
    <Checkbox
      label="Hamleyi göndermeden önce onayla"
      checked={confirmMoves}
      data-testid="confirm-moves"
      onChange={(e) => prefsStore.set({ confirmMoves: e.target.checked })}
    />
  );
}
