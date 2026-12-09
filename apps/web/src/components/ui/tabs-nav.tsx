import { NavLink } from "react-router";
import { useT } from "@/i18n/index.ts";
import { cn } from "@/lib/cn.ts";
import { GamesIcon, LobbyIcon, ProfileIcon } from "./icons.tsx";

export const NAV_ITEMS = [
  { to: "/lobi", key: "lobby", icon: LobbyIcon },
  { to: "/oyunlar", key: "games", icon: GamesIcon },
  { to: "/profil", key: "profile", icon: ProfileIcon },
] as const;

/** Desktop navigation: text links with an underline marking the current page (plus aria-current). */
export function TopNav({ className }: { className?: string }) {
  const t = useT();
  return (
    <nav aria-label={t.app.nav.main} className={cn("flex items-center gap-1", className)}>
      {NAV_ITEMS.map(({ to, key }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            cn(
              "relative rounded-md px-3 py-2 text-sm font-medium hover:text-fg",
              isActive
                ? "text-fg after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent"
                : "text-muted",
            )
          }
        >
          {t.app.nav[key]}
        </NavLink>
      ))}
    </nav>
  );
}

/** Mobile bottom navigation: icon + label, 56 px tall, safe-area aware. The active tab is filled and underlined. */
export function BottomNav({ className }: { className?: string }) {
  const t = useT();
  return (
    <nav
      aria-label={t.app.nav.main}
      className={cn("grid grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]", className)}
    >
      {NAV_ITEMS.map(({ to, key, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            cn(
              "flex h-14 flex-col items-center justify-center gap-1 text-xs font-medium",
              isActive ? "text-accent" : "text-muted",
            )
          }
        >
          <Icon className="size-6" />
          {t.app.nav[key]}
        </NavLink>
      ))}
    </nav>
  );
}
