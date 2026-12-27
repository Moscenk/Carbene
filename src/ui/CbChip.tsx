import React from 'react';

/**
 * 统一的小方框/胶囊标签：用于替代界面文案中作为分隔符的 `·`。
 * 化学式水合物/加合物、自由基（·OH）与单位（J·mol⁻¹）中的 `·` 属于标准记号，不在此处拆分。
 */
export function CbChip({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`cb-keep-border inline-flex items-center px-1.5 py-0.5 rounded border border-[color:var(--cb-border)] bg-[var(--cb-surface)] text-[var(--cb-ink-muted)] leading-tight whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}

/** 将界面文案按 `·` 分隔符拆成方框标签（不用于化学式/单位）。 */
export function CbDotText({
  text,
  className = '',
  chipClassName = '',
}: {
  text: string;
  className?: string;
  chipClassName?: string;
}) {
  const parts = String(text)
    .split('·')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return <span className={className}>{text}</span>;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {parts.map((part, idx) => (
        <CbChip key={`${part}-${idx}`} className={chipClassName}>
          {part}
        </CbChip>
      ))}
    </span>
  );
}
