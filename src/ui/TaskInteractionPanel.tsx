import React, { useMemo, useState } from 'react';
import { Check, Copy, Cpu, Download, Play, Terminal } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { elementByNum } from '../kernel/localKernel';
import type { ChemGraph } from '../kernel/types';

type QcEngine = 'orca' | 'gaussian' | 'xtb' | 'psi4';
type QcJob = 'opt_freq' | 'opt' | 'ts' | 'tddft' | 'nmr' | 'sp';

const ENGINE_LABELS: Array<{ id: QcEngine; label: string; ext: string }> = [
  { id: 'orca', label: 'ORCA', ext: 'inp' },
  { id: 'gaussian', label: 'Gaussian', ext: 'gjf' },
  { id: 'xtb', label: 'xTB', ext: 'xyz' },
  { id: 'psi4', label: 'Psi4', ext: 'in' },
];

const METHODS = ['B3LYP', 'wB97X-D', 'r2SCAN-3c', 'PBE0', 'MP2', 'GFN2-xTB'];
const BASES = ['def2-SVP', 'def2-TZVP', '6-311+G(d,p)', 'cc-pVTZ'];
const JOBS: Array<{ id: QcJob; label: string }> = [
  { id: 'opt_freq', label: 'Opt+Freq' },
  { id: 'opt', label: 'Opt' },
  { id: 'ts', label: 'TS' },
  { id: 'tddft', label: 'TD-DFT' },
  { id: 'nmr', label: 'NMR' },
  { id: 'sp', label: 'Single Point' },
];
const SOLVENTS = [
  { id: 'gas', label: '气相', orca: '', gau: '', xtb: '', psi4: '' },
  { id: 'water', label: '水 H₂O', orca: 'CPCM(Water)', gau: 'SCRF=(SMD,Solvent=Water)', xtb: '--alpb water', psi4: 'water' },
  { id: 'dcm', label: 'DCM', orca: 'CPCM(CH2Cl2)', gau: 'SCRF=(SMD,Solvent=Dichloromethane)', xtb: '--alpb ch2cl2', psi4: 'dichloromethane' },
  { id: 'thf', label: 'THF', orca: 'CPCM(THF)', gau: 'SCRF=(SMD,Solvent=THF)', xtb: '--alpb thf', psi4: 'thf' },
  { id: 'mecn', label: 'MeCN', orca: 'CPCM(Acetonitrile)', gau: 'SCRF=(SMD,Solvent=Acetonitrile)', xtb: '--alpb acetonitrile', psi4: 'acetonitrile' },
  { id: 'dmso', label: 'DMSO', orca: 'CPCM(DMSO)', gau: 'SCRF=(SMD,Solvent=DMSO)', xtb: '--alpb dmso', psi4: 'dmso' },
  { id: 'toluene', label: '甲苯', orca: 'CPCM(Toluene)', gau: 'SCRF=(SMD,Solvent=Toluene)', xtb: '--alpb toluene', psi4: 'toluene' },
];

function extractCoords(graph: ChemGraph): Array<{ sym: string; x: number; y: number; z: number }> {
  const realAtoms = graph.atoms.filter((a) => a.atomic_num > 0);
  // 若缺失 3D 坐标，按标准 C-C 键长缩放 2D 像素坐标为 Å 兜底
  const has3d = realAtoms.some((a) => Array.isArray(a.pos_3d) && (Math.abs(a.pos_3d[0]) > 1e-4 || Math.abs(a.pos_3d[1]) > 1e-4 || Math.abs(a.pos_3d[2]) > 1e-4));
  let cx = 0;
  let cy = 0;
  if (!has3d && realAtoms.length > 0) {
    for (const a of realAtoms) {
      cx += a.pos_2d[0];
      cy += a.pos_2d[1];
    }
    cx /= realAtoms.length;
    cy /= realAtoms.length;
  }
  const scale = 1.54 / 42;
  return realAtoms.map((a) => {
    const sym = elementByNum(a.atomic_num)?.symbol ?? 'C';
    if (has3d && a.pos_3d) {
      return { sym, x: a.pos_3d[0], y: a.pos_3d[1], z: a.pos_3d[2] };
    }
    return { sym, x: (a.pos_2d[0] - cx) * scale, y: -(a.pos_2d[1] - cy) * scale, z: 0 };
  });
}

