import { useId } from "react";

export interface DriftMapLogoProps {
  size?: number;
  className?: string;
  title?: string;
}

/**
 * "Cartographic Shift" DriftMap brand mark: a transparent isometric topographic
 * map tile crossed by a glowing cyan-to-magenta drift route and topped with a
 * cyan pin. Uses per-instance SVG IDs via `useId()` so multiple marks on the
 * same page never share gradient collisions, and avoids SVG blur filters so
 * icons remain sharp from 16px favicons up to hero scale.
 */
export function DriftMapLogo({ size = 28, className, title }: DriftMapLogoProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");

  const tileTopId = `dm-tile-top-${uid}`;
  const tileEdgeId = `dm-tile-edge-${uid}`;
  const tileClipId = `dm-tile-clip-${uid}`;
  const routeId = `dm-route-${uid}`;
  const routeCoreId = `dm-route-core-${uid}`;
  const pinRimId = `dm-pin-rim-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={tileTopId} x1="12" y1="20" x2="52" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#273449" />
          <stop offset="52%" stopColor="#162033" />
          <stop offset="100%" stopColor="#0C1322" />
        </linearGradient>

        <linearGradient id={tileEdgeId} x1="10" y1="18" x2="54" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#475569" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#334155" stopOpacity="0.85" />
        </linearGradient>

        <linearGradient id={routeId} x1="6" y1="42" x2="58" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="36%" stopColor="#38BDF8" />
          <stop offset="68%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>

        <linearGradient id={routeCoreId} x1="6" y1="42" x2="58" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#CFFAFE" />
          <stop offset="55%" stopColor="#E9D5FF" />
          <stop offset="100%" stopColor="#FBCFE8" />
        </linearGradient>

        <linearGradient id={pinRimId} x1="30" y1="8" x2="46" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="55%" stopColor="#22D3EE" />
          <stop offset="100%" stopColor="#A855F7" />
        </linearGradient>

        <clipPath id={tileClipId}>
          <path d="M30.2 17.4 Q32 16.3 33.8 17.4 L51.7 28.9 Q53.5 30 51.7 31.1 L33.8 43.9 Q32 45 30.2 43.9 L12.3 31.1 Q10.5 30 12.3 28.9 Z" />
        </clipPath>
      </defs>

      {/* Extruded 3D bottom slab */}
      <path
        d="M11.2 30.4 V33.6 Q11.2 34.4 12.2 35 L30.2 47.4 Q32 48.5 33.8 47.4 L51.8 35 Q52.8 34.4 52.8 33.6 V30.4 L32 44.3 Z"
        fill="#0B111E"
        stroke="#334155"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />

      {/* Isometric slate map tile */}
      <path
        d="M30.2 17.4 Q32 16.3 33.8 17.4 L51.7 28.9 Q53.5 30 51.7 31.1 L33.8 43.9 Q32 45 30.2 43.9 L12.3 31.1 Q10.5 30 12.3 28.9 Z"
        fill={`url(#${tileTopId})`}
        stroke={`url(#${tileEdgeId})`}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />

      {/* Subtle topographic contour rings clipped to top face */}
      <g clipPath={`url(#${tileClipId})`} stroke="#64748B" strokeWidth="0.95" strokeOpacity="0.6" strokeLinecap="round">
        <path d="M21 21.5 C26.5 24, 33 21.5, 39 19" />
        <path d="M15.5 26 C21 29.5, 25.5 24, 32 25.8 C38 27.4, 42.5 22.5, 48 25.5" />
        <path d="M14 33 C20 30.5, 24.5 37, 32 34.8 C39 32.8, 43.5 38.5, 50 33.5" />
        <path d="M21.5 40 C26.5 37.8, 30.5 42, 36.8 39.8 C40.5 38.5, 43.5 40.5, 46.5 38.8" />
      </g>

      {/* Soft bloom under the glowing drift path */}
      <path
        d="M6.5 42.5 L12.5 39.2 L22 32.5 L32 38.8 L43.5 30.8 L51.5 25.5 C53.8 24.2 55.5 23.2 58 22.5"
        stroke={`url(#${routeId})`}
        strokeWidth="6.2"
        strokeOpacity="0.28"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Main cyan-to-magenta drift path */}
      <path
        d="M6.5 42.5 L12.5 39.2 L22 32.5 L32 38.8 L43.5 30.8 L51.5 25.5 C53.8 24.2 55.5 23.2 58 22.5"
        stroke={`url(#${routeId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Specular highlight ridge so the route stays sharp at 24px */}
      <path
        d="M6.5 42.5 L12.5 39.2 L22 32.5 L32 38.8 L43.5 30.8 L51.5 25.5 C53.8 24.2 55.5 23.2 58 22.5"
        stroke={`url(#${routeCoreId})`}
        strokeWidth="1.15"
        strokeOpacity="0.88"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Route terminal nodes */}
      <circle cx="6.5" cy="42.5" r="1.7" fill="#22D3EE" />
      <circle cx="58" cy="22.5" r="2.2" fill="#EC4899" opacity="0.4" />
      <circle cx="58" cy="22.5" r="1.45" fill="#F472B6" />

      {/* Ground glow under the pin tip */}
      <ellipse cx="38" cy="29.6" rx="4.2" ry="1.8" fill="#22D3EE" opacity="0.32" />

      {/* Cyan location pin */}
      <path
        d="M38 7.5 C33.2 7.5 29.5 11.2 29.5 15.8 C29.5 21.6 38 29.5 38 29.5 C38 29.5 46.5 21.6 46.5 15.8 C46.5 11.2 42.8 7.5 38 7.5 Z"
        fill="#0B1628"
        stroke={`url(#${pinRimId})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="38" cy="15.8" r="3.1" fill="#083344" stroke="#22D3EE" strokeWidth="1.7" />
      <circle cx="38" cy="15.8" r="1.15" fill="#CFFAFE" />
    </svg>
  );
}
