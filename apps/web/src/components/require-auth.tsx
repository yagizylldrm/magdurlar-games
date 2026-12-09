import { Navigate, Outlet, useLocation } from "react-router";
import { useT } from "@/i18n/index.ts";
import { useMe } from "@/lib/auth.ts";
import { describeError } from "@/lib/errors.ts";
import { SocketProvider } from "@/lib/socket.tsx";
import { Button } from "./ui/button.tsx";
import { Notice, Spinner } from "./ui/notice.tsx";

/** Gate for signed-in routes: resolves the session, then opens the realtime connection. */
export function RequireAuth() {
  const t = useT();
  const me = useMe();
  const location = useLocation();

  if (me.isPending) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner label={t.app.checkingSession} />
      </div>
    );
  }
  if (me.isError) {
    return (
      <div className="mx-auto grid min-h-dvh max-w-md place-content-center gap-4 px-4">
        <Notice tone="error">{describeError(me.error)}</Notice>
        <Button variant="secondary" onClick={() => void me.refetch()}>
          {t.app.retry}
        </Button>
      </div>
    );
  }
  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/giris?sonra=${next}`} replace />;
  }
  // Keyed by user: a different account in this tab always gets a fresh connection and fresh page state.
  return (
    <SocketProvider key={me.data.id}>
      <Outlet />
    </SocketProvider>
  );
}
