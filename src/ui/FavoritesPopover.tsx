import React, { useMemo, useRef, useState } from 'react';
import {
  Atom,
  BookOpen,
  Download,
  FileText,
  FlaskConical,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MoleculeSvg, computeMoleculeVisualBounds } from '../editor2d/MoleculeSvg';
import { saveTextFile } from '../kernel/kernelBridge';
import type { FavoriteEntry, FavoriteEntryKind } from '../store/favoritesVault';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

interface FavoritesPopoverProps {
  onClose: () => void;
  onOpenSubstanceLibrary: () => void;
}

const KIND_TABS: Array<{ id: 'all' | FavoriteEntryKind; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'substance', label: '物质' },
  { id: 'reaction', label: '反应' },
  { id: 'condition', label: '条件' },
  { id: 'atlas', label: '图谱' },
  { id: 'scratchpad', label: '草稿' },
];

const KIND_META: Record<FavoriteEntryKind, { label: string; icon: React.ReactNode }> = {
  substance: { label: '物质', icon: <Atom className="w-3.5 h-3.5 shrink-0" /> },
  reaction: { label: '反应', icon: <FlaskConical className="w-3.5 h-3.5 shrink-0" /> },
  condition: { label: '条件', icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> },
  atlas: { label: '图谱', icon: <BookOpen className="w-3.5 h-3.5 shrink-0" /> },
  scratchpad: { label: '草稿', icon: <FileText className="w-3.5 h-3.5 shrink-0" /> },
};

const MiniMolThumb: React.FC<{ entry: Extract<FavoriteEntry, { kind: 'substance' }> }> = ({ entry }) => {
  const g = entry.payload.graphSnapshot;
  if (!g || g.atoms.length === 0) {
    return (
      <div className="w-12 h-9 shrink-0 flex items-center justify-center border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] text-[var(--cb-ink-muted)]">
        <Atom className="w-4 h-4" />
      </div>
    );
  }
  const b = computeMoleculeVisualBounds(g, {
    hydrogenDisplayMode: 'smart',
    showLonePairs: false,
    showFormalCharges: true,
    showDelocalizedPi: false,
    showHbdHbaBadges: false,
  });
  const pad = 18;
  const w = Math.max(80, b.maxX - b.minX + pad * 2);
  const h = Math.max(60, b.maxY - b.minY + pad * 2);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const vb = `${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`;
  const scale = Math.min(48 / w, 36 / h);
  return (
    <div className="w-12 h-9 shrink-0 overflow-hidden border border-[color:var(--cb-border)] bg-[var(--cb-surface)]">
      <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" className="w-full h-full">
        <MoleculeSvg
          graph={g}
          renderScale={Math.max(0.08, scale)}
          forceExpandSuperatoms
          showLonePairs={false}
          showHbdHbaBadges={false}
          showFormalCharges
        />
      </svg>
    </div>
  );
};

