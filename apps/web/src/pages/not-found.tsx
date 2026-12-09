import { Link } from "react-router";
import { EmptyTableArt } from "@/components/art/hero-art.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/index.ts";
import { usePageTitle } from "@/lib/page-title.ts";

export function NotFoundPage() {
  const t = useT();
  usePageTitle(t.app.notFound.title);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-8 text-center">
      <EmptyTableArt className="w-56" />
      <p className="tabular-nums text-sm font-medium text-accent">404</p>
      <h1 className="text-4xl font-black tracking-tight">{t.app.notFound.heading}</h1>
      <p className="text-secondary">{t.app.notFound.text}</p>
      <Link to="/" className={buttonVariants({ size: "lg", className: "mt-2" })}>
        {t.app.notFound.home}
      </Link>
    </div>
  );
}
