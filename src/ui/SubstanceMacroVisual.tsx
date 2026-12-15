import React from 'react';
import type { MacroCardProfile } from '../kernel/substanceCards';

interface Props {
  macro: MacroCardProfile;
  formula: string;
}

/**
 * 实验室真实宏观形态 SVG 可视化组件：
 * 根据物质物理形态（液/固/气）、器皿类型（烧杯/试剂瓶/棕色瓶/广口瓶/气瓶）、
 * 真实色泽与发烟属性（如 PCl3 烧杯中无色发白烟液体、Br2 棕色瓶红棕浓烟），呈现直观宏观卡片图。
 */
export const SubstanceMacroVisual: React.FC<Props> = ({ macro, formula }) => {
  const isAmber = macro.container === 'amber_bottle';
  const glassStroke = isAmber ? '#b45309' : '#94a3b8';
  const glassTint = isAmber ? 'rgba(180, 83, 9, 0.24)' : 'rgba(148, 163, 184, 0.12)';
  const fumeColor = macro.fumeColor || '#e2e8f0';

  return (
    <div className="relative w-full h-36 rounded-lg border border-slate-800 bg-slate-950/80 flex items-center justify-center overflow-hidden">
      <svg viewBox="0 0 180 140" className="w-44 h-32 select-none" aria-label={macro.sceneCaption}>
        {/* 桌面基准阴影 */}
        <ellipse cx="90" cy="126" rx="48" ry="6" fill="rgba(15,23,42,0.75)" />

        {/* 发烟效果（例如 PCl3 遇湿空气冒白烟、Br2 冒红棕烟） */}
        {macro.fuming && (
          <g opacity="0.72">
            <path
              d="M72 46 C64 34, 78 24, 68 12"
              fill="none"
              stroke={fumeColor}
              strokeWidth="4.5"
              strokeLinecap="round"
              opacity="0.55"
            >
              <animate
                attributeName="d"
                dur="2.8s"
                repeatCount="indefinite"
                values="M72 46 C64 34, 78 24, 68 12;M72 46 C80 34, 64 22, 74 8;M72 46 C64 34, 78 24, 68 12"
              />
            </path>
            <path
              d="M90 44 C98 30, 82 20, 92 6"
              fill="none"
              stroke={fumeColor}
              strokeWidth="5.5"
              strokeLinecap="round"
              opacity="0.75"
            >
              <animate
                attributeName="d"
                dur="2.4s"
                repeatCount="indefinite"
                values="M90 44 C98 30, 82 20, 92 6;M90 44 C82 28, 98 18, 86 5;M90 44 C98 30, 82 20, 92 6"
              />
            </path>
            <path
              d="M108 46 C116 34, 102 24, 112 12"
              fill="none"
              stroke={fumeColor}
              strokeWidth="4"
              strokeLinecap="round"
              opacity="0.5"
            >
              <animate
                attributeName="d"
                dur="3.1s"
                repeatCount="indefinite"
                values="M108 46 C116 34, 102 24, 112 12;M108 46 C100 32, 116 22, 106 10;M108 46 C116 34, 102 24, 112 12"
              />
            </path>
          </g>
        )}

        {/* 1. 烧杯（适合发烟液体，如三氯化磷 PCl3） */}
        {macro.container === 'beaker' && (
          <g>
            {/* 液柱 */}
            <path
              d="M57 82 L57 116 Q57 122 64 122 L116 122 Q123 122 123 116 L123 82 Z"
              fill={macro.fillColor}
              opacity="0.82"
            />
            {/* 液面椭圆 */}
            <ellipse cx="90" cy="82" rx="33" ry="5" fill={macro.accentColor} opacity="0.75" />
            {/* 玻璃杯体与倾倒嘴 */}
            <path
              d="M50 48 L56 54 L56 116 Q56 123 64 123 L116 123 Q124 123 124 116 L124 48"
              fill={glassTint}
              stroke={glassStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* 刻度线 */}
            <line x1="63" y1="68" x2="72" y2="68" stroke={glassStroke} strokeWidth="1.2" opacity="0.65" />
            <line x1="63" y1="84" x2="75" y2="84" stroke={glassStroke} strokeWidth="1.2" opacity="0.65" />
            <line x1="63" y1="100" x2="72" y2="100" stroke={glassStroke} strokeWidth="1.2" opacity="0.65" />
          </g>
        )}

        {/* 2. 透明/棕色试剂瓶 */}
        {(macro.container === 'reagent_bottle' || macro.container === 'amber_bottle') && (
          <g>
            {/* 瓶内液体或固体粉末 */}
            {macro.physicalState === 'liquid' ? (
              <>
                <path
                  d="M59 84 L59 116 Q59 122 66 122 L114 122 Q121 122 121 116 L121 84 Z"
                  fill={macro.fillColor}
                  opacity="0.85"
                />
                <ellipse cx="90" cy="84" rx="31" ry="4" fill={macro.accentColor} opacity="0.7" />
              </>
            ) : (
              <path
                d="M60 118 L60 98 Q74 88 90 94 Q106 90 120 98 L120 118 Q120 122 114 122 L66 122 Q60 122 60 118 Z"
                fill={macro.fillColor}
                opacity="0.92"
              />
            )}
            {/* 瓶身轮廓 */}
            <path
              d="M78 46 L78 58 L60 72 Q58 74 58 78 L58 116 Q58 123 66 123 L114 123 Q122 123 122 116 L122 78 Q122 74 120 72 L102 58 L102 46"
              fill={glassTint}
              stroke={glassStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* 瓶盖 */}
            <rect x="75" y="38" width="30" height="9" rx="2.5" fill={isAmber ? '#78350f' : '#334155'} stroke={glassStroke} strokeWidth="1.4" />
          </g>
        )}

        {/* 3. 广口试剂瓶（晶体/粉末） */}
        {macro.container === 'jar' && (
          <g>
            <path
              d="M58 118 L58 95 Q72 84 90 91 Q108 85 122 95 L122 118 Q122 122 115 122 L65 122 Q58 122 58 118 Z"
              fill={macro.fillColor}
              opacity="0.92"
            />
            {/* 晶体微光点 */}
            <circle cx="76" cy="102" r="2" fill={macro.accentColor} opacity="0.9" />
            <circle cx="94" cy="98" r="2.4" fill={macro.accentColor} opacity="0.85" />
            <circle cx="107" cy="106" r="1.8" fill={macro.accentColor} opacity="0.9" />
            <rect
              x="56"
              y="60"
              width="68"
              height="63"
              rx="8"
              fill={glassTint}
              stroke={glassStroke}
              strokeWidth="2.2"
            />
            <rect x="64" y="48" width="52" height="12" rx="3" fill="#334155" stroke={glassStroke} strokeWidth="1.5" />
          </g>
        )}

        {/* 4. 高压气瓶 */}
        {macro.container === 'cylinder' && (
          <g>
            <path
              d="M72 122 L72 64 Q72 48 90 48 Q108 48 108 64 L108 122 Z"
              fill="#334155"
              stroke="#94a3b8"
              strokeWidth="2"
            />
            <rect x="72" y="78" width="36" height="18" fill={macro.accentColor} opacity="0.45" />
            <rect x="85" y="36" width="10" height="12" rx="2" fill="#cbd5e1" />
            <line x1="80" y1="36" x2="100" y2="36" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
          </g>
        )}

        {/* 瓶身化学式标签 */}
        <rect x="69" y="96" width="42" height="16" rx="3" fill="rgba(15,23,42,0.82)" stroke="rgba(148,163,184,0.4)" strokeWidth="0.8" />
        <text
          x="90"
          y="107"
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="9.5"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
          fontWeight="600"
        >
          {formula.length > 9 ? `${formula.slice(0, 8)}…` : formula}
        </text>
      </svg>

      {macro.fuming && (
        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[calc(0.625rem*var(--cb-text-scale))] font-medium">
          发烟 / 挥发
        </span>
      )}
    </div>
  );
};