function estimateChargeAndMult(graph: ChemGraph): { charge: number; mult: number } {
  let charge = 0;
  let unpaired = 0;
  let totalElectrons = 0;
  for (const a of graph.atoms) {
    if (a.atomic_num <= 0) continue;
    charge += a.formal_charge ?? 0;
    if (typeof a.radical_electrons === 'number' && a.radical_electrons > 0) unpaired += a.radical_electrons;
    totalElectrons += a.atomic_num;
  }
  totalElectrons -= charge;
  if (unpaired === 0 && totalElectrons % 2 !== 0) unpaired = 1;
  return { charge, mult: unpaired + 1 };
}

function buildInputScript(opts: {
  title: string;
  engine: QcEngine;
  method: string;
  basis: string;
  job: QcJob;
  solventId: string;
  charge: number;
  mult: number;
  nprocs: number;
  coords: Array<{ sym: string; x: number; y: number; z: number }>;
}): string {
  const { title, engine, method, basis, job, solventId, charge, mult, nprocs, coords } = opts;
  const solv = SOLVENTS.find((s) => s.id === solventId) ?? SOLVENTS[0];
  const coordLines = coords
    .map((c) => `${c.sym.padEnd(3)} ${c.x.toFixed(6).padStart(11)} ${c.y.toFixed(6).padStart(11)} ${c.z.toFixed(6).padStart(11)}`)
    .join('\n');

  if (engine === 'orca') {
    const jobKw =
      job === 'opt_freq'
        ? 'Opt Freq'
        : job === 'opt'
          ? 'Opt'
          : job === 'ts'
            ? 'OptTS Freq'
            : job === 'tddft'
              ? 'SP'
              : job === 'nmr'
                ? 'NMR'
                : 'SP';
    const methodLine = method === 'r2SCAN-3c' ? `r2SCAN-3c` : method === 'GFN2-xTB' ? `XTB2` : `${method} ${basis}`;
    const tddftBlock = job === 'tddft' ? `\n%tddft\n  nroots 10\n  maxdim 5\nend\n` : '';
    const solvKw = solv.orca ? ` ${solv.orca}` : '';
    return `# Carbene ORCA Input · ${title}\n! ${methodLine} ${jobKw}${solvKw}\n%pal nprocs ${nprocs} end\n%maxcore 2000\n${tddftBlock}* xyz ${charge} ${mult}\n${coordLines}\n*\n`;
  }

  if (engine === 'gaussian') {
    const jobKw =
      job === 'opt_freq'
        ? 'Opt Freq'
        : job === 'opt'
          ? 'Opt'
          : job === 'ts'
            ? 'Opt=(TS,CalcFC,NoEigenTest) Freq'
            : job === 'tddft'
              ? 'TD=(NStates=10)'
              : job === 'nmr'
                ? 'NMR=GIAO'
                : 'SP';
    const solvKw = solv.gau ? ` ${solv.gau}` : '';
    return `%chk=${title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'mol'}.chk\n%nprocshared=${nprocs}\n%mem=4GB\n#p ${method}/${basis} ${jobKw}${solvKw}\n\nCarbene Gaussian Input - ${title}\n\n${charge} ${mult}\n${coordLines}\n\n`;
  }

  if (engine === 'xtb') {
    const jobFlag = job === 'opt_freq' ? '--ohess' : job === 'opt' ? '--opt' : job === 'ts' ? '--opt tight' : '--sp';
    const solvFlag = solv.xtb ? ` ${solv.xtb}` : '';
    return `${coords.length}\n# cmd: xtb input.xyz ${jobFlag} --chrg ${charge} --uhf ${Math.max(0, mult - 1)}${solvFlag} -P ${nprocs}\n${coordLines}\n`;
  }

  // psi4
  const energyFn =
    job === 'opt_freq'
      ? `optimize('${method}/${basis}')\nfreq('${method}/${basis}')`
      : job === 'opt'
        ? `optimize('${method}/${basis}')`
        : `energy('${method}/${basis}')`;
  const solvCfg = solv.psi4 ? `  pcm true\n  pcm_scf_type total\n` : '';
  return `# Carbene Psi4 Input · ${title}\nmemory 4 GB\nset_num_threads(${nprocs})\n\nmolecule mol {\n${charge} ${mult}\n${coordLines}\n}\n\nset {\n  basis ${basis}\n  reference ${mult > 1 ? 'uhf' : 'rhf'}\n${solvCfg}}\n\n${energyFn}\n`;
}

