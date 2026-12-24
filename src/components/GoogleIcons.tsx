import React, {useId} from 'react';

export const SpectralSparkleIcon: React.FC<{className?: string}> = ({className = 'w-4 h-4'}) => {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--blue)" />
          <stop offset="52%" stopColor="var(--purple)" />
          <stop offset="100%" stopColor="var(--green)" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.25C12.75 7.4 16.6 11.25 21.75 12C16.6 12.75 12.75 16.6 12 21.75C11.25 16.6 7.4 12.75 2.25 12C7.4 11.25 11.25 7.4 12 2.25Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
};

export const VerifiedCheckIcon: React.FC<{
  tone?: 'green' | 'blue';
  className?: string;
  label?: string;
}> = ({tone = 'green', className = 'w-4 h-4', label = 'Vérifié'}) => {
  const fill = tone === 'blue' ? 'var(--blue)' : 'var(--green)';
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      role="img"
      aria-label={label}
      className={`shrink-0 ${className}`}
    >
      <circle cx="10" cy="10" r="8.5" fill={fill} fillOpacity="0.18" />
      <path
        d="M6.4 10.25L8.85 12.65L13.75 7.55"
        stroke={fill}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
