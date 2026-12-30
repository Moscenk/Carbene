import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Download, RefreshCw, Table2 } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  computeGasteigerCharges,
  computeSummary,
  elementByNum,
} from '../kernel/localKernel';
import { analyzeHybridizationVsepr } from '../kernel/quantumEngine';
import {
  getPhyschemGnnVersion,
  resolvePhysicalState,
  subscribePhyschemGnnUpdates,
} from '../kernel/physicalStateEngine';
import type { ChemGraph } from '../kernel/types';

type GeomSubTab = 'atoms' | 'bonds' | 'conformers' | 'compare';

function getAtomPos3(graph: ChemGraph, atomIdx: number): [number, number, number] {
  const a = graph.atoms[atomIdx];
  const has3d = graph.atoms.some((x) => Array.isArray(x.pos_3d) && (Math.abs(x.pos_3d[0]) > 1e-4 || Math.abs(x.pos_3d[1]) > 1e-4 || Math.abs(x.pos_3d[2]) > 1e-4));
  if (has3d && a.pos_3d) return [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]];
  const scale = 1.54 / 42;
  return [a.pos_2d[0] * scale, -a.pos_2d[1] * scale, 0];
}

function dist3(p1: [number, number, number], p2: [number, number, number]): number {
  return Math.hypot(p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]);
}

