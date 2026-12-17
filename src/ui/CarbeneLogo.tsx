import React from 'react';

interface CarbeneLogoProps {
  size?: number;
  className?: string;
}

/**
 * Carbene 构成主义几何品牌标识：0px 锐利正方大色块 + 三线态卡宾 (:CH2) 精确 133.7° 键角 + 纯白双电子点
 * 纯平无渐变，在纯白/电纸书/纯黑白/暗夜等全部主题下保持极致对比度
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
      {/* 构成主义纯平正方红底色块（纯黑白主题自动跟随 --cb-bauhaus-red 变为纯黑） */}
      <rect
        x="0"
        y="0"
        width="100"
        height="100"
        fill="var(--cb-bauhaus-red, #c8231b)"
      />

      {/* 纯白双电子点 */}
      <circle cx="37.5" cy="32" r="7.2" fill="#FFFFFF" />
      <circle cx="62.5" cy="32" r="7.2" fill="#FFFFFF" />

      {/* 精确 133.7° 卡宾碳骨架 */}
      <path
        d="M 16.5 67 L 50 52.5 L 83.5 67"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
};
