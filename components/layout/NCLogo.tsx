import * as React from "react";

/**
 * Brand marks for Neeraj Competitive Classes, drawn as inline SVG paths (no font
 * dependency, crisp at any size, identical on every device):
 *
 * - `NCMark`: the emblem — a blue→indigo gradient badge with an "N" monogram whose
 *   right stroke rises into a gold arrow (the center's "Only aim" motto).
 * - `NCLogo`: the app-bar lockup — emblem + "Neeraj / COMPETITIVE CLASSES" wordmark,
 *   with an optional panel label ("Admin" / "Student").
 *
 * The same artwork is used for `app/icon.svg` and the PWA PNG icons.
 */
export function NCMark({
  className = "h-9 w-9",
  title = "Neeraj Competitive Classes",
}: {
  className?: string;
  title?: string;
}) {
  const id = React.useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      role="img"
      aria-label={title}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="0.55" stopColor="#2563eb" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="24" y1="0" x2="24" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#${id}-bg)`} />
      <path d="M14 1h20a13 13 0 0 1 13 13v6H1v-6A13 13 0 0 1 14 1Z" fill={`url(#${id}-shine)`} />
      <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="13.25" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1.5" />
      {/* "N" monogram; its right stroke climbs into the arrow */}
      <path
        d="M13 35V13.5L30.5 35V15.5"
        stroke="#ffffff"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M25.5 17.5L30.5 12.5L35.5 17.5"
        stroke="#fcd34d"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NCLogo({
  label,
  className = "",
}: {
  /** Optional panel label shown as a pill on ≥sm screens, e.g. "Admin". */
  label?: string;
  className?: string;
}) {
  return (
    <span className={`flex min-w-0 items-center gap-2.5 ${className}`}>
      <NCMark className="h-9 w-9 shrink-0 drop-shadow-sm" />
      <span className="flex min-w-0 flex-col leading-none">
        <span className="text-[15px] font-extrabold tracking-tight text-foreground">
          Neeraj
        </span>
        <span className="mt-[3px] whitespace-nowrap text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Competitive Classes
        </span>
      </span>
      {label && (
        <span className="ml-1 hidden rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary sm:inline-flex">
          {label}
        </span>
      )}
    </span>
  );
}
