import type { SessionListItem } from "@magdurlar/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { describeAccountError } from "@/lib/account-errors.ts";
import { api } from "@/lib/api.ts";
import { useSignOut } from "@/lib/sign-out.ts";
import { accountStrings as t } from "@/lib/strings/account.ts";
import { describeDevice } from "@/lib/user-agent.ts";

const when = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const SESSIONS_KEY = ["me", "sessions"] as const;

export function SessionsPanel() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const list = useQuery({ queryKey: SESSIONS_KEY, queryFn: api.sessions, staleTime: 0 });
  const done = () => {
    setMessage({ tone: "success", text: t.sessions.revoked });
    void queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
  };
  const failed = (e: unknown) => setMessage({ tone: "error", text: describeAccountError(e) });
  const revoke = useMutation({ mutationFn: api.revokeSession, onSuccess: done, onError: failed });
  const others = useMutation({ mutationFn: api.revokeOtherSessions, onSuccess: done, onError: failed });
  const signOut = useSignOut();
  const sessions = [...(list.data?.sessions ?? [])].sort((a, b) => Number(b.current) - Number(a.current));
  const hasOthers = sessions.some((s) => !s.current);

  return (
    <Panel aria-labelledby="oturum-baslik">
      <PanelTitle id="oturum-baslik">{t.sessions.title}</PanelTitle>
      <p className="mt-1 text-sm text-muted">{t.sessions.help}</p>
      {list.isPending ? <Spinner /> : null}
      {list.isError ? <Notice tone="error">{describeAccountError(list.error)}</Notice> : null}
      <ul className="mt-4 flex flex-col divide-y divide-line">
        {sessions.map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            busy={revoke.isPending && revoke.variables === session.id}
            onRevoke={() => revoke.mutate(session.id)}
          />
        ))}
      </ul>
      {list.isSuccess && !hasOthers ? <p className="mt-2 text-sm text-muted">{t.sessions.onlyThis}</p> : null}
      {message ? (
        <Notice tone={message.tone} className="mt-4">
          {message.text}
        </Notice>
      ) : null}
      {signOut.error ? (
        <Notice tone="error" className="mt-4">
          {signOut.error}
        </Notice>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="secondary" disabled={!hasOthers} busy={others.isPending} onClick={() => others.mutate()}>
          {t.sessions.revokeOthers}
        </Button>
        <Button variant="ghost" busy={signOut.pending} onClick={signOut.run}>
          {t.sessions.signOut}
        </Button>
      </div>
    </Panel>
  );
}

function SessionRow({ session, busy, onRevoke }: { session: SessionListItem; busy: boolean; onRevoke: () => void }) {
  const device = describeDevice(session.userAgent, {
    device: t.sessions.unknownDevice,
    browser: t.sessions.unknownBrowser,
  });
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-medium text-fg">
          {device}
          {session.current ? <Badge>{t.sessions.current}</Badge> : null}
        </p>
        <p className="text-muted">{t.sessions.signedIn(when.format(new Date(session.createdAt)))}</p>
        <p className="text-muted">{t.sessions.refreshed(when.format(new Date(session.lastRefreshedAt)))}</p>
        {session.ipAddress ? <p className="break-all text-muted">{t.sessions.ip(session.ipAddress)}</p> : null}
      </div>
      {session.current ? null : (
        <Button
          variant="secondary"
          size="md"
          busy={busy}
          onClick={onRevoke}
          aria-label={t.sessions.revokeLabel(device)}
        >
          {t.sessions.revoke}
        </Button>
      )}
    </li>
  );
}
