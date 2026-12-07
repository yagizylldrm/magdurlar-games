import { NavLink } from "react-router";
import { cn } from "@/lib/cn.ts";
import { GamesIcon, LobbyIcon, ProfileIcon } from "./icons.tsx";

export const NAV_ITEMS = [
  { to: "/lobi", label: "Lobi", icon: LobbyIcon },
  { to: "/oyunlar", label: "Oyunlar", icon: GamesIcon },
  { to: "/profil", label: "Profil", icon: ProfileIcon },
] as const;

/** Desktop navigation: text links with an underline marking the current page (plus aria-current). */
export function TopNav({ className }: { className?: string }) {
  return (
    <nav aria-label="Ana gezinme" className={cn("flex items-center gap-1", className)}>
      {NAV_ITEMS.map(({ to, label }) => (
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
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

/** Mobile bottom navigation: icon + label, 56 px tall, safe-area aware. The active tab is filled and underlined. */
export function BottomNav({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Ana gezinme"
      className={cn("grid grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]", className)}
    >
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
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
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
