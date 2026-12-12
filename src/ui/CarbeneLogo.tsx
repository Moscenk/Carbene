import React from 'react';

interface CarbeneLogoProps {
  size?: number;
  className?: string;
}

/**
 * Carbene 极简黑白品牌标识：三线态卡宾 (:CH2) 精确 133.7° 键角 + 纯白双电子点
 * 黑底上下微渐变 + 极简白标，适配所有电纸书/黑白灰/暗夜及自定义主题
 */
export const CarbeneLogo: React.FC<CarbeneLogoProps> = ({ size = 28, className = '' }) => {
  // 半角 θ = 133.7° / 2 = 66.85°, sin(66.85°) = 0.919478, cos(66.85°) = 0.393142
  // 顶点 (50, 52)，臂长 34 -> 左 (18.74, 65.37)，右 (81.26, 65.37)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Carbene Logo (133.7°)"
    >
      <defs>
        <linearGradient id="cb-mono-bg" x1="50" y1="3" x2="50" y2="97" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#24262B" />
          <stop offset="48%" stopColor="#121316" />
          <stop offset="100%" stopColor="#07080A" />
        </linearGradient>
        <linearGradient id="cb-mono-fg" x1="50" y1="26" x2="50" y2="69" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#D6DBE2" />
        </linearGradient>
        <linearGradient id="cb-mono-rim" x1="50" y1="3" x2="50" y2="97" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* 极简黑底圆角矩形（上下柔和渐变） */}
      <rect
        x="3"
        y="3"
        width="94"
        height="94"
        rx="23"
        fill="url(#cb-mono-bg)"
        stroke="url(#cb-mono-rim)"
        strokeWidth="1.8"
      />

      {/* 纯白双电子点 */}
      <circle cx="38.5" cy="33.5" r="6.4" fill="url(#cb-mono-fg)" />
      <circle cx="61.5" cy="33.5" r="6.4" fill="url(#cb-mono-fg)" />

      {/* 精确 133.7° 卡宾碳骨架 */}
      <path
        d="M 18.74 65.37 L 50 52 L 81.26 65.37"
        stroke="url(#cb-mono-fg)"
        strokeWidth="7.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
