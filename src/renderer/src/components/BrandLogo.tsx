import React, { useId } from 'react';

export interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 20, className }: BrandLogoProps): React.JSX.Element {
  const uid = useId().replace(/:/g, '');
  const bgId = `dbv-bg-${uid}`;
  const rimId = `dbv-rim-${uid}`;
  const topId = `dbv-top-${uid}`;
  const bodyId = `dbv-body-${uid}`;
  const boltId = `dbv-bolt-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="48" y1="36" x2="464" y2="484" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#131c36" />
          <stop offset="52%" stopColor="#19173d" />
          <stop offset="100%" stopColor="#0b1020" />
        </linearGradient>
        <linearGradient id={rimId} x1="64" y1="40" x2="448" y2="472" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.6" />
          <stop offset="50%" stopColor="#6366f1" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.4" />
        </linearGradient>
        <linearGradient id={topId} x1="110" y1="120" x2="366" y2="190" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="55%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
        <linearGradient id={bodyId} x1="110" y1="160" x2="366" y2="390" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#4338ca" />
        </linearGradient>
        <linearGradient id={boltId} x1="250" y1="132" x2="352" y2="418" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="45%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#f97316" />
        </linearGradient>
      </defs>

      <rect x="24" y="24" width="464" height="464" rx="108" fill={`url(#${bgId})`} />
      <rect x="27" y="27" width="458" height="458" rx="105" stroke={`url(#${rimId})`} strokeWidth="8" />

      <path
        d="M112 316 C112 338 168 354 238 354 C308 354 364 338 364 316 L364 366 C364 388 308 404 238 404 C168 404 112 388 112 366 Z"
        fill={`url(#${bodyId})`}
        opacity="0.88"
      />
      <path
        d="M112 232 C112 254 168 270 238 270 C308 270 364 254 364 232 L364 282 C364 304 308 320 238 320 C168 320 112 304 112 282 Z"
        fill={`url(#${bodyId})`}
        opacity="0.95"
      />
      <path
        d="M112 152 L112 198 C112 220 168 236 238 236 C308 236 364 220 364 198 L364 152 Z"
        fill={`url(#${bodyId})`}
      />
      <ellipse cx="238" cy="152" rx="126" ry="36" fill={`url(#${topId})`} />

      <circle cx="154" cy="204" r="8" fill="#e0f2fe" />
      <circle cx="154" cy="288" r="8" fill="#bae6fd" opacity="0.9" />
      <circle cx="154" cy="372" r="8" fill="#bae6fd" opacity="0.8" />

      <path
        d="M336 132 L234 278 L298 278 L266 416 L392 250 L324 250 Z"
        stroke="#0f1429"
        strokeWidth="28"
        strokeLinejoin="round"
        fill="#0f1429"
      />
      <path
        d="M336 132 L234 278 L298 278 L266 416 L392 250 L324 250 Z"
        fill={`url(#${boltId})`}
      />
    </svg>
  );
}
