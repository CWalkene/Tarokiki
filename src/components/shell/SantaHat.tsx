import React, { useId } from 'react';

interface SantaHatProps {
  className?: string;
  flip?: boolean;
  sway?: boolean;
}

export const SantaHat: React.FC<SantaHatProps> = ({
  className = '',
  flip = false,
  sway = false,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const redGradId = `sh-red-${uid}`;
  const shadeGradId = `sh-shade-${uid}`;
  const furGradId = `sh-fur-${uid}`;
  const pomGradId = `sh-pom-${uid}`;
  const shadowFilterId = `sh-drop-${uid}`;

  return (
    <span aria-hidden="true" className={`pointer-events-none inline-block select-none ${className}`}>
      <span className={`block h-full w-full ${sway ? 'santa-hat-sway' : ''}`}>
        <svg
          viewBox="0 0 88 70"
          fill="none"
          className="block h-full w-full overflow-visible"
          style={flip ? { transform: 'scaleX(-1)' } : undefined}
        >
        <defs>
          <linearGradient id={redGradId} x1="18" y1="8" x2="62" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ef5b67" />
            <stop offset="48%" stopColor="#c92e3d" />
            <stop offset="100%" stopColor="#8d1725" />
          </linearGradient>
          <linearGradient id={shadeGradId} x1="36" y1="22" x2="72" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7a1120" stopOpacity="0" />
            <stop offset="100%" stopColor="#650d19" stopOpacity="0.48" />
          </linearGradient>
          <linearGradient id={furGradId} x1="8" y1="42" x2="8" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="68%" stopColor="#f5f0ea" />
            <stop offset="100%" stopColor="#d8dce8" />
          </linearGradient>
          <radialGradient id={pomGradId} cx="38%" cy="34%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f4efe9" />
            <stop offset="100%" stopColor="#cfd6e6" />
          </radialGradient>
          <filter id={shadowFilterId} x="-16%" y="-16%" width="136%" height="145%">
            <feDropShadow
              dx="0"
              dy="2.4"
              stdDeviation="2.2"
              floodColor="rgba(61, 22, 34, 0.28)"
            />
          </filter>
        </defs>

        <g filter={`url(#${shadowFilterId})`}>
          {/* 帽身绒布锥体 */}
          <path
            d="M 14 48 C 17 24, 34 8, 52 10 C 66 11.5, 74 22, 76 34 C 71 31, 65 29, 59 31 C 57 38, 58 44, 59 48 Z"
            fill={`url(#${redGradId})`}
          />
          {/* 帽尖垂落折痕阴影 */}
          <path
            d="M 46 13 C 58 14, 70 21, 76 34 C 70 31, 64 29.5, 58 32 C 55 25, 50 18, 46 13 Z"
            fill={`url(#${shadeGradId})`}
          />
          {/* 柔和弧面高光 */}
          <path
            d="M 22 40 C 24 26, 35 16, 48 15"
            stroke="rgba(255, 228, 228, 0.42)"
            strokeWidth="3.2"
            strokeLinecap="round"
          />

          {/* 蓬松绒球 */}
          <circle cx="76" cy="36" r="8.2" fill={`url(#${pomGradId})`} />
          <circle cx="73.2" cy="33.2" r="2.2" fill="#ffffff" opacity="0.85" />

          {/* 毛茸茸白边帽檐 */}
          <path
            d="M 11 54 C 7.5 53.5, 7 47.5, 11 45.8 C 11.8 41.2, 17 39.8, 21.2 42.2 C 24.4 38.6, 31 38.8, 34.4 42 C 38.4 38.8, 45.2 39.2, 48.2 42.4 C 52.6 39.8, 58.6 41.2, 60.4 45.6 C 64.8 46.8, 65.2 53.2, 60.8 54.6 C 58.8 58.6, 52.8 59.8, 48.8 57.6 C 45.2 60.4, 38.6 60.4, 35 57.8 C 30.8 60.4, 24.6 60.2, 21.4 57.4 C 17 59.2, 12.2 57.6, 11 54 Z"
            fill={`url(#${furGradId})`}
          />
          {/* 帽檐顶部高光弧 */}
          <path
            d="M 16 45 C 26 42.2, 44 42.2, 55 45.2"
            stroke="rgba(255, 255, 255, 0.9)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
        </svg>
      </span>
    </span>
  );
};