export const TaskInteractionPanel: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const activeTasks = useWorkspaceStore((s) => s.activeTasks);
  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);
  const triggerXtbRefine = useWorkspaceStore((s) => s.triggerXtbRefine);
  const enqueueNodesForOptimization = useWorkspaceStore((s) => s.enqueueNodesForOptimization);
  const setShowEnginesModal = useWorkspaceStore((s) => s.setShowEnginesModal);

  const activeNode = useMemo(
    () => (activeNodeId ? doc.nodes.find((n) => n.id === activeNodeId) ?? null : doc.nodes[0] ?? null),
    [doc.nodes, activeNodeId]
  );

  const [engine, setEngine] = useState<QcEngine>('orca');
  const [method, setMethod] = useState('B3LYP');
  const [basis, setBasis] = useState('def2-SVP');
  const [job, setJob] = useState<QcJob>('opt_freq');
  const [solventId, setSolventId] = useState('gas');
  const [nprocs, setNprocs] = useState(4);
  const [chargeOverride, setChargeOverride] = useState<number | null>(null);
  const [multOverride, setMultOverride] = useState<number | null>(null);
  const [manualDraft, setManualDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const autoCM = useMemo(
    () => (activeNode ? estimateChargeAndMult(activeNode.graph) : { charge: 0, mult: 1 }),
    [activeNode]
  );
  const charge = chargeOverride ?? autoCM.charge;
  const mult = multOverride ?? autoCM.mult;

  const coords = useMemo(() => (activeNode ? extractCoords(activeNode.graph) : []), [activeNode]);

  const generatedScript = useMemo(() => {
    if (!activeNode) return '';
    return buildInputScript({
      title: activeNode.title || 'molecule',
      engine,
      method,
      basis,
      job,
      solventId,
      charge,
      mult,
      nprocs,
      coords,
    });
  }, [activeNode, engine, method, basis, job, solventId, charge, mult, nprocs, coords]);

  const displayScript = manualDraft ?? generatedScript;
  const ext = ENGINE_LABELS.find((e) => e.id === engine)?.ext ?? 'inp';

  const handleDownload = () => {
    if (!displayScript) return;
    const blob = new Blob([displayScript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safe = (activeNode?.title || 'molecule').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    a.download = `${safe}_${engine}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  };

  const handleCopy = () => {
    if (!displayScript) return;
    void navigator.clipboard.writeText(displayScript);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const resetAuto = () => {
    setChargeOverride(null);
    setMultOverride(null);
    setManualDraft(null);
  };

  return (
    <div
      style={{ backgroundColor: 'var(--cb-surface)', color: 'var(--cb-ink)' }}
      className="flex-1 min-h-0 flex flex-col overflow-y-auto p-2.5 gap-2.5 text-xs select-text"
    >
      {/* 实时后台任务状态 */}
      {(computeQueueProgress.active || activeTasks.length > 0) && (
        <div
          style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
          className="border p-2 space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 cb-text-accent">
              <Cpu className="w-3.5 h-3.5" />
              运行中任务
            </span>
            {computeQueueProgress.active && (
              <button
                type="button"
                onClick={cancelComputeQueue}
                className="cb-btn-crisp px-1.5 py-0.5 text-[10px]"
              >
                中止队列
              </button>
            )}
          </div>
          {computeQueueProgress.active && (
            <div className="text-[11px] font-mono text-[var(--cb-ink-muted)]">
              {computeQueueProgress.kind === 'fukui' ? 'Fukui 热图' : '3D 优化'}：{computeQueueProgress.completed}/{computeQueueProgress.total}
            </div>
          )}
          {activeTasks.map((t) => (
            <div key={t.id} className="text-[11px] text-[var(--cb-ink-muted)] truncate">
              • {t.label}{t.detail ? ` — ${t.detail}` : ''}
            </div>
          ))}
        </div>
      )}

      {!activeNode ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-[var(--cb-ink-muted)] px-4">
          <Terminal className="w-7 h-7 opacity-60" />
          <div className="text-xs font-semibold text-[var(--cb-ink)]">未选中分子</div>
          <div className="text-[11px]">选中画布上的任意分子即可实时生成 ORCA / Gaussian / xTB / Psi4 量化输入卡。</div>
        </div>
      ) : (
        <>
          {/* 标题 + 引擎切换（L3 高对比分段开关） */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold truncate max-w-[160px]" title={activeNode.title}>
              {activeNode.title}
            </span>
            <div className="cb-seg-group" role="group" aria-label="量化引擎">
              {ENGINE_LABELS.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    setEngine(e.id);
                    setManualDraft(null);
                  }}
                  className={`px-1.5 py-0.5 text-[10px] font-mono ${
                    engine === e.id ? 'cb-seg-active' : 'cb-seg-item'
                  }`}
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>

          {/* 参数网格 */}
          <div
            style={{ backgroundColor: 'var(--cb-surface-alt)', borderColor: 'var(--cb-border)' }}
            className="grid grid-cols-2 gap-1.5 p-2 border text-[11px]"
          >
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--cb-ink-muted)]">方法 / 泛函</span>
              <select
                value={method}
                onChange={(e) => {
                  setMethod(e.target.value);
                  setManualDraft(null);
                }}
                style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                className="border px-1.5 py-1 text-[11px] font-mono outline-none"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--cb-ink-muted)]">基组</span>
              <select
                value={basis}
                onChange={(e) => {
                  setBasis(e.target.value);
                  setManualDraft(null);
                }}
                style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                className="border px-1.5 py-1 text-[11px] font-mono outline-none"
              >
                {BASES.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--cb-ink-muted)]">任务类型</span>
              <select
                value={job}
                onChange={(e) => {
                  setJob(e.target.value as QcJob);
                  setManualDraft(null);
                }}
                style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                className="border px-1.5 py-1 text-[11px] font-mono outline-none"
              >
                {JOBS.map((j) => (
                  <option key={j.id} value={j.id}>{j.label}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-[var(--cb-ink-muted)]">隐式溶剂</span>
              <select
                value={solventId}
                onChange={(e) => {
                  setSolventId(e.target.value);
                  setManualDraft(null);
                }}
                style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                className="border px-1.5 py-1 text-[11px] outline-none"
              >
                {SOLVENTS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>

            <div className="col-span-2 flex flex-wrap items-center gap-2 pt-0.5">
              <label className="flex items-center gap-1 text-[10px] text-[var(--cb-ink-muted)]">
                电荷
                <input
                  type="number"
                  value={charge}
                  onChange={(e) => {
                    setChargeOverride(Number(e.target.value) || 0);
                    setManualDraft(null);
                  }}
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                  className="w-11 border px-1 py-0.5 font-mono text-[11px] text-center"
                />
              </label>
              <label className="flex items-center gap-1 text-[10px] text-[var(--cb-ink-muted)]">
                多重度
                <input
                  type="number"
                  min={1}
                  max={11}
                  value={mult}
                  onChange={(e) => {
                    setMultOverride(Math.max(1, Number(e.target.value) || 1));
                    setManualDraft(null);
                  }}
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                  className="w-11 border px-1 py-0.5 font-mono text-[11px] text-center"
                />
              </label>
              <label className="flex items-center gap-1 text-[10px] text-[var(--cb-ink-muted)]">
                核数
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={nprocs}
                  onChange={(e) => {
                    setNprocs(Math.max(1, Number(e.target.value) || 1));
                    setManualDraft(null);
                  }}
                  style={{ backgroundColor: 'var(--cb-surface)', borderColor: 'var(--cb-border)', color: 'var(--cb-ink)' }}
                  className="w-11 border px-1 py-0.5 font-mono text-[11px] text-center"
                />
              </label>
              {(chargeOverride !== null || multOverride !== null || manualDraft !== null) && (
                <button
                  type="button"
                  onClick={resetAuto}
                  className="ml-auto text-[10px] cb-text-accent hover:underline"
                >
                  恢复自动
                </button>
              )}
            </div>
          </div>

          {/* 脚本实时预览（可手改） */}
          <textarea
            value={displayScript}
            onChange={(e) => setManualDraft(e.target.value)}
            spellCheck={false}
            style={{
              backgroundColor: 'var(--cb-surface-alt)',
              borderColor: 'var(--cb-border)',
              color: 'var(--cb-ink)',
            }}
            className="flex-1 min-h-[96px] w-full border p-2 font-mono text-[10.5px] leading-relaxed resize-none outline-none shrink-0"
            aria-label="量化输入脚本预览"
          />

          {/* 动作按钮行 */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-1 text-[11px]"
            >
              {copied ? <Check className="w-3 h-3 cb-text-success" /> : <Copy className="w-3 h-3" />}
              {copied ? '已复制' : '复制脚本'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="cb-btn-crisp inline-flex items-center gap-1 px-2 py-1 text-[11px]"
            >
              <Download className="w-3 h-3" />
              导出 .{ext}
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeNode) {
                  void enqueueNodesForOptimization([activeNode.id]);
                  void triggerXtbRefine();
                } else {
                  setShowEnginesModal(true);
                }
              }}
              className="cb-btn-primary ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
              title="触发本地 3D / xTB 几何优化"
            >
              <Play className="w-3 h-3" />
              本地优化
            </button>
          </div>
        </>
      )}
    </div>
  );
};
