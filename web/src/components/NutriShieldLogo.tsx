import React from 'react';

interface NutriShieldMarkProps {
  size?: number;
  className?: string;
}

export const NutriShieldMark: React.FC<NutriShieldMarkProps> = ({
  size = 28,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M18 3L5.5 7.8V16.8C5.5 24.7 10.9 31.1 18 33C25.1 31.1 30.5 24.7 30.5 16.8V7.8L18 3Z"
      fill="#134E2A"
    />
    <path
      d="M18 5.8L8.2 9.6V16.8C8.2 23.2 12.4 28.4 18 30.1C23.6 28.4 27.8 23.2 27.8 16.8V9.6L18 5.8Z"
      fill="#ECFDF5"
    />
    <path
      d="M18.2 10.5C13.6 12.1 11.4 16.1 12.1 21C16.8 21.6 21.1 19.3 22.8 14.7C23.4 13.1 23.6 11.6 23.4 10.2C21.6 9.9 19.8 10 18.2 10.5Z"
      fill="#134E2A"
    />
    <path
      d="M12.2 21C14.8 17.9 18.1 15 22.5 12.4"
      stroke="#22C55E"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

interface NutriShieldLogoProps {
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
}

export const NutriShieldLogo: React.FC<NutriShieldLogoProps> = ({
  size = 'md',
  subtitle,
}) => {
  const markSize = size === 'sm' ? 24 : size === 'lg' ? 34 : 30;
  const wordmarkClass =
    size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5">
      <NutriShieldMark size={markSize} />
      <span className="flex flex-col leading-none">
        <span
          className={`font-display font-extrabold tracking-tight text-[#0F172A] ${wordmarkClass}`}
        >
          NutriShield
        </span>
        {subtitle && (
          <span className="font-mono mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#134E2A]">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
};
