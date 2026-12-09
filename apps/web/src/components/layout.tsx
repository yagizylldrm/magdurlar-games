import { LogOut } from "lucide-react";
import { Link, Outlet } from "react-router";
import { useLocale, useT } from "@/i18n/index.ts";
import { LEGAL_INDEX, legalPath } from "@/legal/paths.ts";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { useSignOut } from "@/lib/sign-out.ts";
import { type ConnectionStatus, useSocket } from "@/lib/socket.tsx";
import { Brand } from "./brand.tsx";
import { LanguageSwitch } from "./language-switch.tsx";
import { TermsBanner } from "./legal/terms-banner.tsx";
import { ShellProvider, useImmersiveState } from "./shell-context.tsx";
import { Avatar } from "./ui/avatar.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import { Notice } from "./ui/notice.tsx";
import { BottomNav, TopNav } from "./ui/tabs-nav.tsx";

function SkipLink() {
  const t = useT();
  return (
    <a
      href="#ana-icerik"
      className="sr-only rounded-md bg-accent px-4 py-2 text-canvas focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50"
    >
      {t.app.skipLink}
    </a>
  );
}

/** Shell for public pages (landing, sign-in, sign-up). */
export function PublicLayout() {
  const t = useT();
  const locale = useLocale();
  const me = useMe();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        <Brand />
        <div className="flex items-center gap-1 sm:gap-2">
          <LanguageSwitch />
          <nav aria-label={t.app.nav.account} className="flex items-center gap-1">
            {me.data ? (
              <Link to="/lobi" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                {t.app.header.goToLobby}
              </Link>
            ) : (
              <>
                <Link to="/giris" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  {t.app.header.signIn}
                </Link>
                <Link to="/kayit" className={buttonVariants({ size: "sm" })}>
                  {t.app.header.signUp}
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="ana-icerik" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <Outlet />
      </main>
      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-6 text-xs text-muted sm:px-6">
        <span>Mağdurlar Games</span>
        <nav aria-label={t.app.footer.legalNav} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <Link to={LEGAL_INDEX[locale]} className="rounded-sm underline underline-offset-4 hover:text-fg">
            {t.app.footer.legal}
          </Link>
          <Link to={legalPath("privacy", locale)} className="rounded-sm underline underline-offset-4 hover:text-fg">
            {t.app.footer.privacy}
          </Link>
          <Link to={legalPath("terms", locale)} className="rounded-sm underline underline-offset-4 hover:text-fg">
            {t.app.footer.terms}
          </Link>
          <Link to={legalPath("requests", locale)} className="rounded-sm underline underline-offset-4 hover:text-fg">
            {t.app.footer.requests}
          </Link>
          <Link to="/nasil-oynanir" className="rounded-sm underline underline-offset-4 hover:text-fg">
            {t.app.landing.howTo}
          </Link>
        </nav>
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

function ConnectionDot() {
  const t = useT();
  const { status } = useSocket();
  const STATUS_TEXT: Record<ConnectionStatus, string> = {
    connecting: t.app.connection.connecting,
    connected: t.app.connection.connected,
    reconnecting: t.app.connection.reconnecting,
    offline: t.app.connection.offline,
  };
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

/** Shell for signed-in pages. Rendered inside RequireAuth + SocketProvider. */
export function AppLayout() {
  return (
    <ShellProvider>
      <AppShell />
    </ShellProvider>
  );
}

function AppShell() {
  const t = useT();
  const me = useMe();
  const { status, reconnect } = useSocket();
  const immersive = useImmersiveState();
  const signOut = useSignOut();
  const name = me.data?.displayName ?? "";

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:gap-6 sm:px-6">
          <Brand />
          <TopNav className="hidden sm:flex" />
          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            <LanguageSwitch />
            <ConnectionDot />
            <Avatar name={name || "?"} size="sm" />
            <span className="hidden max-w-40 truncate text-sm text-secondary lg:inline">{name}</span>
            <Button variant="ghost" size="sm" onClick={signOut.run} busy={signOut.pending}>
              <LogOut aria-hidden="true" />
              <span className="max-sm:sr-only">{t.app.header.signOut}</span>
            </Button>
          </div>
        </div>
      </header>
      {immersive ? null : <TermsBanner />}
      <main
        id="ana-icerik"
        tabIndex={-1}
        className={cn(
          "mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8",
          !immersive && "pb-[calc(5rem+env(safe-area-inset-bottom))] sm:pb-8",
        )}
      >
        {status === "reconnecting" || status === "offline" ? (
          <Notice tone="warning" className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{status === "reconnecting" ? t.app.connection.lostReconnecting : t.app.connection.closed}</span>
              {status === "offline" ? (
                <Button size="sm" variant="secondary" onClick={reconnect}>
                  {t.app.connection.reconnect}
                </Button>
              ) : null}
            </div>
          </Notice>
        ) : null}
        {signOut.error ? (
          <Notice tone="error" className="mb-6">
            {signOut.error}
          </Notice>
        ) : null}
        <Outlet />
      </main>
      {immersive ? null : <BottomNav className="fixed inset-x-0 bottom-0 z-20 sm:hidden" />}
    </div>
  );
}
