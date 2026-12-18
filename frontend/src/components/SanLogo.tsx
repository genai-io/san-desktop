interface SanLogoProps {
  dark?: boolean;
  className?: string;
}

export function SanLogo({ dark = false, className = 'w-5 h-5' }: SanLogoProps) {
  const c1 = dark ? '#80A8F1' : '#305C9F';
  const c2 = dark ? '#B49BF2' : '#6D54B8';
  const c3 = dark ? '#E68484' : '#B84A52';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="68 70 376 330"
      className={className}
      aria-label="San"
    >
      <path d="M 256.00 82.00 L 303.52 164.31 L 175.04 386.84 L 80.00 386.84 Z" fill={c1} />
      <path d="M 320.24 193.27 L 367.76 275.57 L 303.52 386.84 L 208.48 386.84 Z" fill={c2} />
      <path d="M 384.48 304.53 L 432.00 386.84 L 336.96 386.84 Z" fill={c3} />
    </svg>
  );
}
