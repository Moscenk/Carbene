import React, { useEffect, useMemo, useState } from 'react';
import { Atom, BookOpen, Check, Copy, Filter, GitBranch, Search } from 'lucide-react';

export interface RxnInsightClassDef {
  id: string;
  name_zh: string;
  name_en: string;
  short_circuit_rank: number;
}

export interface ReactionConditionSpec {
  temp_k_range?: [number, number] | null;
  catalyst_smarts?: string | null;
  reagent_roles?: string[];
  solvent_class?: string | null;
  ph_range?: [number, number] | null;
}

export interface ReactionTypeEntry {
  id: string;
  name_zh: string;
  name_en: string;
  rxno_id?: string | null;
  rxn_insight_class: string;
  order_priority: number;
  smirks: string;
  stoichiometry_byproducts: string[];
  stereo_policy: string;
  r_matrix_sig: string[];
  required_conditions: ReactionConditionSpec;
  quantum_checks: 'eht_fmo' | 'gem' | 'eht_fmo+gem';
  atlas_id?: string | null;
  example_equation: string;
  notes_zh: string;
  source: string;
  license: string;
}

interface ReactionTypesKbPayload {
  schema_version: string;
  taxonomy_backbone: string;
  priority_policy: string;
  classes: RxnInsightClassDef[];
  reactions: ReactionTypeEntry[];
}

const QUANTUM_LABELS: Record<ReactionTypeEntry['quantum_checks'], { label: string; desc: string }> = {
  'eht_fmo+gem': { label: 'EHT-FMO + GEM', desc: '前线轨道对称/亲核-亲电位点 + 吉布斯自由能双重验算' },
  eht_fmo: { label: 'EHT-FMO', desc: '扩展 Hückel 前线轨道（HOMO/LUMO）与选择性验算' },
  gem: { label: 'GEM 热力学', desc: '吉布斯自由能最小化与元素/电荷守恒验算' },
};

const STEREO_LABELS: Record<string, string> = {
  retain: '构型保持 (Retain)',
  invert: '构型翻转 (Invert / Walden)',
  racemize: '外消旋化 (Racemize)',
  syn: '顺式加成 (Syn)',
  anti: '反式共平面 (Anti)',
  e_selective: '反式优先 (E-selective)',
  none: '无特定立体要求',
};

let cachedKb: ReactionTypesKbPayload | null = null;

function resolveKbUrl(): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
  return `${base.replace(/\/+$/, '')}/data/kb/reactions/reaction_types.json`;
}

