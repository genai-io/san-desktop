import { useId } from 'react';

interface SanLogoProps {
  dark?: boolean;
  className?: string;
}

export function SanLogo({ dark = false, className = 'w-5 h-5' }: SanLogoProps) {
  const uid = useId();
  const g1 = `${uid}-g1`;
  const g2 = `${uid}-g2`;
  const g3 = `${uid}-g3`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="68 70 376 330"
      className={className}
      aria-label="SAN"
    >
      <defs>
        <linearGradient id={g1} x1="80" y1="387" x2="265" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={dark ? '#3B7BF6' : '#274E8A'} />
          <stop offset="100%" stopColor={dark ? '#80B8FF' : '#3E73C4'} />
        </linearGradient>
        <linearGradient id={g2} x1="200" y1="387" x2="350" y2="190" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={dark ? '#7C56E8' : '#5B43A3'} />
          <stop offset="100%" stopColor={dark ? '#C29BFF' : '#8468D4'} />
        </linearGradient>
        <linearGradient id={g3} x1="330" y1="387" x2="415" y2="295" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={dark ? '#E04F6D' : '#A33B44'} />
          <stop offset="100%" stopColor={dark ? '#FF8C94' : '#D45E67'} />
        </linearGradient>
      </defs>
      <path
        d="M 87.36 374.09 Q 80.00 386.84 94.72 386.84 L 168.72 386.84 Q 173.63 386.84 176.09 382.59 L 300.36 167.34 Q 302.82 163.09 300.36 158.84 L 263.36 94.75 Q 256.00 82.00 248.64 94.75 Z"
        fill={`url(#${g1})`}
      />
      <path
        d="M 212.67 374.09 Q 205.31 386.84 220.03 386.84 L 294.04 386.84 Q 298.94 386.84 301.40 382.59 L 363.02 275.86 Q 365.47 271.61 363.02 267.36 L 326.02 203.27 Q 318.66 190.52 311.29 203.27 Z"
        fill={`url(#${g2})`}
      />
      <path
        d="M 337.99 374.09 Q 330.62 386.84 345.35 386.84 L 417.28 386.84 Q 432.00 386.84 424.64 374.09 L 388.67 311.80 Q 381.31 299.05 373.95 311.80 Z"
        fill={`url(#${g3})`}
      />
    </svg>
  );
}
