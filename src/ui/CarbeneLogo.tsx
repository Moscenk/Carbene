import React from 'react';

interface CarbeneLogoProps {
  size?: number;
  className?: string;
}

/**
 * Carbene 构成主义几何品牌标识：纸面同色底（透明）+ 墨色卡宾符号 (:CH2, 133.7°) + 主题强调色双电子点
 * 不使用红色/黑色方块底：避免与主按钮争夺注意力；在六套主题（含暗夜）与纯黑白下自动跟随纸面/墨色/强调色。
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
      {/* 双电子点：全站唯一保留的红色/强调色品牌笔触（纯黑白主题自动跟随变为纯黑） */}
      <circle cx="37.5" cy="32" r="7.2" fill="var(--cb-bauhaus-red, #c8231b)" />
      <circle cx="62.5" cy="32" r="7.2" fill="var(--cb-bauhaus-red, #c8231b)" />

      {/* 精确 133.7° 卡宾碳骨架：随主题墨色（暗夜翻转为浅色） */}
      <path
        d="M 16.5 67 L 50 52.5 L 83.5 67"
        stroke="var(--cb-ink, #111111)"
        strokeWidth="9"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
};
