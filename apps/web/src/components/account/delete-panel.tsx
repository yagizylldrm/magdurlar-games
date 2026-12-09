import type { DeletionPreview } from "@magdurlar/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { type Messages, useT } from "@/i18n/index.ts";
import { describeAccountError } from "@/lib/account-errors.ts";
import { api } from "@/lib/api.ts";
import { ME_KEY } from "@/lib/auth.ts";
import { useSocket } from "@/lib/socket.tsx";

export function DeletePanel({ username }: { username: string }) {
  const { account: t } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Panel aria-labelledby="silme-baslik" className="border-danger/40">
      <PanelTitle id="silme-baslik">{t.remove.title}</PanelTitle>
      <p className="mt-1 text-sm text-muted">{t.remove.help}</p>
      <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>
        {t.remove.open}
      </Button>
      {/* The dialog stays open while the request runs, so its outcome is always shown. */}
      <Dialog open={open} onClose={() => !busy && setOpen(false)} title={t.remove.dialogTitle}>
        <DeleteForm username={username} onBusy={setBusy} onCancel={() => setOpen(false)} />
      </Dialog>
    </Panel>
  );
}

function roomEffect(t: Messages["account"], room: NonNullable<DeletionPreview["room"]>): string {
  if (room.inGame) return t.remove.inGame(room.name);
  if (room.otherPlayers === 0) return t.remove.waitingAlone(room.name);
  return room.isOwner ? t.remove.waitingOwner(room.name) : t.remove.waitingMember(room.name);
}

function DeleteForm(props: { username: string; onBusy: (busy: boolean) => void; onCancel: () => void }) {
  const { account: t } = useT();
  const { socket, reconnect } = useSocket();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const preview = useQuery({
    queryKey: ["me", "deletion-preview"],
    queryFn: api.deletionPreview,
    staleTime: 0,
    gcTime: 0,
  });
  const remove = useMutation({
    mutationFn: api.deleteAccount,
    // Our own "session ended" notice must not overtake the answer to this request.
    onMutate: () => {
      props.onBusy(true);
      socket.disconnect();
    },
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
      void navigate("/giris?neden=silindi", { replace: true });
    },
    onError: (e) => {
      props.onBusy(false);
      setError(describeAccountError(e));
      reconnect();
      void queryClient.invalidateQueries({ queryKey: ME_KEY, exact: true });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!password || confirmation.trim().toLowerCase() !== props.username) return setError(t.remove.mismatch);
    remove.mutate({ password, confirmation });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <ul className="list-disc space-y-1 pl-5 text-sm text-secondary">
        {t.remove.effects.map((effect) => (
          <li key={effect}>{effect}</li>
        ))}
      </ul>
      {preview.isPending ? <Spinner /> : null}
      {preview.isError ? <Notice tone="warning">{t.remove.previewFailed}</Notice> : null}
      {preview.data?.room ? <Notice tone="warning">{roomEffect(t, preview.data.room)}</Notice> : null}
      <Field
        label={t.remove.confirmLabel(props.username)}
        name="confirmation"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
      />
      <Field
        label={t.password}
        name="password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" disabled={remove.isPending} onClick={props.onCancel}>
          {t.remove.cancel}
        </Button>
        {/* Not clickable until what happens to the current table is on screen. */}
        <Button type="submit" variant="danger" busy={remove.isPending} disabled={preview.isPending}>
          {t.remove.submit}
        </Button>
      </div>
    </form>
  );
}
