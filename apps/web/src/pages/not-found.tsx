import { Link } from "react-router";
import { usePageTitle } from "@/lib/page-title.ts";

export function NotFoundPage() {
  usePageTitle("Sayfa bulunamadı");
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="tabular-nums text-sm text-accent">404</p>
      <h1 className="font-semibold text-3xl text-fg">Bu masa boş.</h1>
      <p className="text-secondary">Aradığın sayfa yok ya da taşınmış.</p>
      <Link to="/" className="text-accent underline underline-offset-4">
        Ana sayfaya dön
      </Link>
    </div>
  );
}
