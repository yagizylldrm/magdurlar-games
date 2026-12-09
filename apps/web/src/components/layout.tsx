import { LogOut } from "lucide-react";
import { Link, Outlet } from "react-router";
import { useMe } from "@/lib/auth.ts";
import { cn } from "@/lib/cn.ts";
import { useSignOut } from "@/lib/sign-out.ts";
import { type ConnectionStatus, useSocket } from "@/lib/socket.tsx";
import { accountStrings } from "@/lib/strings/account.ts";
import { Brand } from "./brand.tsx";
import { TermsBanner } from "./legal/terms-banner.tsx";
import { ShellProvider, useImmersiveState } from "./shell-context.tsx";
import { Avatar } from "./ui/avatar.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import { Notice } from "./ui/notice.tsx";
import { BottomNav, TopNav } from "./ui/tabs-nav.tsx";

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
      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-6 text-xs text-muted sm:px-6">
        <span>Mağdurlar Games</span>
        <nav aria-label="Yasal metinler" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <Link to="/yasal" className="rounded-sm underline underline-offset-4 hover:text-fg">
            Yasal metinler
          </Link>
          <Link to="/yasal/gizlilik" className="rounded-sm underline underline-offset-4 hover:text-fg">
            Gizlilik
          </Link>
          <Link to="/yasal/kosullar" className="rounded-sm underline underline-offset-4 hover:text-fg">
            Koşullar
          </Link>
          <Link to="/veri-talepleri" className="rounded-sm underline underline-offset-4 hover:text-fg">
            {accountStrings.contact.link}
          </Link>
          <Link
            to="/en/legal"
            lang="en"
            hrefLang="en"
            className="rounded-sm underline underline-offset-4 hover:text-fg"
          >
            English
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

/** Shell for signed-in pages. Rendered inside RequireAuth + SocketProvider. */
export function AppLayout() {
  return (
    <ShellProvider>
      <AppShell />
    </ShellProvider>
  );
}

function AppShell() {
  const me = useMe();
  const { status, reconnect } = useSocket();
  const immersive = useImmersiveState();
  const signOut = useSignOut();
  const name = me.data?.displayName ?? "";

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <Brand />
          <TopNav className="hidden sm:flex" />
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <ConnectionDot />
            <Avatar name={name || "?"} size="sm" />
            <span className="hidden max-w-40 truncate text-sm text-secondary md:inline">{name}</span>
            <Button variant="ghost" size="sm" onClick={signOut.run} busy={signOut.pending}>
              <LogOut aria-hidden="true" />
              <span className="max-sm:sr-only">Çıkış</span>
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