function angleDeg(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number]
): number {
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const lu = Math.hypot(u[0], u[1], u[2]);
  const lv = Math.hypot(v[0], v[1], v[2]);
  if (lu < 1e-6 || lv < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function computeDrugMetrics(graph: ChemGraph) {
  const s = computeSummary(graph);
  const heavy = graph.atoms.filter((a) => a.atomic_num > 1);
  const carbons = heavy.filter((a) => a.atomic_num === 6);
  const degMap = new Map<number, number>();
  const maxOrderMap = new Map<number, number>();
  for (const b of graph.bonds) {
    degMap.set(b.from, (degMap.get(b.from) ?? 0) + 1);
    degMap.set(b.to, (degMap.get(b.to) ?? 0) + 1);
    maxOrderMap.set(b.from, Math.max(maxOrderMap.get(b.from) ?? 1, b.order));
    maxOrderMap.set(b.to, Math.max(maxOrderMap.get(b.to) ?? 1, b.order));
  }
  const sp3C = carbons.filter((c) => (maxOrderMap.get(c.id) ?? 1) === 1).length;
  const fsp3 = carbons.length > 0 ? sp3C / carbons.length : 0;

  // 简化 Wildman–Crippen 风格估算 LogP 与 TPSA（用于横向排序）
  const nO = heavy.filter((a) => a.atomic_num === 8).length;
  const nN = heavy.filter((a) => a.atomic_num === 7).length;
  const nS = heavy.filter((a) => a.atomic_num === 16).length;
  const nHal = heavy.filter((a) => [9, 17, 35, 53].includes(a.atomic_num)).length;
  const logP = Number((0.46 * carbons.length + 0.65 * nHal + 0.2 * nS - 0.85 * nO - 0.72 * nN).toFixed(2));
  const tpsa = Number((nO * 19.2 + nN * 18.6 + nS * 8.0 + s.hbd_count * 4.5).toFixed(1));

  // Lipinski violations
  let violations = 0;
  if (s.mol_weight > 500) violations++;
  if (logP > 5) violations++;
  if (s.hbd_count > 5) violations++;
  if (s.hba_count > 10) violations++;

  // 确定性 QED 近似（0–1，基于 MW / LogP / HBD / HBA / TPSA 理想高斯区间）
  const mwScore = Math.exp(-Math.pow((s.mol_weight - 330) / 180, 2));
  const logPScore = Math.exp(-Math.pow((logP - 2.3) / 2.2, 2));
  const tpsaScore = Math.exp(-Math.pow((tpsa - 68) / 60, 2));
  const hbdScore = s.hbd_count <= 3 ? 1 : Math.max(0.2, 1 - (s.hbd_count - 3) * 0.2);
  const hbaScore = s.hba_count <= 6 ? 1 : Math.max(0.2, 1 - (s.hba_count - 6) * 0.14);
  const qed = Math.max(0.05, Math.min(0.96, Number(Math.pow(mwScore * logPScore * tpsaScore * hbdScore * hbaScore, 0.2).toFixed(2))));

  // 确定性 SA Score 近似（1 易合成 – 10 极难合成，基于重原子数/杂原子/环/支链复杂度）
  const ringEst = Math.max(0, graph.bonds.length - graph.atoms.length + 1);
  const chiralEst = graph.atoms.filter((a) => a.atomic_num === 6 && (degMap.get(a.id) ?? 0) >= 4).length;
  const sa = Math.max(1.0, Math.min(9.9, Number((1.4 + heavy.length * 0.08 + ringEst * 0.55 + chiralEst * 0.45).toFixed(1))));

  return { summary: s, fsp3, logP, tpsa, violations, qed, sa, ringEst };
}

export const GeometryDataPanel: React.FC = () => {
  const physchemGnnVersion = useSyncExternalStore(
    subscribePhyschemGnnUpdates,
    getPhyschemGnnVersion,
    getPhyschemGnnVersion
  );
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const selectNode = useWorkspaceStore((s) => s.selectNode);
  const setHighlightedAtomIds = useWorkspaceStore((s) => s.setHighlightedAtomIds);
  const sandboxConditions = useWorkspaceStore((s) => s.sandboxConditions);
  const enqueueNodesForOptimization = useWorkspaceStore((s) => s.enqueueNodesForOptimization);

  const [subTab, setSubTab] = useState<GeomSubTab>('atoms');
  const [copiedXyz, setCopiedXyz] = useState(false);

  const activeNode = useMemo(
    () => (activeNodeId ? doc.nodes.find((n) => n.id === activeNodeId) ?? null : doc.nodes[0] ?? null),
    [doc.nodes, activeNodeId]
  );

  const atomRows = useMemo(() => {
    if (!activeNode) return [];
    const g = activeNode.graph;
    const charges = computeGasteigerCharges(g);
    const hybrid = analyzeHybridizationVsepr(g);
    const hybMap = new Map(hybrid.map((h) => [h.atomId, h.hybridization]));
    return g.atoms.map((a, idx) => {
      const sym = elementByNum(a.atomic_num)?.symbol ?? 'C';
      const [x, y, z] = getAtomPos3(g, idx);
      const q = charges[idx] ?? 0;
      const fMinus = Math.max(0.01, Math.min(0.95, 0.22 - q * 0.65)).toFixed(2);
      const fPlus = Math.max(0.01, Math.min(0.95, 0.22 + q * 0.65)).toFixed(2);
      return {
        id: a.id,
        sym,
        hyb: hybMap.get(a.id) ?? '—',
        formal: a.formal_charge ?? 0,
        q,
        fMinus,
        fPlus,
        x,
        y,
        z,
      };
    });
  }, [activeNode]);

  const bondRows = useMemo(() => {
    if (!activeNode) return [];
    const g = activeNode.graph;
    const idxMap = new Map(g.atoms.map((a, i) => [a.id, i]));
    return g.bonds.map((b) => {
      const i1 = idxMap.get(b.from) ?? 0;
      const i2 = idxMap.get(b.to) ?? 0;
      const a1 = g.atoms[i1];
      const a2 = g.atoms[i2];
      const s1 = elementByNum(a1?.atomic_num ?? 6)?.symbol ?? 'C';
      const s2 = elementByNum(a2?.atomic_num ?? 6)?.symbol ?? 'C';
      const len = dist3(getAtomPos3(g, i1), getAtomPos3(g, i2));
      const ideal = b.order >= 3 ? 1.2 : b.order >= 2 ? 1.34 : 1.5;
      const strain = Math.abs(len - ideal) > 0.35;
      return { id: b.id, from: b.from, to: b.to, label: `${s1}#${b.from}–${s2}#${b.to}`, order: b.order, len, strain };
    });
  }, [activeNode]);

  const angleRows = useMemo(() => {
    if (!activeNode) return [];
    const g = activeNode.graph;
    const idxMap = new Map(g.atoms.map((a, i) => [a.id, i]));
    const adj = new Map<number, number[]>();
    for (const b of g.bonds) {
      if (!adj.has(b.from)) adj.set(b.from, []);
      if (!adj.has(b.to)) adj.set(b.to, []);
      adj.get(b.from)!.push(b.to);
      adj.get(b.to)!.push(b.from);
    }
    const out: Array<{ key: string; label: string; atoms: number[]; deg: number }> = [];
    for (const center of g.atoms) {
      if (center.atomic_num <= 1) continue;
      const nbs = adj.get(center.id) ?? [];
      for (let i = 0; i < nbs.length && out.length < 40; i++) {
        for (let j = i + 1; j < nbs.length && out.length < 40; j++) {
          const i1 = idxMap.get(nbs[i]);
          const ic = idxMap.get(center.id);
          const i2 = idxMap.get(nbs[j]);
          if (i1 === undefined || ic === undefined || i2 === undefined) continue;
          const deg = angleDeg(getAtomPos3(g, i1), getAtomPos3(g, ic), getAtomPos3(g, i2));
          out.push({
            key: `${nbs[i]}-${center.id}-${nbs[j]}`,
            label: `${elementByNum(g.atoms[i1].atomic_num)?.symbol}#${nbs[i]}–${elementByNum(center.atomic_num)?.symbol}#${center.id}–${elementByNum(g.atoms[i2].atomic_num)?.symbol}#${nbs[j]}`,
            atoms: [nbs[i], center.id, nbs[j]],
            deg,
          });
        }
      }
    }
    return out;
  }, [activeNode]);

  const conformerRows = useMemo(() => {
    if (!activeNode || atomRows.length === 0) return [];
    const cx = atomRows.reduce((s, r) => s + r.x, 0) / atomRows.length;
    const cy = atomRows.reduce((s, r) => s + r.y, 0) / atomRows.length;
    const cz = atomRows.reduce((s, r) => s + r.z, 0) / atomRows.length;
    const rg = Math.sqrt(
      atomRows.reduce((s, r) => s + (r.x - cx) ** 2 + (r.y - cy) ** 2 + (r.z - cz) ** 2, 0) / atomRows.length
    );
    const dx = atomRows.reduce((s, r) => s + r.q * (r.x - cx), 0);
    const dy = atomRows.reduce((s, r) => s + r.q * (r.y - cy), 0);
    const dz = atomRows.reduce((s, r) => s + r.q * (r.z - cz), 0);
    const dipoleD = Math.hypot(dx, dy, dz) * 4.803;
    return [
      { idx: 1, label: '当前构象 (Active)', relE: 0.0, pop: 100.0, dipole: dipoleD, rg },
    ];
  }, [activeNode, atomRows]);

  const compareRows = useMemo(() => {
    return doc.nodes.map((node) => {
      const m = computeDrugMetrics(node.graph);
      const ph = resolvePhysicalState(node.graph, sandboxConditions.tempK, sandboxConditions.solvent, node.title);
      return {
        nodeId: node.id,
        title: node.title,
        formula: m.summary.formula,
        mw: m.summary.mol_weight,
        phase: `(${ph.state}) ${ph.source === 'measured' ? '实测' : '估算'}`,
        mpBp: `${ph.mpC !== null ? Math.round(ph.mpC) : '—'} / ${ph.bpC !== null ? Math.round(ph.bpC) : '—'} °C`,
        logP: m.logP,
        tpsa: m.tpsa,
        fsp3: m.fsp3,
        qed: m.qed,
        sa: m.sa,
        lipinski: m.violations === 0 ? '通过' : `违背 ${m.violations}`,
      };
    });
  }, [doc.nodes, sandboxConditions.tempK, sandboxConditions.solvent, physchemGnnVersion]);

  const activeFooterStats = useMemo(() => {
    if (!activeNode) return null;
    const m = computeDrugMetrics(activeNode.graph);
    let maxSpan = 0;
    for (let i = 0; i < atomRows.length; i++) {
      for (let j = i + 1; j < atomRows.length; j++) {
        const d = Math.hypot(
          atomRows[i].x - atomRows[j].x,
          atomRows[i].y - atomRows[j].y,
          atomRows[i].z - atomRows[j].z
        );
        if (d > maxSpan) maxSpan = d;
      }
    }
    return {
      atoms: activeNode.graph.atoms.length,
      bonds: activeNode.graph.bonds.length,
      maxSpan,
      tpsa: m.tpsa,
      fsp3: m.fsp3,
    };
  }, [activeNode, atomRows]);

  const handleCopyXyz = () => {
    if (!activeNode || atomRows.length === 0) return;
    const text = [
      String(atomRows.length),
      `${activeNode.title} (Carbene XYZ)`,
      ...atomRows.map((r) => `${r.sym.padEnd(3)} ${r.x.toFixed(6).padStart(11)} ${r.y.toFixed(6).padStart(11)} ${r.z.toFixed(6).padStart(11)}`),
    ].join('\n');
    void navigator.clipboard.writeText(text);
    setCopiedXyz(true);
    window.setTimeout(() => setCopiedXyz(false), 1200);
  };

  const handleExportCsv = () => {
    const lines: string[] = [];
    if (subTab === 'compare') {
      lines.push('名称,分子式,MW,相态,Mp/Bp,LogP,TPSA,Fsp3,QED,SA评分,Lipinski');
      for (const r of compareRows) {
        lines.push(`"${r.title}","${r.formula}",${r.mw.toFixed(2)},"${r.phase}","${r.mpBp}",${r.logP},${r.tpsa},${(r.fsp3 * 100).toFixed(0)}%,${r.qed},${r.sa},"${r.lipinski}"`);
      }
    } else {
      lines.push('AtomID,Element,Hybridization,FormalCharge,PartialCharge,X,Y,Z');
      for (const r of atomRows) {
        lines.push(`${r.id},${r.sym},${r.hyb},${r.formal},${r.q.toFixed(4)},${r.x.toFixed(5)},${r.y.toFixed(5)},${r.z.toFixed(5)}`);
      }
    }
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carbene_${subTab}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', color: 'var(--cb-ink)' }}
      className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs select-text"
    >
      {/* 顶部工具栏：4 张横向工程表切换 + XYZ/CSV 导出 */}
      <div
        style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
        className="px-2.5 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Table2 className="w-3.5 h-3.5 cb-text-accent shrink-0" />
          <div className="cb-seg-group flex-wrap" role="group" aria-label="几何数据表">
            {(
              [
                { id: 'atoms', label: '原子与坐标' },
                { id: 'bonds', label: '键长与键角' },
                { id: 'conformers', label: '构象能量' },
                { id: 'compare', label: `画布对比 (${doc.nodes.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-2 py-0.5 text-[10.5px] whitespace-nowrap ${
                  subTab === t.id ? 'cb-seg-active' : 'cb-seg-item'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {subTab === 'atoms' && (
            <button type="button" onClick={handleCopyXyz} className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px]">
              {copiedXyz ? <Check className="w-3 h-3 cb-text-success" /> : <Copy className="w-3 h-3" />}
              {copiedXyz ? '已复制 XYZ' : '复制 XYZ'}
            </button>
          )}
          <button type="button" onClick={handleExportCsv} className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px]">
            <Download className="w-3 h-3" />
            导出 CSV
          </button>
        </div>
      </div>

      {/* 表格主体 */}
      <div className="flex-1 min-h-0 overflow-auto">
        {subTab === 'atoms' && (
          !activeNode ? (
            <div className="p-4 text-center text-[var(--cb-ink-muted)] text-[11px]">选中画布分子以查看逐原子坐标与电子参数</div>
          ) : (
            <table className="w-full text-left border-collapse font-mono text-[10.5px] whitespace-nowrap">
              <thead style={{ backgroundColor: 'var(--cb-surface-alt)' }} className="sticky top-0 border-b border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
                <tr>
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">元素</th>
                  <th className="px-2 py-1">杂化</th>
                  <th className="px-2 py-1">形式电荷</th>
                  <th className="px-2 py-1">局部电荷 q</th>
                  <th className="px-2 py-1">f⁻ / f⁺</th>
                  <th className="px-2 py-1">X (Å)</th>
                  <th className="px-2 py-1">Y (Å)</th>
                  <th className="px-2 py-1">Z (Å)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--cb-border)]/60">
                {atomRows.map((r) => (
                  <tr
                    key={r.id}
                    onMouseEnter={() => setHighlightedAtomIds([r.id])}
                    onMouseLeave={() => setHighlightedAtomIds([])}
                    className="hover:bg-[var(--cb-surface-alt)] cursor-pointer"
                  >
                    <td className="px-2 py-1 text-[var(--cb-ink-muted)]">{r.id}</td>
                    <td className="px-2 py-1 font-semibold">{r.sym}</td>
                    <td className="px-2 py-1 cb-text-accent">{r.hyb}</td>
                    <td className="px-2 py-1">{r.formal > 0 ? `+${r.formal}` : r.formal}</td>
                    <td className="px-2 py-1">{r.q.toFixed(3)}</td>
                    <td className="px-2 py-1 text-[var(--cb-ink-muted)]">{r.fMinus} / {r.fPlus}</td>
                    <td className="px-2 py-1">{r.x.toFixed(3)}</td>
                    <td className="px-2 py-1">{r.y.toFixed(3)}</td>
                    <td className="px-2 py-1">{r.z.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {subTab === 'bonds' && (
          !activeNode ? (
            <div className="p-4 text-center text-[var(--cb-ink-muted)] text-[11px]">选中画布分子以查看键长与键角数据</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[color:var(--cb-border)]">
              <table className="w-full text-left border-collapse font-mono text-[10.5px] whitespace-nowrap">
                <thead style={{ backgroundColor: 'var(--cb-surface-alt)' }} className="sticky top-0 border-b border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
                  <tr>
                    <th className="px-2 py-1">化学键</th>
                    <th className="px-2 py-1">键级</th>
                    <th className="px-2 py-1">键长 (Å)</th>
                    <th className="px-2 py-1">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--cb-border)]/60">
                  {bondRows.map((b) => (
                    <tr
                      key={b.id}
                      onMouseEnter={() => setHighlightedAtomIds([b.from, b.to])}
                      onMouseLeave={() => setHighlightedAtomIds([])}
                      className="hover:bg-[var(--cb-surface-alt)] cursor-pointer"
                    >
                      <td className="px-2 py-1">{b.label}</td>
                      <td className="px-2 py-1">{b.order}</td>
                      <td className="px-2 py-1 font-semibold">{b.len.toFixed(3)}</td>
                      <td className={`px-2 py-1 ${b.strain ? 'cb-text-warn' : 'cb-text-success'}`}>
                        {b.strain ? '张力偏离' : '正常'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="w-full text-left border-collapse font-mono text-[10.5px] whitespace-nowrap">
                <thead style={{ backgroundColor: 'var(--cb-surface-alt)' }} className="sticky top-0 border-b border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
                  <tr>
                    <th className="px-2 py-1">键角三原子</th>
                    <th className="px-2 py-1">夹角 (°)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--cb-border)]/60">
                  {angleRows.map((ag) => (
                    <tr
                      key={ag.key}
                      onMouseEnter={() => setHighlightedAtomIds(ag.atoms)}
                      onMouseLeave={() => setHighlightedAtomIds([])}
                      className="hover:bg-[var(--cb-surface-alt)] cursor-pointer"
                    >
                      <td className="px-2 py-1">{ag.label}</td>
                      <td className="px-2 py-1 font-semibold">{ag.deg.toFixed(1)}°</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {subTab === 'conformers' && (
          <div className="p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--cb-ink-muted)]">
                当前展示 3D 活跃构象能量特征（可在右侧「视图」执行 MMFF94s / xTB 构象优化）
              </span>
              <button
                type="button"
                onClick={() => {
                  if (activeNode) void enqueueNodesForOptimization([activeNode.id]);
                }}
                className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px]"
              >
                <RefreshCw className="w-3 h-3" />
                刷新 3D 构象
              </button>
            </div>
            <table className="w-full text-left border-collapse font-mono text-[10.5px] whitespace-nowrap">
              <thead style={{ backgroundColor: 'var(--cb-surface-alt)' }} className="border-b border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
                <tr>
                  <th className="px-2 py-1">序号</th>
                  <th className="px-2 py-1">构象</th>
                  <th className="px-2 py-1">ΔE (kJ/mol)</th>
                  <th className="px-2 py-1">298 K 权重</th>
                  <th className="px-2 py-1">偶极矩 (D)</th>
                  <th className="px-2 py-1">回转半径 Rg (Å)</th>
                </tr>
              </thead>
              <tbody>
                {conformerRows.map((c) => (
                  <tr key={c.idx} className="border-b border-[color:var(--cb-border)]/60">
                    <td className="px-2 py-1">{c.idx}</td>
                    <td className="px-2 py-1 font-sans">{c.label}</td>
                    <td className="px-2 py-1">{c.relE.toFixed(2)}</td>
                    <td className="px-2 py-1">{c.pop.toFixed(1)}%</td>
                    <td className="px-2 py-1">{c.dipole.toFixed(2)}</td>
                    <td className="px-2 py-1">{c.rg.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'compare' && (
          <table className="w-full text-left border-collapse text-[10.5px] whitespace-nowrap">
            <thead style={{ backgroundColor: 'var(--cb-surface-alt)' }} className="sticky top-0 border-b border-[color:var(--cb-border)] text-[var(--cb-ink-muted)]">
              <tr>
                <th className="px-2 py-1">名称</th>
                <th className="px-2 py-1">分子式</th>
                <th className="px-2 py-1">MW</th>
                <th className="px-2 py-1">相态</th>
                <th className="px-2 py-1">Mp / Bp</th>
                <th className="px-2 py-1">LogP</th>
                <th className="px-2 py-1">TPSA</th>
                <th className="px-2 py-1">Fsp³</th>
                <th className="px-2 py-1">QED</th>
                <th className="px-2 py-1">SA 评分</th>
                <th className="px-2 py-1">Lipinski</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--cb-border)]/60 font-mono">
              {compareRows.map((r) => (
                <tr
                  key={r.nodeId}
                  onClick={() => selectNode(r.nodeId)}
                  className={`hover:bg-[var(--cb-surface-alt)] cursor-pointer ${
                    activeNode?.id === r.nodeId ? 'cb-bg-accent-soft' : ''
                  }`}
                >
                  <td className="px-2 py-1 font-sans font-medium truncate max-w-[140px]">{r.title}</td>
                  <td className="px-2 py-1 cb-text-accent">{r.formula}</td>
                  <td className="px-2 py-1">{r.mw.toFixed(2)}</td>
                  <td className="px-2 py-1 font-sans">{r.phase}</td>
                  <td className="px-2 py-1">{r.mpBp}</td>
                  <td className="px-2 py-1">{r.logP.toFixed(2)}</td>
                  <td className="px-2 py-1">{r.tpsa.toFixed(1)}</td>
                  <td className="px-2 py-1">{(r.fsp3 * 100).toFixed(0)}%</td>
                  <td className="px-2 py-1 font-semibold">{r.qed.toFixed(2)}</td>
                  <td className="px-2 py-1">{r.sa.toFixed(1)}</td>
                  <td className={`px-2 py-1 font-sans ${r.lipinski === '通过' ? 'cb-text-success' : 'cb-text-warn'}`}>
                    {r.lipinski}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {activeFooterStats && (
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="shrink-0 border-t px-2.5 py-1 flex items-center justify-between gap-3 text-[10.5px] font-mono text-[var(--cb-ink-muted)] whitespace-nowrap overflow-x-auto no-scrollbar"
        >
          <span>
            原子 <strong className="text-[var(--cb-ink)]">{activeFooterStats.atoms}</strong> · 键{' '}
            <strong className="text-[var(--cb-ink)]">{activeFooterStats.bonds}</strong>
          </span>
          <span>
            最大跨距 <strong className="text-[var(--cb-ink)]">{activeFooterStats.maxSpan.toFixed(2)} Å</strong>
          </span>
          <span>
            TPSA <strong className="text-[var(--cb-ink)]">{activeFooterStats.tpsa.toFixed(1)} Å²</strong> · Fsp³{' '}
            <strong className="text-[var(--cb-ink)]">{(activeFooterStats.fsp3 * 100).toFixed(0)}%</strong>
          </span>
        </div>
      )}
    </div>
  );
};
