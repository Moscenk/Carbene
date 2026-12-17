import React from 'react';

interface CarbeneLogoProps {
  size?: number;
  className?: string;
}

/**
 * Carbene 构成主义几何品牌标识：纯白底 + 纯黑卡宾骨架 (:CH2, 133.7°) + 纯红双电子点。
 * 颜色为固定纯色（不随六套主题取色）；深色模式下仅黑白互换（底 #000000 / 线 #FFFFFF），
 * 红色 #FF0000 保持不变。纯平、0px 直角、无杂色。
 */
export const CarbeneLogo: React.FC<CarbeneLogoProps> = ({ size = 28, className = '' }) => {
  // 半角 θ = 133.7° / 2 = 66.85°, sin(66.85°) = 0.919478, cos(66.85°) = 0.393142
  // 顶点 (50, 52.5)，臂长 34 -> 左 (16.5, 67)，右 (83.5, 67)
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
      {/* 纯白底板（深色模式 CSS 翻转为纯黑） */}
      <rect className="cb-logo-tile" x="0" y="0" width="100" height="100" fill="#FFFFFF" />

      {/* 纯红双电子点（深色模式不换色） */}
      <circle className="cb-logo-dot" cx="37.5" cy="32" r="7.2" fill="#FF0000" />
      <circle className="cb-logo-dot" cx="62.5" cy="32" r="7.2" fill="#FF0000" />

      {/* 精确 133.7° 卡宾碳骨架：纯黑（深色模式翻转为纯白） */}
      <path
        className="cb-logo-line"
        d="M 16.5 67 L 50 52.5 L 83.5 67"
        stroke="#000000"
        strokeWidth="9"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
};
