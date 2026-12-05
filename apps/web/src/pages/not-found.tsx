import { Link } from "react-router";
import { usePageTitle } from "@/lib/page-title.ts";

export function NotFoundPage() {
  usePageTitle("Sayfa bulunamadı");
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="font-mono text-sm text-brass-300">404</p>
      <h1 className="font-display text-3xl text-cream-50">Bu masa boş.</h1>
      <p className="text-cream-300">Aradığın sayfa yok ya da taşınmış.</p>
      <Link to="/" className="text-brass-300 underline underline-offset-4">
        Ana sayfaya dön
      </Link>
    </div>
  );
}