export const ReactionTypesViewer: React.FC<{
  initialQuery?: string;
  onOpenAtlas?: (atlasId: string) => void;
}> = ({ initialQuery = '', onOpenAtlas }) => {
  const [kb, setKb] = useState<ReactionTypesKbPayload | null>(cachedKb);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [classFilter, setClassFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedSmirks, setCopiedSmirks] = useState(false);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (cachedKb) {
      setKb(cachedKb);
      return;
    }
    let cancelled = false;
    fetch(resolveKbUrl())
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<ReactionTypesKbPayload>;
      })
      .then((data) => {
        cachedKb = data;
        if (!cancelled) setKb(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const classMap = useMemo(() => {
    const m = new Map<string, RxnInsightClassDef>();
    for (const c of kb?.classes ?? []) m.set(c.id, c);
    return m;
  }, [kb]);

  const classCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of kb?.reactions ?? []) {
      counts.set(r.rxn_insight_class, (counts.get(r.rxn_insight_class) ?? 0) + 1);
    }
    return counts;
  }, [kb]);

  const filtered = useMemo(() => {
    const list = kb?.reactions ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((r) => {
      if (classFilter !== 'all' && r.rxn_insight_class !== classFilter) return false;
      if (!q) return true;
      return (
        r.name_zh.toLowerCase().includes(q) ||
        r.name_en.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.smirks.toLowerCase().includes(q) ||
        r.example_equation.toLowerCase().includes(q) ||
        r.notes_zh.toLowerCase().includes(q) ||
        (r.rxno_id?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [kb, query, classFilter]);

  const active = useMemo(() => {
    if (selectedId) {
      const hit = filtered.find((r) => r.id === selectedId);
      if (hit) return hit;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedId]);

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-slate-400">
        反应类型表加载失败：{error}
      </div>
    );
  }

  if (!kb) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-slate-400">
        正在加载 Rxn-INSIGHT 声明式反应类型表…
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="p-3 border-b border-slate-800 space-y-2 bg-slate-950/50">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索反应类型名、RXNO 编号、SMIRKS 或反应式（如 Suzuki、RXNO:0000060、酯化）"
              className="cb-search-input w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:cb-border-accent"
            />
          </div>
          <span className="cb-pill-accent px-2 py-0.5 rounded font-mono text-[11px] shrink-0">
            {filtered.length} / {kb.reactions.length} 条 · Rxn-INSIGHT 10+1
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Filter className="w-3 h-3 text-slate-400 shrink-0" />
          <button
            type="button"
            onClick={() => setClassFilter('all')}
            className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
              classFilter === 'all'
                ? 'cb-pill-accent border-transparent font-medium'
                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-slate-500'
            }`}
          >
            全部 ({kb.reactions.length})
          </button>
          {kb.classes.map((c) => {
            const count = classCounts.get(c.id) ?? 0;
            const isSelected = classFilter === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setClassFilter(c.id)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                  isSelected
                    ? 'cb-pill-accent border-transparent font-medium'
                    : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-slate-500'
                }`}
                title={`${c.name_en} (短路优先级 #${c.short_circuit_rank})`}
              >
                {c.name_zh} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 grid grid-cols-12 min-h-0">
        <div className="col-span-5 border-r border-slate-800 overflow-y-auto divide-y divide-slate-800/60">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-slate-400">未匹配到符合条件的反应类型。</div>
          ) : (
            filtered.map((item) => {
              const isSelected = active?.id === item.id;
              const cls = classMap.get(item.rxn_insight_class);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left px-3 py-2.5 transition-colors ${
                    isSelected ? 'bg-slate-800 border-l-2 cb-border-accent' : 'hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-100 truncate">{item.name_zh}</span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">P{item.order_priority}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">{item.name_en}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {cls && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-300">
                        {cls.name_zh}
                      </span>
                    )}
                    {item.rxno_id && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-sky-300">
                        {item.rxno_id}
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-emerald-300">
                      {QUANTUM_LABELS[item.quantum_checks].label}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="col-span-7 overflow-y-auto p-4 space-y-4">
          {!active ? (
            <div className="text-slate-400 text-center py-12">请从左侧选择一条反应类型查看详情。</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">{active.name_zh}</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">{active.name_en}</p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="cb-pill-accent px-2 py-0.5 rounded text-[11px]">
                      {classMap.get(active.rxn_insight_class)?.name_zh ?? active.rxn_insight_class}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">
                      拓扑优先级 #{active.order_priority}
                    </span>
                    {active.rxno_id && (
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-[11px]">
                        {active.rxno_id}
                      </span>
                    )}
                  </div>
                </div>
                {active.atlas_id && onOpenAtlas && (
                  <button
                    type="button"
                    onClick={() => onOpenAtlas(active.atlas_id!)}
                    className="cb-btn-crisp inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px]"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    查看弯箭头机理图谱
                  </button>
                )}
              </div>

              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-400">代表反应式</div>
                <div className="text-xs font-mono text-slate-100">{active.example_equation}</div>
              </div>

              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400">原子映射 SMIRKS 模板</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(active.smirks);
                      setCopiedSmirks(true);
                      setTimeout(() => setCopiedSmirks(false), 1500);
                    }}
                    className="cb-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px]"
                  >
                    {copiedSmirks ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedSmirks ? '已复制' : '复制 SMIRKS'}
                  </button>
                </div>
                <code className="block text-[11px] font-mono text-sky-300 break-all bg-slate-900 px-2.5 py-2 rounded border border-slate-800">
                  {active.smirks}
                </code>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <Atom className="w-3.5 h-3.5 text-emerald-400" />
                    Tier 3 量子/热力学验算契约
                  </div>
                  <div className="text-xs font-semibold text-emerald-300">
                    {QUANTUM_LABELS[active.quantum_checks].label}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {QUANTUM_LABELS[active.quantum_checks].desc}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <GitBranch className="w-3.5 h-3.5 text-sky-400" />
                    立体化学与守恒副产物
                  </div>
                  <div className="text-xs text-slate-100">
                    {STEREO_LABELS[active.stereo_policy] ?? active.stereo_policy}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    显式副产物：{active.stoichiometry_byproducts.length > 0 ? active.stoichiometry_byproducts.join(' + ') : '无（原子经济性 100%）'}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-2">
                <div className="text-[11px] font-medium text-slate-300">Ugi R-矩阵键变签名与典型条件</div>
                <div className="flex flex-wrap gap-1.5">
                  {active.r_matrix_sig.map((sig, idx) => (
                    <span key={`${sig}-${idx}`} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-amber-300">
                      {sig}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 pt-1">
                  {active.required_conditions.temp_k_range && (
                    <div>
                      温度窗口：{Math.round(active.required_conditions.temp_k_range[0] - 273.15)}–
                      {Math.round(active.required_conditions.temp_k_range[1] - 273.15)} °C (
                      {active.required_conditions.temp_k_range[0]}–{active.required_conditions.temp_k_range[1]} K)
                    </div>
                  )}
                  {active.required_conditions.solvent_class && (
                    <div>溶剂体系：{active.required_conditions.solvent_class}</div>
                  )}
                  {active.required_conditions.catalyst_smarts && (
                    <div className="font-mono">催化中心：{active.required_conditions.catalyst_smarts}</div>
                  )}
                  {active.required_conditions.ph_range && (
                    <div>
                      最优 pH：{active.required_conditions.ph_range[0]}–{active.required_conditions.ph_range[1]}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-300">机理要点与开源溯源</div>
                <p className="text-xs text-slate-200 leading-relaxed">{active.notes_zh}</p>
                <div className="text-[11px] text-slate-400 pt-1 font-mono">
                  Source: {active.source} · License: {active.license} · KB v{kb.schema_version}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
