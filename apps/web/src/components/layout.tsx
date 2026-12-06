import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { api } from "@/lib/api.ts";
import { ME_KEY, useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { AppError, describeError } from "@/lib/errors.ts";
import { type ConnectionStatus, useSocket } from "@/lib/socket.tsx";
import { Brand } from "./brand.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import { Notice } from "./ui/notice.tsx";

function SkipLink() {
  return (
    <a
      href="#ana-icerik"
      className="sr-only rounded-md bg-accent px-4 py-2 text-canvas focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50"
    >
      İçeriğe atla
    </a>
  );
}

function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-b border-line bg-canvas">{header}</header>
      <main id="ana-icerik" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
      <footer className="border-t border-line px-4 py-6 text-center text-xs text-muted">
        Mağdurlar Oyun · açık kaynak, kendi sunucumuzda
      </footer>
    </div>
  );
}

/** Shell for public pages (landing, sign-in, sign-up). */
export function PublicLayout() {
  const me = useMe();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Brand />
        <nav aria-label="Hesap" className="flex items-center gap-1">
          {me.data ? (
            <Link to="/lobi" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Lobiye git
            </Link>
          ) : (
            <>
              <Link to="/giris" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Giriş yap
              </Link>
              <Link to="/kayit" className={buttonVariants({ size: "sm" })}>
                Kayıt ol
              </Link>
            </>
          )}
        </nav>
      </header>
      <main id="ana-icerik" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <Outlet />
      </main>
      <footer className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-6 text-xs text-muted sm:px-6">
        <span>Mağdurlar Games</span>
        <a
          href="https://github.com/yagizylldrm/magdurlar-games"
          rel="noreferrer noopener"
          className="rounded-sm underline underline-offset-4 hover:text-fg"
        >
          GitHub
        </a>
      </footer>
    </div>
  );
}

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "Bağlanıyor",
  connected: "Bağlı",
  reconnecting: "Yeniden bağlanıyor",
  offline: "Bağlantı yok",
};

function ConnectionDot() {
  const { status } = useSocket();
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted" title={STATUS_TEXT[status]}>
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          status === "connected" && "bg-success",
          (status === "connecting" || status === "reconnecting") && "animate-pulse bg-accent",
          status === "offline" && "bg-danger",
        )}
      />
      <span className="sr-only sm:not-sr-only">{STATUS_TEXT[status]}</span>
    </span>
  );
}

const NAV = [
  { to: "/lobi", label: "Lobi" },
  { to: "/oyunlar", label: "Oyunlar" },
  { to: "/profil", label: "Profil" },
];

/** Shell for signed-in pages. Rendered inside RequireAuth + SocketProvider. */
export function AppLayout() {
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { status, reconnect } = useSocket();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const signedOut = () => {
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, null);
    void navigate("/", { replace: true });
  };
  const logout = useMutation({
    mutationFn: api.logout,
    onMutate: () => setLogoutError(null),
    onSuccess: signedOut,
    onError: (error) => {
      // Already signed out on the server: same outcome as success. Otherwise keep the session and say so.
      if (error instanceof AppError && error.status === 401) signedOut();
      else setLogoutError(`Çıkış yapılamadı: ${describeError(error)}`);
    },
  });

  return (
    <Frame
      header={
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Brand />
          <nav
            aria-label="Ana menü"
            className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto"
          >
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "rounded-md px-3 py-2 text-sm font-medium",
                    isActive ? "bg-table text-fg" : "text-secondary hover:text-fg",
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <ConnectionDot />
            <span className="hidden max-w-40 truncate text-sm text-secondary sm:inline">{me.data?.displayName}</span>
            <Button variant="ghost" size="sm" onClick={() => logout.mutate()} busy={logout.isPending}>
              <LogOut aria-hidden="true" />
              Çıkış
            </Button>
          </div>
        </div>
      }
    >
      {status === "reconnecting" || status === "offline" ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-warning"
        >
          <span>
            {status === "reconnecting"
              ? "Sunucuyla bağlantı koptu. Yeniden bağlanılıyor; koltuğunuz korunuyor."
              : "Sunucu bağlantısı kapalı."}
          </span>
          {status === "offline" ? (
            <Button size="sm" variant="secondary" onClick={reconnect}>
              Yeniden bağlan
            </Button>
          ) : null}
        </div>
      ) : null}
      {logoutError ? (
        <Notice tone="error" className="mb-6">
          {logoutError}
        </Notice>
      ) : null}
      <Outlet />
    </Frame>
  );
}