export const FavoritesPopover: React.FC<FavoritesPopoverProps> = ({
  onClose,
  onOpenSubstanceLibrary,
}) => {
  const favoriteEntries = useWorkspaceStore((s) => s.favoriteEntries);
  const removeFavoriteEntry = useWorkspaceStore((s) => s.removeFavoriteEntry);
  const updateFavoriteEntryMeta = useWorkspaceStore((s) => s.updateFavoriteEntryMeta);
  const restoreFavoriteEntry = useWorkspaceStore((s) => s.restoreFavoriteEntry);
  const favoriteActiveSelection = useWorkspaceStore((s) => s.favoriteActiveSelection);
  const exportFavoritesJson = useWorkspaceStore((s) => s.exportFavoritesJson);
  const importFavoritesJson = useWorkspaceStore((s) => s.importFavoritesJson);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'all' | FavoriteEntryKind>('all');
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftFolder, setDraftFolder] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [notice, setNotice] = useState('');

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: favoriteEntries.length };
    for (const e of favoriteEntries) {
      c[e.kind] = (c[e.kind] ?? 0) + 1;
    }
    return c;
  }, [favoriteEntries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...favoriteEntries]
      .filter((e) => (tab === 'all' ? true : e.kind === tab))
      .filter((e) => {
        if (!q) return true;
        return (
          e.title.toLowerCase().includes(q) ||
          (e.subtitle ?? '').toLowerCase().includes(q) ||
          (e.folder ?? '').toLowerCase().includes(q) ||
          (e.note ?? '').toLowerCase().includes(q) ||
          (e.kind === 'substance' && (e.payload.smiles ?? '').toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
  }, [favoriteEntries, tab, query]);

  const handleExport = async () => {
    const json = exportFavoritesJson();
    await saveTextFile('carbene-favorites.json', 'Carbene 收藏夹备份 (.json)', ['json'], json);
    setNotice(`已导出 ${favoriteEntries.length} 项收藏`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importFavoritesJson(text);
      setNotice(res.message);
    } catch {
      setNotice('读取收藏夹文件失败');
    }
  };

  const handleSaveMeta = (id: string) => {
    updateFavoriteEntryMeta(id, {
      folder: draftFolder.trim() || undefined,
      note: draftNote.trim() || undefined,
    });
    setEditingId(null);
  };

  return (
    <div className="cb-bauhaus-card w-[440px] max-w-[calc(100vw-24px)] max-h-[76vh] flex flex-col bg-[var(--cb-surface)] text-[var(--cb-ink)] border border-[color:var(--cb-border)] text-xs font-sans shadow-2xl">
      {/* Header */}
      <div className="px-3 py-2 border-b border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-[var(--cb-ink)]">收藏库</span>
          <span className="font-mono text-[10px] text-[var(--cb-ink-muted)]">
            {favoriteEntries.length} 项 · 独立备份
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const res = favoriteActiveSelection();
              setNotice(res.message);
            }}
            className="cb-btn-primary inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
            title="智能收藏当前选中物质卡片、反应箭头/片段，或未选中时收藏当前反应条件"
          >
            <Plus className="w-3 h-3" />
            收藏当前
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            title="关闭收藏夹"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Category tabs + search */}
      <div className="px-2.5 pt-2 pb-1.5 border-b border-[color:var(--cb-border)] space-y-1.5 shrink-0">
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
          {KIND_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2 py-1 text-[11px] whitespace-nowrap border transition-colors ${
                  active
                    ? 'cb-block-active font-semibold'
                    : 'border-transparent text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] hover:bg-[var(--cb-surface-alt)]'
                }`}
              >
                {t.label}
                {(counts[t.id] ?? 0) > 0 && (
                  <span className="ml-1 font-mono text-[10px] opacity-80">{counts[t.id]}</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)]">
          <Search className="w-3 h-3 text-[var(--cb-ink-muted)] shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选名称、分组、备注或 SMILES…"
            className="flex-1 min-w-0 bg-transparent text-[11px] text-[var(--cb-ink)] placeholder:text-[var(--cb-ink-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        {notice && (
          <div className="px-2 py-1 text-[10px] cb-bg-accent-soft cb-text-accent border cb-border-accent-soft truncate">
            {notice}
          </div>
        )}
      </div>

      {/* Entry list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filtered.length === 0 ? (
          <div className="py-8 px-4 text-center text-[var(--cb-ink-muted)] space-y-1.5">
            <div className="text-[12px] font-medium">暂无匹配收藏</div>
            <div className="text-[10px] leading-relaxed">
              支持收藏自绘物质（含结构快照）、反应与路线、反应条件预设、百科图谱与草稿纸内容；
              已收藏记录独立保存至 data/favorites.json，删除原项目或画布后仍永久保留。
            </div>
          </div>
        ) : (
          filtered.map((entry) => {
            const meta = KIND_META[entry.kind];
            const isEditing = editingId === entry.id;
            return (
              <div
                key={entry.id}
                className="border border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)]/55 hover:bg-[var(--cb-surface-alt)] p-2 transition-colors group"
              >
                <div className="flex items-start gap-2">
                  {entry.kind === 'substance' ? (
                    <MiniMolThumb entry={entry} />
                  ) : (
                    <div className="w-9 h-9 shrink-0 flex items-center justify-center border border-[color:var(--cb-border)] bg-[var(--cb-surface)] text-[var(--cb-ink-muted)]">
                      {meta.icon}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      void restoreFavoriteEntry(entry.id);
                      if (entry.kind === 'atlas' || entry.kind === 'scratchpad') {
                        onClose();
                      } else {
                        setNotice(`已恢复/应用「${entry.title}」`);
                      }
                    }}
                    className="flex-1 min-w-0 text-left space-y-0.5"
                    title={
                      entry.kind === 'substance'
                        ? '点击添加到画布'
                        : entry.kind === 'reaction'
                          ? '点击整组铺开到画布'
                          : entry.kind === 'condition'
                            ? '点击应用到当前条件栏'
                            : entry.kind === 'atlas'
                              ? '点击打开百科图谱'
                              : '点击恢复/追加到当前草稿纸'
                    }
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1 py-0 text-[9px] font-medium border border-[color:var(--cb-border)] bg-[var(--cb-surface)] text-[var(--cb-ink-muted)] shrink-0">
                        {meta.label}
                      </span>
                      <span className="font-semibold text-[11px] text-[var(--cb-ink)] truncate">
                        {entry.title}
                      </span>
                    </div>
                    {entry.subtitle && (
                      <div className="text-[10px] font-mono text-[var(--cb-ink-muted)] truncate">
                        {entry.subtitle}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {entry.folder && (
                        <span className="px-1 py-0 text-[9px] cb-bg-accent-soft cb-text-accent">
                          {entry.folder}
                        </span>
                      )}
                      {entry.note && (
                        <span className="text-[9px] text-[var(--cb-ink-muted)] truncate max-w-[200px]">
                          {entry.note}
                        </span>
                      )}
                      {entry.kind === 'scratchpad' && (
                        <span className="text-[9px] font-mono text-[var(--cb-ink-muted)]">
                          笔记{entry.payload.noteCount} · 卡{entry.payload.cardCount} · 图{entry.payload.imageCount}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateFavoriteEntryMeta(entry.id, { pinned: !entry.pinned })}
                      title={entry.pinned ? '取消置顶' : '置顶'}
                      className={`p-1 transition-colors ${
                        entry.pinned
                          ? 'cb-text-accent'
                          : 'text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] opacity-60 group-hover:opacity-100'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingId(null);
                        } else {
                          setEditingId(entry.id);
                          setDraftFolder(entry.folder ?? '');
                          setDraftNote(entry.note ?? '');
                        }
                      }}
                      title="编辑分组与备注"
                      className="p-1 text-[10px] text-[var(--cb-ink-muted)] hover:text-[var(--cb-ink)] opacity-60 group-hover:opacity-100"
                    >
                      注
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFavoriteEntry(entry.id)}
                      title="移出收藏夹"
                      className="p-1 text-[var(--cb-ink-muted)] hover:cb-text-danger opacity-60 group-hover:opacity-100"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-2 pt-2 border-t border-[color:var(--cb-border)] flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={draftFolder}
                      onChange={(e) => setDraftFolder(e.target.value)}
                      placeholder="分组标签"
                      className="w-24 px-1.5 py-0.5 text-[10px] border border-[color:var(--cb-border)] bg-[var(--cb-surface)] text-[var(--cb-ink)] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      placeholder="备注说明"
                      className="flex-1 min-w-[120px] px-1.5 py-0.5 text-[10px] border border-[color:var(--cb-border)] bg-[var(--cb-surface)] text-[var(--cb-ink)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveMeta(entry.id)}
                      className="cb-btn-primary px-2 py-0.5 text-[10px]"
                    >
                      保存
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-2.5 py-1.5 border-t border-[color:var(--cb-border)] bg-[var(--cb-surface-alt)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[10px]"
            title="独立导出收藏夹 JSON"
          >
            <Download className="w-3 h-3" />
            导出收藏夹
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[10px]"
            title="导入收藏夹 JSON（合并去重）"
          >
            <Upload className="w-3 h-3" />
            导入
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenSubstanceLibrary();
          }}
          className="text-[11px] font-medium cb-text-accent hover:underline"
        >
          打开物质库
        </button>
      </div>
    </div>
  );
};
