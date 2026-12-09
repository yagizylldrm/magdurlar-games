import { useLocation, useNavigate } from "react-router";
import { setLocale, useLocale, useT } from "@/i18n/index.ts";
import { LOCALE_NAME, LOCALES, type Locale } from "@/i18n/locale.ts";
import { legalPathIn } from "@/legal/paths.ts";
import { cn } from "@/lib/cn.ts";

/**
 * Compact language selector: one button per language, the current one marked with aria-pressed. Switching
 * changes only the stored preference (and the legal page's address, because those pages are addressed by
 * language); it never reloads the page, reconnects the socket or touches game state.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const t = useT();
  const current = useLocale();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();

  const choose = (next: Locale) => {
    if (next === current) return;
    setLocale(next);
    const legal = legalPathIn(pathname, next);
    if (legal && legal !== pathname) void navigate(`${legal}${search}${hash}`, { replace: true });
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would add a border and legend; a labelled group of pressed-state buttons is the pattern here
    <div
      role="group"
      aria-label={t.app.language.label}
      className={cn("inline-flex items-center rounded-md bg-table p-0.5 text-xs", className)}
    >
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-pressed={locale === current}
          // The name starts with the visible code (WCAG 2.5.3) and carries the language's own name.
          aria-label={`${locale.toUpperCase()} – ${LOCALE_NAME[locale]}`}
          title={LOCALE_NAME[locale]}
          onClick={() => choose(locale)}
          className={cn(
            "min-h-8 min-w-8 rounded px-1.5 max-[420px]:min-w-7 max-[420px]:px-1 font-medium uppercase sm:min-w-9 sm:px-2",
            locale === current ? "bg-accent text-canvas" : "text-secondary hover:text-fg",
          )}
        >
          {locale}
        </button>
      ))}
    </div>
  );
}
