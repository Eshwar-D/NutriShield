import React from 'react';

interface LogoProps {
  variant?: 'default' | 'button';
  className?: string;
}

/** Crisp geometric lowercase "a" paired with Amazon's iconic curved orange smile arrow (#FF9900). */
export const AmazonLogo: React.FC<LogoProps> = ({ variant = 'default', className = '' }) => {
  const letterColor = variant === 'button' ? '#FFFFFF' : '#111827';
  const smileColor = variant === 'button' ? '#FFFFFF' : '#FF9900';

  return (
    <svg
      width="18"
      height="16"
      viewBox="0 0 24 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* Lowercase geometric "a" mark */}
      <path
        d="M9.2 5.4C9.2 4.1 10.3 3.2 12 3.2C13.7 3.2 14.8 4.1 14.8 5.6V10.6M14.8 7.5C13.9 6.8 12.6 6.6 11.4 6.8C9.9 7.1 9 8 9 9.2C9 10.4 10 11.2 11.6 11.2C13 11.2 14.1 10.5 14.8 9.4"
        stroke={letterColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Signature curved smile arrow */}
      <path
        d="M4.2 13.6C8.4 16.8 14.9 16.8 19.6 13.5"
        stroke={smileColor}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M17.3 12.2L20.1 13.2L18.7 15.8"
        stroke={smileColor}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/** Crisp Flipkart rounded-square blue emblem (#2874F0) with shopping-bag outline & tilted italic "f" monogram (#FFE500 / #FFFFFF). */
export const FlipkartLogo: React.FC<LogoProps> = ({ variant = 'default', className = '' }) => {
  const bgColor = variant === 'button' ? '#FFFFFF' : '#2874F0';
  const fColor = variant === 'button' ? '#2874F0' : '#FFE500';
  const bagRim = variant === 'button' ? '#FFFFFF' : '#FFE500';

  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* Bag handle arch */}
      <path
        d="M8.5 5.5C8.5 3.8 10 2.5 12 2.5C14 2.5 15.5 3.8 15.5 5.5"
        stroke={bagRim}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Rounded-square Flipkart shopping-bag body */}
      <rect x="3" y="5.5" width="18" height="16" rx="4" fill={bgColor} />
      {/* Tilted italic "f" monogram */}
      <path
        d="M10.4 19L11.9 10.6C12.1 9.3 13 8.6 14.3 8.6H15.8M9.3 12.6H14.2"
        stroke={fColor}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const AmazonInlineMark: React.FC = () => <AmazonLogo />;

export const FlipkartInlineMark: React.FC = () => <FlipkartLogo />;

export const AmazonCircleBadge: React.FC = () => (
  <span
    title="Amazon.in Supported"
    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FED7AA] bg-[#FFF7ED] shadow-xs"
  >
    <AmazonLogo />
  </span>
);

export const FlipkartCircleBadge: React.FC = () => (
  <span
    title="Flipkart Supported"
    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] shadow-xs"
  >
    <FlipkartLogo />
  </span>
);

export const MarketplaceButtonIcon: React.FC<{ store?: string }> = ({ store }) => {
  if (store && store.toLowerCase().includes('flipkart')) {
    return <FlipkartLogo variant="button" />;
  }
  return <AmazonLogo variant="button" />;
};

export const StoreLogoPill: React.FC<{ store: string }> = ({ store }) => {
  const isFlipkart = store.toLowerCase().includes('flipkart');

  if (isFlipkart) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-1 font-mono text-xs font-semibold text-[#1D4ED8]">
        <FlipkartLogo />
        <span>Flipkart</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-1 font-mono text-xs font-semibold text-[#C2410C]">
      <AmazonLogo />
      <span>Amazon.in</span>
    </span>
  );
};

export const SubcategoryIcon: React.FC<{ subcategory: string; active?: boolean }> = ({
  subcategory,
  active = false,
}) => {
  const color = active ? '#FFFFFF' : '#134E2A';

  switch (subcategory) {
    case 'Breakfast & Cereals':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3.5 10.5H16.5C16.2 14.2 13.4 16.5 10 16.5C6.6 16.5 3.8 14.2 3.5 10.5Z"
            stroke={color}
            strokeWidth="1.5"
          />
          <path d="M10 3.5V8M7 5L8.5 8M13 5L11.5 8" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'Snacks & Namkeen':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="5" y="3" width="10" height="14" rx="2" stroke={color} strokeWidth="1.5" />
          <circle cx="10" cy="10" r="2.2" stroke={color} strokeWidth="1.4" />
        </svg>
      );
    case 'Biscuits & Cookies':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="6.5" stroke={color} strokeWidth="1.5" />
          <circle cx="8" cy="8.2" r="0.9" fill={color} />
          <circle cx="12.2" cy="9" r="0.9" fill={color} />
          <circle cx="9.8" cy="12.5" r="0.9" fill={color} />
        </svg>
      );
    case 'Sauces, Spreads & Condiments':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M7.5 3.5H12.5V5.8L14 7.8V16.2H6V7.8L7.5 5.8V3.5Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M7.5 11H12.5" stroke={color} strokeWidth="1.4" />
        </svg>
      );
    case 'Beverages & Health Drinks':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M5.5 6H14.5L13.5 16.5H6.5L5.5 6Z"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M10 6L12 2.8" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'Protein & Nutrition':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M6.5 4H13.5V6.2H6.5V4Z" stroke={color} strokeWidth="1.5" />
          <rect x="5" y="6.2" width="10" height="10.5" rx="1.5" stroke={color} strokeWidth="1.5" />
          <path d="M10 9.2V13.6M7.8 11.4H12.2" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'Shampoos & Hair Cleansers':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M10 2.5V5.5M8 2.5H12" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
          <rect x="6" y="5.5" width="8" height="11.5" rx="2" stroke={color} strokeWidth="1.5" />
          <path d="M8 10.5H12" stroke={color} strokeWidth="1.4" />
        </svg>
      );
    case 'Face Wash & Cleansers':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 3.2C10 3.2 14.8 8.6 14.8 12C14.8 14.8 12.6 16.8 10 16.8C7.4 16.8 5.2 14.8 5.2 12C5.2 8.6 10 3.2 10 3.2Z"
            stroke={color}
            strokeWidth="1.5"
          />
        </svg>
      );
    case 'Moisturizers & Lotions':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="4.5" y="7.5" width="11" height="8.5" rx="2" stroke={color} strokeWidth="1.5" />
          <path d="M6.5 7.5V5.2H13.5V7.5" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case 'Sunscreens':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="3.5" stroke={color} strokeWidth="1.5" />
          <path
            d="M10 3V4.5M10 15.5V17M3 10H4.5M15.5 10H17M5.1 5.1L6.2 6.2M13.8 13.8L14.9 14.9M14.9 5.1L13.8 6.2M6.2 13.8L5.1 14.9"
            stroke={color}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'Soaps & Body Wash':
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="3.5" y="7" width="13" height="7" rx="3.5" stroke={color} strokeWidth="1.5" />
          <circle cx="14.5" cy="4.5" r="1.2" stroke={color} strokeWidth="1.3" />
        </svg>
      );
    case 'Lip Care & Deodorants':
    default:
      return (
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="7" y="7.5" width="6" height="9" rx="1.2" stroke={color} strokeWidth="1.5" />
          <path d="M8 7.5V4.5L12 3.5V7.5" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
  }
};
