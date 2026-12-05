import { Link } from "react-router";

export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="7" fill="var(--color-brass-400)" />
      <path
        d="M16 7c-3.4 4.3-8 6.6-8 10.6A4.2 4.2 0 0 0 15 20.4L13.4 25h5.2L17 20.4a4.2 4.2 0 0 0 7-2.8c0-4-4.6-6.3-8-10.6Z"
        fill="var(--color-felt-900)"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-md text-cream-50">
      <BrandMark />
      <span className="font-display text-lg leading-none">Mağdurlar</span>
    </Link>
  );
}
