import { useEffect } from "react";
import { useT } from "@/i18n/index.ts";

/** Sets the document title in the current language; it follows a language switch. */
export function usePageTitle(title: string): void {
  const t = useT();
  useEffect(() => {
    document.title = `${title} · ${t.app.siteName}`;
  }, [title, t]);
}
