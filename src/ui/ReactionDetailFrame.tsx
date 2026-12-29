import React from 'react';

interface ReactionDetailFrameProps {
  headerContent?: React.ReactNode;
  headerActions?: React.ReactNode;
  headerSubBar?: React.ReactNode;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * 反应详情内容骨架（无外部停靠/浮窗壳体，由 DockSlotContainer 或 FloatingWidgetsHost 统一接管）。
 */
export const ReactionDetailFrame: React.FC<ReactionDetailFrameProps> = ({
  headerContent,
  headerActions,
  headerSubBar,
  bodyClassName = 'flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 text-xs text-[var(--cb-ink)]',
  children,
}) => (
  <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden text-xs bg-[var(--cb-surface)] text-[var(--cb-ink)]">
    {(headerContent || headerActions) && (
      <div
        style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)' }}
        className="min-h-9 px-2.5 py-1 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
      >
        <div className="min-w-[140px] flex-1 flex items-center gap-1.5">{headerContent}</div>
        {headerActions && <div className="flex items-center gap-1 shrink-0">{headerActions}</div>}
      </div>
    )}
    {headerSubBar && (
      <div style={{ borderColor: 'var(--cb-border)' }} className="shrink-0 border-b">
        {headerSubBar}
      </div>
    )}
    <div className={bodyClassName}>{children}</div>
  </div>
);
