import { setUserOverrideName } from '../kernel/userOverrides';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Copy,
  Dna,
  Eye,
  FileUp,
  Gem,
  GitFork,
  Layers,
  Loader2,
  Orbit,
  PanelRightClose,
  Search,
  Sparkles,
  Trash2,
  Waves,
  Wrench,
  X,
} from 'lucide-react';
import type { CanvasNode, ChemGraph } from '../kernel/types';
import {
  buildNucleicFromSequence,
  buildPeptideFromSequence,
} from '../kernel/biopolymerEngine';
import {
  computeCftAnalysis,
  METAL_IONS,
  SPECTROCHEMICAL_LIGANDS,
  type ComplexGeometry,
} from '../kernel/inorganicCftEngine';
import { generateOfflineIupacName, translateIupacEnToZh } from '../kernel/iupacEngine';
import { formatDistinctCommonName } from '../services/structureNamingService';
import { predictPkaAndMicrospecies, recommendReactionConditions } from '../kernel/pkaMicrospeciesEngine';
import { computeSummary, elementByNum } from '../kernel/localKernel';
import {
  analyzeHybridizationVsepr,
  solveHuckelMO,
} from '../kernel/quantumEngine';
import {
  predictSpectroscopy,
  type NmrSolvent,
} from '../kernel/spectroscopyEngine';
import {
  HRMS_ADDUCTS,
  compareSpectra,
  computeHrmsIsotopePattern,
  findFormulaByExactMass,
  generateDemoExperimentalJdx,
  parseExperimentalSpectrum,
  type ExperimentalSpectrum,
} from '../kernel/experimentalSpecEngine';
import {
  ensureExtendedTemplatesLoaded,
  getAllStructureTemplates,
  subscribeTemplatesLoaded,
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
} from '../kernel/templateLibrary';
import {
  useWorkspaceStore,
  type InspectorTab,
} from '../store/useWorkspaceStore';
import { Mol3DViewer } from '../viewer3d/Mol3DViewer';

export const MolecularInspectorDrawer: React.FC = () => {
  const doc = useWorkspaceStore((s) => s.doc);
  const activeNodeId = useWorkspaceStore((s) => s.activeNodeId);
  const inspectedIntermediate = useWorkspaceStore((s) => s.inspectedIntermediate);
  const inspectIntermediate = useWorkspaceStore((s) => s.inspectIntermediate);
  const inspectedPhoton = useWorkspaceStore((s) => s.inspectedPhoton);
  const inspectPhoton = useWorkspaceStore((s) => s.inspectPhoton);
  const setSandboxConditions = useWorkspaceStore((s) => s.setSandboxConditions);
  const active3DSource = useWorkspaceStore((s) => s.active3DSource);
  const activeTrajectory = useWorkspaceStore((s) => s.activeTrajectory);
  const activeOclAnalysis = useWorkspaceStore((s) => s.activeOclAnalysis);
  const inspectorTab = useWorkspaceStore((s) => s.inspectorTab);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const toggle3DDrawer = useWorkspaceStore((s) => s.toggle3DDrawer);
  const showCipLabels = useWorkspaceStore((s) => s.showCipLabels);
  const toggleCipLabels = useWorkspaceStore((s) => s.toggleCipLabels);
  const highlightedAtomIds = useWorkspaceStore((s) => s.highlightedAtomIds);
  const setHighlightedAtomIds = useWorkspaceStore((s) => s.setHighlightedAtomIds);
  const orbitalOverlay3D = useWorkspaceStore((s) => s.orbitalOverlay3D);
  const setOrbitalOverlay3D = useWorkspaceStore((s) => s.setOrbitalOverlay3D);
  const insertTemplateSmiles = useWorkspaceStore((s) => s.insertTemplateSmiles);
  const setActiveTemplate = useWorkspaceStore((s) => s.setActiveTemplate);
  const setShowIsomerModal = useWorkspaceStore((s) => s.setShowIsomerModal);
  const openQuantumModal = useWorkspaceStore((s) => s.openQuantumModal);
  const pendingExpSpecImport = useWorkspaceStore((s) => s.pendingExpSpecImport);
  const setPendingExpSpecImport = useWorkspaceStore((s) => s.setPendingExpSpecImport);
  const computeQueueProgress = useWorkspaceStore((s) => s.computeQueueProgress);
  const cancelComputeQueue = useWorkspaceStore((s) => s.cancelComputeQueue);

  const canvasActiveNode = doc.nodes.find((n) => n.id === activeNodeId) || doc.nodes[0];
  const activeNode: CanvasNode | undefined = inspectedIntermediate
    ? {
        id: inspectedIntermediate.id,
        title: inspectedIntermediate.title,
        iupac_en: inspectedIntermediate.iupacEn,
        graph: inspectedIntermediate.graph,
        x: 0,
        y: 0,
        notes: '',
      }
    : canvasActiveNode;

  // Spectroscopy tab state
  const [solvent, setSolvent] = useState<NmrSolvent>('CDCl3');
  const [specSubTab, setSpecSubTab] = useState<'hnmr' | 'cnmr' | 'ir' | 'hrms'>('hnmr');
  const [expSpec, setExpSpec] = useState<ExperimentalSpectrum | null>(null);
  const expFileRef = useRef<HTMLInputElement>(null);
  const [hrmsAdductId, setHrmsAdductId] = useState<string>('M+H');
  const [reverseMzInput, setReverseMzInput] = useState<string>('');
  const [reversePpm, setReversePpm] = useState<number>(10);

  useEffect(() => {
    if (pendingExpSpecImport) {
      const parsed = parseExperimentalSpectrum(
        pendingExpSpecImport.content,
        pendingExpSpecImport.name
      );
      setExpSpec(parsed);
      setSpecSubTab(parsed.modality);
      setInspectorTab('spec');
      setPendingExpSpecImport(null);
    }
  }, [pendingExpSpecImport, setPendingExpSpecImport, setInspectorTab]);

  // Build tab state (48 Templates + Peptide + DNA/RNA)
  const [buildSubTab, setBuildSubTab] = useState<'templates' | 'peptide' | 'nucleic'>('templates');
  const [tplCategory, setTplCategory] = useState<TemplateCategory | 'all'>('all');
  const [tplQuery, setTplQuery] = useState('');
  const [tplRev, setTplRev] = useState(0);

  useEffect(() => {
    void ensureExtendedTemplatesLoaded().then(() => setTplRev((v) => v + 1));
    return subscribeTemplatesLoaded(() => setTplRev((v) => v + 1));
  }, []);
  const [pepSeq, setPepSeq] = useState('');
  const [pepNAcetyl, setPepNAcetyl] = useState(false);
  const [pepCAmide, setPepCAmide] = useState(false);
  const [nucSeq, setNucSeq] = useState('');
  const [nucKind, setNucKind] = useState<'DNA' | 'RNA'>('DNA');

  // PhysChem / Orbital / Coordination tab state (molecule-bound only; standalone CFT lives in top Toolbox)
  const [toolSubTab, setToolSubTab] = useState<'physchem' | 'orbital' | 'coord'>('physchem');
  const [copiedSmiles, setCopiedSmiles] = useState(false);
  const [customAliasInput, setCustomAliasInput] = useState('');
  const [aliasSavedHint, setAliasSavedHint] = useState(false);
  const renameNode = useWorkspaceStore((s) => s.renameNode);

  const summary = useMemo(
    () => (activeNode ? computeSummary(activeNode.graph) : null),
    [activeNode]
  );

  const spec = useMemo(() => {
    if (!activeNode) return null;
    return predictSpectroscopy(activeNode.graph, {
      solvent,
      diastereotopicIds: activeOclAnalysis?.diastereotopicIds,
      hoseCodes: activeOclAnalysis?.hoseCodes,
    });
  }, [activeNode, solvent, activeOclAnalysis]);

  const expComparison = useMemo(() => {
    if (!spec || !expSpec || specSubTab === 'hrms') return null;
    if (expSpec.modality !== specSubTab) return null;
    return compareSpectra(spec, expSpec, specSubTab);
  }, [spec, expSpec, specSubTab]);

  const hrmsPattern = useMemo(
    () => (activeNode ? computeHrmsIsotopePattern(activeNode.graph, hrmsAdductId) : null),
    [activeNode, hrmsAdductId]
  );

  const reverseFormulaHits = useMemo(() => {
    const mz = Number(reverseMzInput);
    if (!Number.isFinite(mz) || mz <= 1) return [];
    return findFormulaByExactMass(mz, hrmsAdductId, reversePpm);
  }, [reverseMzInput, hrmsAdductId, reversePpm]);

  const huckel = useMemo(
    () => (activeNode ? solveHuckelMO(activeNode.graph) : null),
    [activeNode]
  );

  const hybridList = useMemo(
    () => (activeNode ? analyzeHybridizationVsepr(activeNode.graph) : []),
    [activeNode]
  );

  const offlineIupac = useMemo(
    () =>
      activeNode
        ? generateOfflineIupacName(
            activeNode.graph,
            activeOclAnalysis?.cipAtoms,
            activeOclAnalysis?.cipBonds
          )
        : '',
    [activeNode, activeOclAnalysis?.cipAtoms, activeOclAnalysis?.cipBonds]
  );

  const cleanNodeIupacEn =
    activeNode?.iupac_en && !/^inorganic\s*species$/i.test(activeNode.iupac_en.trim())
      ? activeNode.iupac_en
      : '';

  const iupacZh = useMemo(() => {
    const en = cleanNodeIupacEn || offlineIupac;
    return en ? translateIupacEnToZh(en) : '';
  }, [cleanNodeIupacEn, offlineIupac]);

  const allTemplates = useMemo(() => getAllStructureTemplates(), [tplRev]);

  const filteredTemplates = useMemo(() => {
    const q = tplQuery.trim().toLowerCase();
    return allTemplates.filter((t) => {
      if (tplCategory !== 'all' && t.category !== tplCategory) return false;
      if (!q) return true;
      return (
        t.nameZh.toLowerCase().includes(q) ||
        t.nameEn.toLowerCase().includes(q) ||
        t.smiles.toLowerCase().includes(q) ||
        t.formulaHint.toLowerCase().includes(q)
      );
    });
  }, [allTemplates, tplCategory, tplQuery]);

  const peptidePreview = useMemo(() => {
    if (!pepSeq.trim()) return { ok: false as const, empty: true as const, error: '' };
    try {
      return {
        ok: true as const,
        empty: false as const,
        data: buildPeptideFromSequence(pepSeq, {
          nTermCap: pepNAcetyl ? 'Ac' : 'H',
          cTermCap: pepCAmide ? 'NH2' : 'OH',
        }),
      };
    } catch (e) {
      return { ok: false as const, empty: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [pepSeq, pepNAcetyl, pepCAmide]);

  const nucleicPreview = useMemo(() => {
    if (!nucSeq.trim()) return { ok: false as const, empty: true as const, error: '' };
    try {
      return {
        ok: true as const,
        empty: false as const,
        data: buildNucleicFromSequence(nucSeq, nucKind),
      };
    } catch (e) {
      return { ok: false as const, empty: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [nucSeq, nucKind]);

  const detectedComplex = useMemo(() => {
    const graph: ChemGraph | undefined = activeNode?.graph;
    if (!graph) return null;
    const metalAtom = graph.atoms.find(
      (a) =>
        (a.atomic_num >= 21 && a.atomic_num <= 30) ||
        (a.atomic_num >= 39 && a.atomic_num <= 48) ||
        (a.atomic_num >= 72 && a.atomic_num <= 80)
    );
    if (!metalAtom) return null;
    const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
    const bondedNeighbors = graph.bonds
      .filter((b) => b.from === metalAtom.id || b.to === metalAtom.id)
      .map((b) => atomById.get(b.from === metalAtom.id ? b.to : b.from))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    const cn = bondedNeighbors.length;
    const z = metalAtom.atomic_num;
    const q = metalAtom.formal_charge;
    const metalMap: Record<number, string> = {
      22: 'ti3',
      23: 'v3',
      24: 'cr3',
      25: 'mn2',
      26: q >= 3 ? 'fe3' : 'fe2',
      27: q >= 3 ? 'co3' : 'co2',
      28: 'ni2',
      29: 'cu2',
    };
    const isClosedShellD10 = z === 30 || z === 48 || z === 80;
    const mappedMetalId = metalMap[z];
    const detectedMetalSpec = mappedMetalId
      ? METAL_IONS.find((m) => m.id === mappedMetalId) ?? null
      : null;

    let donorLigandId = 'h2o';
    if (bondedNeighbors.some((n) => n.atomic_num === 6)) {
      const hasNitrogenOnC = bondedNeighbors.some(
        (n) =>
          n.atomic_num === 6 &&
          graph.bonds.some((b) => {
            const otherId = b.from === n.id ? b.to : b.to === n.id ? b.from : null;
            return otherId !== null && otherId !== metalAtom.id && atomById.get(otherId)?.atomic_num === 7;
          })
      );
      donorLigandId = hasNitrogenOnC ? 'cn' : 'co';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 7)) {
      donorLigandId = 'nh3';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 8)) {
      donorLigandId = 'h2o';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 9)) {
      donorLigandId = 'f';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 17)) {
      donorLigandId = 'cl';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 35)) {
      donorLigandId = 'br';
    } else if (bondedNeighbors.some((n) => n.atomic_num === 53)) {
      donorLigandId = 'i';
    }
    const detectedLigandSpec =
      SPECTROCHEMICAL_LIGANDS.find((l) => l.id === donorLigandId) ?? SPECTROCHEMICAL_LIGANDS[4];
    const detectedGeom: ComplexGeometry =
      cn >= 5
        ? 'octahedral'
        : cn === 4 && (z === 28 || z === 29 || z === 46 || z === 78 || donorLigandId === 'cn')
        ? 'square_planar'
        : cn <= 4 && cn > 0
        ? 'tetrahedral'
        : 'octahedral';

    const analysis = detectedMetalSpec
      ? computeCftAnalysis(detectedMetalSpec, detectedLigandSpec, detectedGeom)
      : null;
    const donorSummary =
      bondedNeighbors.length > 0
        ? Array.from(new Set(bondedNeighbors.map((n) => elementByNum(n.atomic_num)?.symbol ?? `#${n.atomic_num}`))).join(' / ')
        : '未成键裸金属离子（按水合配体估算）';
    const metalSymbol = elementByNum(metalAtom.atomic_num)?.symbol ?? `#${metalAtom.atomic_num}`;
    return {
      metalAtom,
      metalSymbol,
      cn,
      donorSummary,
      isClosedShellD10,
      detectedMetalSpec,
      detectedLigandSpec,
      detectedGeom,
      analysis,
    };
  }, [activeNode]);

  const DEFAULT_TAB_ORDER: InspectorTab[] = ['3d', 'tools', 'quantum', 'spec', 'build'];
  const [tabOrder, setTabOrder] = useState<InspectorTab[]>(() => {
    try {
      const saved = localStorage.getItem('carbene.inspectorTabOrder.v2');
      if (saved) {
        const parsed = JSON.parse(saved) as string[];
        const valid = parsed.filter((id): id is InspectorTab =>
          (DEFAULT_TAB_ORDER as string[]).includes(id)
        );
        for (const id of DEFAULT_TAB_ORDER) {
          if (!valid.includes(id)) valid.push(id);
        }
        return valid;
      }
    } catch {
      // ignore
    }
    return DEFAULT_TAB_ORDER;
  });
  const [dragTabId, setDragTabId] = useState<InspectorTab | null>(null);

  const reorderTabs = (fromId: InspectorTab, toId: InspectorTab) => {
    if (fromId === toId) return;
    setTabOrder((prev) => {
      const next = [...prev];
      const fi = next.indexOf(fromId);
      const ti = next.indexOf(toId);
      if (fi < 0 || ti < 0) return prev;
      const [item] = next.splice(fi, 1);
      next.splice(ti, 0, item);
      try {
        localStorage.setItem('carbene.inspectorTabOrder.v2', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const tabMetaMap: Record<InspectorTab, { id: InspectorTab; label: string; icon: React.ReactNode }> = {
    '3d': { id: '3d', label: '视图', icon: <Box className="w-3.5 h-3.5" /> },
    tools: { id: 'tools', label: '物化', icon: <Activity className="w-3.5 h-3.5" /> },
    quantum: { id: 'quantum', label: '立体', icon: <GitFork className="w-3.5 h-3.5" /> },
    spec: { id: 'spec', label: '波谱', icon: <Waves className="w-3.5 h-3.5" /> },
    build: { id: 'build', label: '模板', icon: <Dna className="w-3.5 h-3.5" /> },
  };
  const tabs = tabOrder.map((id) => tabMetaMap[id]);

  const cipAtomEntries = activeOclAnalysis?.cipAtoms ?? [];
  const cipBondEntries = activeOclAnalysis?.cipBonds ?? [];

  return (
    <aside
      className="shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden"
      style={{ width: 'clamp(20rem, 28vw, 30rem)' }}
    >
      {/* Header */}
      <div className="h-10 px-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">
            {inspectedPhoton
              ? `多功能查看器 · 光波与光谱`
              : inspectorTab === '3d' && activeTrajectory
                ? `多功能查看器 · ${activeTrajectory.title}`
                : `多功能查看器 · ${activeNode?.title || '未选中'}`}
          </span>
          {inspectedPhoton && (
            <span
              style={{ borderColor: 'var(--cb-node-border-photon)', color: 'var(--cb-node-border-photon)' }}
              className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded border shrink-0 font-mono"
            >
              hν
              <button
                type="button"
                onClick={() => inspectPhoton(null)}
                className="hover:opacity-80"
                title="退出光谱视图，返回分子检查"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}
          {inspectedIntermediate && !inspectedPhoton && !(inspectorTab === '3d' && activeTrajectory) && (
            <span className="inline-flex items-center gap-1 text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
              中间体
              <button
                type="button"
                onClick={() => inspectIntermediate(null)}
                className="hover:opacity-80"
                title="退出中间体检查，返回画布节点"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}
          {active3DSource && !inspectedPhoton && inspectorTab === '3d' && (
            <span
              className={`text-[calc(0.625rem*var(--cb-text-scale))] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                active3DSource === 'GFN2-xTB'
                  ? 'cb-pill-success font-medium'
                  : 'bg-[var(--cb-surface-alt)] text-[var(--cb-ink-muted)]'
              }`}
            >
              {active3DSource}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {computeQueueProgress.active && (
            <button
              type="button"
              onClick={() => void cancelComputeQueue()}
              title="点击取消计算任务"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[calc(0.625rem*var(--cb-text-scale))] transition-colors"
            >
              <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0 text-amber-300" />
              <span>
                {computeQueueProgress.completed}/{computeQueueProgress.total}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={toggle3DDrawer}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 shrink-0"
            title="收起右侧多功能查看器"
          >
            <PanelRightClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 光波/光子专显模式：只显示光谱与波长相关信息，隐去所有分子专属视图 */}
      {inspectedPhoton ? (() => {
        const nm = inspectedPhoton.nm && inspectedPhoton.nm >= 100 && inspectedPhoton.nm <= 1200
          ? inspectedPhoton.nm
          : 365;
        const eV = (1239.84 / nm).toFixed(2);
        const kJ = Math.round(119626.57 / nm);
        const freqTHz = Math.round(299792.458 / nm);
        const band =
          nm < 280 ? 'UVC（深紫外）' :
          nm < 315 ? 'UVB（中紫外）' :
          nm < 380 ? 'UVA（近紫外）' :
          nm <= 450 ? '可见光 · 紫/蓝' :
          nm <= 495 ? '可见光 · 蓝' :
          nm <= 570 ? '可见光 · 绿' :
          nm <= 590 ? '可见光 · 黄' :
          nm <= 620 ? '可见光 · 橙' :
          nm <= 700 ? '可见光 · 红' : '近红外（IR）';
        const markerPct = Math.max(0, Math.min(100, ((nm - 150) / (900 - 150)) * 100));
        const presets = [
          { nm: 254, label: '254 nm UVC' },
          { nm: 313, label: '313 nm UVB' },
          { nm: 365, label: '365 nm UVA' },
          { nm: 450, label: '450 nm 蓝光' },
          { nm: 525, label: '525 nm 绿光' },
          { nm: 630, label: '630 nm 红光' },
        ];
        const updatePhotonNm = (nextNm: number) => {
          const clamped = Math.max(150, Math.min(1000, Math.round(nextNm)));
          const lightMode =
            clamped < 280 ? 'uvc' :
            clamped < 315 ? 'uvb' :
            clamped < 380 ? 'uva' :
            clamped <= 700 ? 'vis' : 'ir';
          setSandboxConditions({ wavelengthNm: clamped, lightMode });
          inspectPhoton({ ...inspectedPhoton, nm: clamped });
        };
        return (
          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            <div
              style={{ borderColor: 'var(--cb-node-border-photon)' }}
              className="rounded-xl border-2 bg-slate-950/80 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <svg width="28" height="14" viewBox="0 0 28 14" aria-hidden="true">
                    <path
                      d="M1 7 Q4.5 1, 8 7 T15 7 T22 7 T27 7"
                      fill="none"
                      stroke="var(--cb-node-border-photon)"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="text-sm font-bold text-slate-100">hν 光波与光谱</span>
                </div>
                <span
                  style={{ borderColor: 'var(--cb-node-border-photon)', color: 'var(--cb-node-border-photon)' }}
                  className="px-2 py-0.5 rounded-full border font-mono text-[calc(0.625rem*var(--cb-text-scale))]"
                >
                  {band}
                </span>
              </div>
              {inspectedPhoton.label && (
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 truncate">
                  关联反应：{inspectedPhoton.label}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-2">
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">波长 λ</div>
                  <div className="font-mono font-bold text-slate-100 text-sm">{nm} nm</div>
                </div>
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-2">
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">光子能量</div>
                  <div className="font-mono font-bold text-slate-100 text-sm">{eV} eV</div>
                </div>
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-2">
                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">摩尔能量</div>
                  <div className="font-mono font-bold text-slate-100 text-sm">{kJ} kJ/mol</div>
                </div>
              </div>
              <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                频率 ν ≈ {freqTHz} THz · E = hc/λ
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-200">
                电磁光谱定位（150–900 nm）
              </div>
              <div className="relative h-6 rounded-md overflow-hidden border border-slate-700"
                style={{
                  background:
                    'linear-gradient(90deg, #4C1D95 0%, #6D28D9 18%, #7C3AED 28%, #2563EB 38%, #06B6D4 46%, #10B981 55%, #EAB308 61%, #F97316 66%, #DC2626 73%, #7F1D1D 100%)',
                }}
              >
                <div
                  style={{ left: `${markerPct}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                />
              </div>
              <div className="flex justify-between text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400 font-mono">
                <span>150 nm (UVC)</span>
                <span>380 nm</span>
                <span>550 nm</span>
                <span>700 nm</span>
                <span>900 nm (IR)</span>
              </div>
              <input
                type="range"
                min={150}
                max={900}
                step={1}
                value={Math.min(900, Math.max(150, nm))}
                onChange={(e) => updatePhotonNm(Number(e.target.value))}
                className="w-full"
                style={{ accentColor: 'var(--cb-node-border-photon)' }}
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {presets.map((p) => (
                  <button
                    key={p.nm}
                    type="button"
                    onClick={() => updatePhotonNm(p.nm)}
                    className={`px-2 py-1 rounded-md border text-[calc(0.625rem*var(--cb-text-scale))] font-mono transition-colors ${
                      nm === p.nm
                        ? 'cb-block-active font-semibold'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 leading-relaxed">
              <div className="font-semibold text-slate-200">光化学键能参考</div>
              <p>
                {kJ >= 420
                  ? '高能紫外光（≥420 kJ/mol）可直接均裂常见 C–Br、C–Cl、Cl–Cl 甚至部分 C–O / C–C 键，需注意副反应与底物光降解。'
                  : kJ >= 300
                    ? '近紫外光（300–420 kJ/mol）适合引发典型自由基均裂、Norrish 裂解与直接 [2+2] 光环加成。'
                    : kJ >= 200
                      ? '可见光（200–300 kJ/mol）通常温和且选择性高，多需配合 Ru/Ir 配合物或有机光敏剂经 SET/EnT 驱动反应。'
                      : '近红外光单光子能量较低，常规情况下不足以直接打断共价键，多用于光热或上转换体系。'}
              </p>
              <button
                type="button"
                onClick={() => inspectPhoton(null)}
                className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[calc(0.625rem*var(--cb-text-scale))]"
              >
                返回分子检查视图
              </button>
            </div>
          </div>
        );
      })() : (
      <>
      {/* Unified Tab Strip */}
      <div className="px-1.5 pt-1.5 border-b border-slate-800 bg-slate-950/60 grid grid-cols-5 gap-1 shrink-0">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            draggable
            onDragStart={(e) => {
              setDragTabId(t.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (dragTabId && dragTabId !== t.id) e.preventDefault();
            }}
            onDrop={(e) => {
              if (dragTabId && dragTabId !== t.id) {
                e.preventDefault();
                reorderTabs(dragTabId, t.id);
              }
              setDragTabId(null);
            }}
            onDragEnd={() => setDragTabId(null)}
            title="点击切换 · 可拖拽调整标签顺序"
            onClick={() => {
              setInspectorTab(t.id);
              if (t.id !== 'spec' && highlightedAtomIds.length > 0) {
                setHighlightedAtomIds([]);
              }
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
              inspectorTab === t.id
                ? 'cb-inspector-tab-active'
                : 'cb-inspector-tab'
            } ${dragTabId === t.id ? 'opacity-50' : ''}`}
          >
            {t.icon}
            <span className="truncate max-w-full">{t.label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: 3D Conformer, Volumetric .cube Orbitals, ORCA/Gaussian Bridge */}
      {inspectorTab === '3d' && <Mol3DViewer embedded />}

      {/* Tab 2: Spectroscopy (HOSE + Diastereotopic NMR & IR + 2D Peak↔Atom Highlight) */}
      {inspectorTab === 'spec' && !spec && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 space-y-2">
          <Waves className="w-7 h-7 text-slate-600" />
          <div className="font-medium text-slate-300">尚未选中分子节点</div>
          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-500">
            请先在画布新建/导入分子，或加载教学示范画布后查看 ¹H / ¹³C NMR 与 IR 波谱联动。
          </div>
        </div>
      )}
      {inspectorTab === 'spec' && spec && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="inline-flex rounded bg-slate-950 p-0.5 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))]">
              {(
                [
                  { id: 'hnmr', label: '¹H NMR' },
                  { id: 'cnmr', label: '¹³C NMR' },
                  { id: 'ir', label: 'IR 红外' },
                  { id: 'hrms', label: 'HRMS 质谱' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSpecSubTab(st.id)}
                  className={`px-2 py-0.5 rounded ${
                    specSubTab === st.id
                      ? 'cb-block-active font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            {specSubTab !== 'hrms' && (
              <div className="flex items-center gap-1">
                <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">溶剂:</span>
                <select
                  value={solvent}
                  onChange={(e) => setSolvent(e.target.value as NmrSolvent)}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-200"
                >
                  <option value="CDCl3">CDCl₃</option>
                  <option value="DMSO-d6">DMSO-d₆</option>
                  <option value="D2O">D₂O (淬灭活泼氢)</option>
                  <option value="none">纯样 (无溶剂峰)</option>
                </select>
              </div>
            )}
          </div>

          {specSubTab !== 'hrms' && (
            <div className="flex items-center justify-between gap-1.5 flex-wrap px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => expFileRef.current?.click()}
                  className="cb-btn-secondary px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] inline-flex items-center gap-1"
                >
                  <FileUp className="w-3 h-3 text-sky-400" />
                  导入实测 (.jdx/.csv)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const demoJdx = generateDemoExperimentalJdx(
                      spec,
                      specSubTab,
                      activeNode?.title || 'Sample'
                    );
                    setExpSpec(parseExperimentalSpectrum(demoJdx, `${activeNode?.title || 'demo'}.jdx`));
                  }}
                  className="cb-btn-secondary px-2 py-0.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))]"
                >
                  加载示例实测谱
                </button>
                <input
                  ref={expFileRef}
                  type="file"
                  accept=".jdx,.dx,.csv,.tsv,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const text = await f.text();
                    const parsed = parseExperimentalSpectrum(text, f.name);
                    setExpSpec(parsed);
                    setSpecSubTab(parsed.modality);
                    e.target.value = '';
                  }}
                />
              </div>
              {expSpec && (
                <button
                  type="button"
                  onClick={() => setExpSpec(null)}
                  className="text-[calc(0.6875rem*var(--cb-text-scale))] text-rose-400 hover:underline inline-flex items-center gap-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                  清除实测
                </button>
              )}
            </div>
          )}

          {expComparison && expSpec && (
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold text-slate-100 truncate">
                  实测镜像对照 · {expSpec.title}
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold shrink-0 ${
                    expComparison.matchScorePct >= 75
                      ? 'cb-pill-success'
                      : expComparison.matchScorePct >= 45
                        ? 'cb-pill-accent'
                        : 'cb-pill-danger'
                  }`}
                >
                  匹配度 {expComparison.matchScorePct}%
                </span>
              </div>
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                {expComparison.summaryZh}
              </div>
              {expComparison.solventResidues.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {expComparison.solventResidues.map((sr, i) => (
                    <span
                      key={i}
                      className="cb-pill-ai px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono"
                    >
                      溶剂峰 {sr.expX.toFixed(2)} ({sr.solventName})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between text-[calc(0.625rem*var(--cb-text-scale))] px-2 py-1 rounded bg-slate-950/70 border border-slate-800 text-slate-400">
            <span>
              对称归并引擎：
              <strong className="text-sky-300 ml-1">
                {spec.symmetrySource === 'diastereotopic-ocl'
                  ? 'OpenChemLib 非对映异位 + HOSE 码'
                  : 'WL 拓扑等价类'}
              </strong>
            </span>
            {highlightedAtomIds.length > 0 && (
              <button
                type="button"
                onClick={() => setHighlightedAtomIds([])}
                className="text-amber-300 hover:underline"
              >
                清除高亮 ({highlightedAtomIds.length})
              </button>
            )}
          </div>

          <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
            提示：悬停或点击下方任意谱峰，2D 分子图对应原子将同步亮起金环。
          </div>

          {specSubTab === 'hnmr' && (
            <>
              {/* ¹H NMR SVG Curve (12.5 -> 0 ppm) + Optional Mirror Experimental Curve */}
              <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                <svg viewBox={expSpec && expSpec.modality === 'hnmr' ? '0 0 340 160' : '0 0 340 120'} className="w-full h-auto">
                  {(() => {
                    const hasExp = expSpec && expSpec.modality === 'hnmr' && expSpec.points.length > 0;
                    const midY = hasExp ? 76 : 98;
                    const hSpan = hasExp ? 62 : 84;
                    return (
                      <>
                        <line x1="20" y1={midY} x2="328" y2={midY} stroke="#475569" strokeWidth="1" />
                        {[12, 10, 8, 6, 4, 2, 0].map((ppm) => {
                          const x = 20 + ((12.5 - ppm) / 12.5) * 308;
                          return (
                            <g key={ppm}>
                              <line x1={x} y1={midY} x2={x} y2={midY + 4} stroke="#64748b" strokeWidth="1" />
                              <text x={x} y={hasExp ? 152 : 114} textAnchor="middle" fill="#94a3b8" fontSize="9">
                                {ppm}
                              </text>
                            </g>
                          );
                        })}
                        <polyline
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="1.4"
                          points={spec.hnmrCurve
                            .map((pt) => {
                              const x = 20 + ((12.5 - pt.ppm) / 12.5) * 308;
                              const y = midY - (pt.intensity / 100) * hSpan;
                              return `${x.toFixed(1)},${y.toFixed(1)}`;
                            })
                            .join(' ')}
                        />
                        {hasExp && (
                          <polyline
                            fill="none"
                            stroke="#f59e0b"
                            strokeWidth="1.3"
                            points={expSpec.points
                              .filter((pt) => pt.x >= 0 && pt.x <= 12.5)
                              .map((pt) => {
                                const x = 20 + ((12.5 - pt.x) / 12.5) * 308;
                                const y = midY + (pt.y / 100) * hSpan;
                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(' ')}
                          />
                        )}
                      </>
                    );
                  })()}
                </svg>
                {expSpec && expSpec.modality === 'hnmr' && (
                  <div className="flex justify-between text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 px-1 mt-0.5">
                    <span className="text-sky-400">▲ 上方：理论预测谱</span>
                    <span className="text-amber-400">▼ 下方：实测镜像谱 ({expSpec.rawFormat.toUpperCase()})</span>
                  </div>
                )}
              </div>

              {/* ¹H Signal Table with HOSE & 2D Atom Highlight */}
              <div className="space-y-1">
                {spec.hnmr.map((sig, idx) => {
                  const isActive =
                    sig.atomIds.length > 0 &&
                    sig.atomIds.some((id) => highlightedAtomIds.includes(id));
                  return (
                    <div
                      key={`${sig.atomId}-${idx}`}
                      onMouseEnter={() =>
                        sig.atomIds.length > 0 && setHighlightedAtomIds(sig.atomIds)
                      }
                      onMouseLeave={() => setHighlightedAtomIds([])}
                      onClick={() =>
                        sig.atomIds.length > 0 &&
                        setHighlightedAtomIds(isActive ? [] : sig.atomIds)
                      }
                      className={`p-2 rounded border transition-colors cursor-pointer ${
                        sig.isSolvent
                          ? 'bg-slate-950/40 border-slate-800/70 opacity-75'
                          : isActive
                            ? 'bg-amber-500/15 border-amber-400/70'
                            : 'bg-slate-950/70 border-slate-800 hover:border-sky-500/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="font-semibold text-sky-300">
                          δ {sig.shiftPpm.toFixed(2)} ppm
                        </span>
                        <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-emerald-300">
                          {sig.isSolvent
                            ? 'Solvent'
                            : `${sig.multiplicity}, ${sig.protons}H${sig.jHz > 0 ? `, J=${sig.jHz}Hz` : ''}`}
                        </span>
                      </div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 mt-0.5">{sig.environment}</div>
                      {sig.hoseCode && (
                        <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono text-slate-500 truncate mt-0.5">
                          HOSE: {sig.hoseCode}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {specSubTab === 'cnmr' && (
            <div className="space-y-1">
              {spec.cnmr.map((sig, idx) => {
                const isActive =
                  sig.atomIds.length > 0 &&
                  sig.atomIds.some((id) => highlightedAtomIds.includes(id));
                return (
                  <div
                    key={`${sig.atomId}-${idx}`}
                    onMouseEnter={() =>
                      sig.atomIds.length > 0 && setHighlightedAtomIds(sig.atomIds)
                    }
                    onMouseLeave={() => setHighlightedAtomIds([])}
                    onClick={() =>
                      sig.atomIds.length > 0 &&
                      setHighlightedAtomIds(isActive ? [] : sig.atomIds)
                    }
                    className={`p-2 rounded border transition-colors cursor-pointer ${
                      sig.isSolvent
                        ? 'bg-slate-950/40 border-slate-800/70 opacity-75'
                        : isActive
                          ? 'bg-amber-500/15 border-amber-400/70'
                          : 'bg-slate-950/70 border-slate-800 hover:border-sky-500/60'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-violet-300">
                        δ {sig.shiftPpm.toFixed(1)} ppm
                      </span>
                      <span className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                        {sig.isSolvent ? 'Solvent' : `${sig.equivalentCount}×C`}
                      </span>
                    </div>
                    <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 mt-0.5">{sig.environment}</div>
                    {sig.hoseCode && (
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono text-slate-500 truncate mt-0.5">
                        HOSE: {sig.hoseCode}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {specSubTab === 'ir' && (
            <>
              <div className="p-2 rounded-lg bg-slate-950/80 border border-slate-800">
                <svg viewBox="0 0 340 120" className="w-full h-28">
                  <line x1="20" y1="98" x2="328" y2="98" stroke="#475569" strokeWidth="1" />
                  {[4000, 3000, 2000, 1500, 1000, 500].map((wn) => {
                    const x = 20 + ((4000 - wn) / 3600) * 308;
                    return (
                      <g key={wn}>
                        <line x1={x} y1="98" x2={x} y2="103" stroke="#64748b" strokeWidth="1" />
                        <text x={x} y="114" textAnchor="middle" fill="#94a3b8" fontSize="8.5">
                          {wn}
                        </text>
                      </g>
                    );
                  })}
                  <polyline
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="1.4"
                    points={spec.ir.curve
                      .map((pt) => {
                        const x = 20 + ((4000 - pt.cm1) / 3600) * 308;
                        const y = 98 - (pt.transmittance / 100) * 86;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                </svg>
              </div>
              <div className="space-y-1">
                {spec.ir.peaks.map((p, idx) => {
                  const isActive = p.atomIds.some((id) => highlightedAtomIds.includes(id));
                  return (
                    <div
                      key={`${p.wavenumber}-${idx}`}
                      onMouseEnter={() => setHighlightedAtomIds(p.atomIds)}
                      onMouseLeave={() => setHighlightedAtomIds([])}
                      onClick={() => setHighlightedAtomIds(isActive ? [] : p.atomIds)}
                      className={`p-2 rounded border cursor-pointer flex items-center justify-between gap-2 ${
                        isActive
                          ? 'bg-amber-500/15 border-amber-400/70'
                          : 'bg-slate-950/70 border-slate-800 hover:border-emerald-500/60'
                      }`}
                    >
                      <span className="font-mono font-semibold text-emerald-300">
                        {p.wavenumber} cm⁻¹
                      </span>
                      <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 text-right">{p.assignment}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {specSubTab === 'hrms' && hrmsPattern && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">电离加合方式：</span>
                <select
                  value={hrmsAdductId}
                  onChange={(e) => setHrmsAdductId(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 font-mono"
                >
                  {HRMS_ADDUCTS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                <div className="p-2 rounded bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">精确单同位素质量</div>
                  <div className="text-slate-100 font-semibold">{hrmsPattern.monoisotopicNeutralMass.toFixed(5)} Da</div>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">{hrmsPattern.adductLabel} m/z</div>
                  <div className="text-sky-300 font-semibold">{hrmsPattern.monoisotopicMz.toFixed(5)}</div>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">基峰 (Base Peak)</div>
                  <div className="text-emerald-300 font-semibold">{hrmsPattern.basePeakMz.toFixed(5)}</div>
                </div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">分子式 · 不饱和度 RDB</div>
                  <div className="text-slate-100">{hrmsPattern.formula} · {hrmsPattern.rdb}</div>
                </div>
              </div>

              {/* Isotope Cluster SVG */}
              <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 mb-1">
                  精细同位素峰簇分布（含 C/H/N/O/S/Cl/Br/B/Pd/Pt 天然丰度）
                </div>
                <svg viewBox="0 0 320 110" className="w-full h-24">
                  <line x1="22" y1="88" x2="302" y2="88" stroke="#475569" strokeWidth="1" />
                  {hrmsPattern.peaks.slice(0, 8).map((pk, idx) => {
                    const count = Math.min(8, hrmsPattern.peaks.length);
                    const x = count === 1 ? 160 : 40 + (idx / (count - 1)) * 240;
                    const h = (pk.relIntensityPct / 100) * 66;
                    return (
                      <g key={pk.label}>
                        <line x1={x} y1="88" x2={x} y2={88 - h} stroke="#38bdf8" strokeWidth="4" />
                        <text x={x} y={82 - h} textAnchor="middle" fill="#e2e8f0" fontSize="8.5" fontFamily="monospace">
                          {pk.relIntensityPct.toFixed(0)}%
                        </text>
                        <text x={x} y="101" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                          {pk.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Reverse m/z formula solver */}
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="font-semibold text-slate-200 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  实测 m/z 反推分子式（氮规则 + RDB 校验）
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.0001"
                    placeholder={`输入 m/z (如 ${hrmsPattern.monoisotopicMz.toFixed(4)})`}
                    value={reverseMzInput}
                    onChange={(e) => setReverseMzInput(e.target.value)}
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100"
                  />
                  <select
                    value={reversePpm}
                    onChange={(e) => setReversePpm(Number(e.target.value))}
                    className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-xs font-mono text-slate-200"
                  >
                    <option value={5}>±5 ppm</option>
                    <option value={10}>±10 ppm</option>
                    <option value={25}>±25 ppm</option>
                  </select>
                </div>
                {reverseFormulaHits.length > 0 && (
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {reverseFormulaHits.slice(0, 8).map((hit, idx) => (
                      <div
                        key={`${hit.formula}-${idx}`}
                        className="flex items-center justify-between px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                      >
                        <span className="text-emerald-300 font-semibold">{hit.formula}</span>
                        <span className="text-slate-300">{hit.exactMz.toFixed(4)}</span>
                        <span className="text-sky-300">{hit.ppmError >= 0 ? '+' : ''}{hit.ppmError} ppm</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3 (立体): Isomer/Tautomer/Resonance Explorer, CIP Stereochemistry (R/S & E/Z), Hybridization & VSEPR */}
      {inspectorTab === 'quantum' && !activeNode && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 space-y-2">
          <GitFork className="w-7 h-7 text-slate-600" />
          <div className="font-medium text-slate-300">尚未选中分子节点</div>
          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-500">
            请先新建或导入分子后查看立体异构、CIP (R)/(S) 标注与杂化 VSEPR 空间构型。
          </div>
        </div>
      )}
      {inspectorTab === 'quantum' && activeNode && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
          {/* Isomer / Tautomer / Resonance / Constitutional Isomer Tool */}
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                <GitFork className="w-3.5 h-3.5 text-violet-400" />
                异构与共振工具
              </div>
              <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300">
                {summary?.formula || '—'}
              </span>
            </div>
            <p className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 leading-relaxed">
              一键展开当前分子的立体异构体（对映/非对映/顺反）、互变异构体、共振极限式，或按分子式查询全部构造同分异构体。
            </p>
            <button
              type="button"
              onClick={() => setShowIsomerModal(true)}
              className="cb-btn-secondary w-full py-1.5 px-2.5 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <GitFork className="w-3.5 h-3.5 text-violet-400" />
              打开异构 / 共振 / 同分异构体展开器
            </button>
          </div>

          {/* CIP Stereochemistry Card */}
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">CIP 立体化学 (OpenChemLib)</span>
              <button
                type="button"
                onClick={toggleCipLabels}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] border ${
                  showCipLabels
                    ? 'bg-violet-500/20 text-violet-300 border-violet-500/50'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                <Eye className="w-3 h-3" />
                2D (R)/(S) 标注 {showCipLabels ? '开' : '关'}
              </button>
            </div>
            {cipAtomEntries.length === 0 && cipBondEntries.length === 0 ? (
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                当前结构未检出确定构型的手性中心或 E/Z 双键（可在 2D 编辑中使用楔形/虚线键标定手性，或导入如 <span className="font-mono text-sky-300">ibuprofen</span>）。
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {cipAtomEntries.map((item) => (
                  <button
                    key={`cip-a-${item.atomId}`}
                    type="button"
                    onMouseEnter={() => setHighlightedAtomIds([item.atomId])}
                    onMouseLeave={() => setHighlightedAtomIds([])}
                    className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-violet-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    原子 #{item.atomId}: ({item.label})
                  </button>
                ))}
                {cipBondEntries.map((item) => (
                  <span
                    key={`cip-b-${item.bondId}`}
                    className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]"
                  >
                    双键 #{item.bondId}: ({item.label})
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Hybridization & VSEPR */}
          {hybridList.length > 0 && (
            <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-1 font-semibold text-slate-100">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                杂化轨道与 VSEPR 空间构型
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                {hybridList.map((h) => (
                  <div
                    key={h.atomId}
                    onMouseEnter={() => setHighlightedAtomIds([h.atomId])}
                    onMouseLeave={() => setHighlightedAtomIds([])}
                    className="py-1 flex items-center justify-between gap-2 hover:bg-slate-900/70 px-1 rounded"
                  >
                    <span className="text-slate-100 font-semibold">
                      {h.symbol}#{h.atomId}
                    </span>
                    <span className="text-sky-300">{h.hybridization}</span>
                    <span className="text-emerald-300">{h.idealAngle}</span>
                    <span className="font-sans text-slate-300 truncate">{h.molecularGeometry}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: 48 Structure Templates + Biopolymer (Peptide / DNA / RNA) Builder */}
      {inspectorTab === 'build' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
          <div className="p-2.5 border-b border-slate-800 flex gap-1 bg-slate-950/50 shrink-0">
            {(
              [
                { id: 'templates', label: `结构模板 (${allTemplates.length})` },
                { id: 'peptide', label: '多肽序列' },
                { id: 'nucleic', label: 'DNA / RNA' },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setBuildSubTab(sub.id)}
                className={`flex-1 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium transition-colors ${
                  buildSubTab === sub.id
                    ? 'cb-block-active font-semibold'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {buildSubTab === 'templates' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2.5 space-y-2">
              <div className="relative shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  value={tplQuery}
                  onChange={(e) => setTplQuery(e.target.value)}
                  placeholder="搜索杂环/保护基/配体/药物（如 Boc, 吲哚, BINAP）"
                  className="cb-search-input w-full pl-7 pr-2 py-1.5 rounded bg-slate-950 border border-slate-700 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex flex-wrap gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setTplCategory('all')}
                  className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                    tplCategory === 'all'
                      ? 'cb-block-active font-semibold'
                      : 'cb-btn-secondary'
                  }`}
                >
                  全部 ({allTemplates.length})
                </button>
                {TEMPLATE_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setTplCategory(cat)}
                    className={`px-2 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] ${
                      tplCategory === cat
                        ? 'cb-block-active font-semibold'
                        : 'cb-btn-secondary'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-2 gap-1.5 pr-0.5 content-start">
                {filteredTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-lg bg-slate-950/80 border border-slate-800 p-2 space-y-1.5"
                  >
                    <div className="font-semibold text-slate-100 text-[calc(0.6875rem*var(--cb-text-scale))] truncate">
                      {tpl.nameZh}
                    </div>
                    <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate">
                      {tpl.nameEn} · {tpl.formulaHint}
                    </div>
                    <div className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono text-sky-400/80 truncate">
                      {tpl.smiles}
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void insertTemplateSmiles(
                            `${tpl.nameZh} (${tpl.nameEn})`,
                            tpl.smiles,
                            `模板库 · ${tpl.category}`
                          )
                        }
                        className="flex-1 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200 transition-colors"
                        title="作为新分子节点插入主画布"
                      >
                        插入节点
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTemplate({ id: tpl.id, nameZh: tpl.nameZh, smiles: tpl.smiles })
                        }
                        className="flex-1 py-0.5 rounded border text-[calc(0.625rem*var(--cb-text-scale))] transition-colors"
                        style={{
                          background: 'var(--cb-toggle-on-bg)',
                          borderColor: 'var(--cb-toggle-on-border)',
                          color: 'var(--cb-toggle-on-fg)',
                        }}
                        title="进入 2D 编辑器贴附/并环模式（点击原子挂载、点击键并环融合）"
                      >
                        贴附/并环
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {buildSubTab === 'peptide' && (
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                支持 20 种天然 L-氨基酸单字母（如 <span className="font-mono text-sky-300">AGFV</span>、<span className="font-mono text-sky-300">RGD</span>、<span className="font-mono text-sky-300">YGGFL</span>）或三字母连字符写法（<span className="font-mono text-sky-300">Ala-Gly-Phe-Val</span>）。也可在全局查库直接输入 <span className="font-mono text-sky-300">pep:RGD</span>。
              </div>
              <div className="space-y-1.5">
                <label className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300 font-medium">肽链序列 (N → C)</label>
                <input
                  value={pepSeq}
                  onChange={(e) => setPepSeq(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  placeholder="例如 AGFV 或 Ala-Gly-Phe-Val"
                />
                <div className="flex items-center gap-3 pt-1 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pepNAcetyl}
                      onChange={(e) => setPepNAcetyl(e.target.checked)}
                    />
                    N-端乙酰化 (Ac-)
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pepCAmide}
                      onChange={(e) => setPepCAmide(e.target.checked)}
                    />
                    C-端酰胺化 (-NH₂)
                  </label>
                </div>
              </div>

              {peptidePreview.ok ? (
                <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                  <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-sky-300">
                    {peptidePreview.data.sequence3}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">MW</div>
                      <div>{peptidePreview.data.approxMw.toFixed(1)}</div>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">等电点 pI</div>
                      <div className="text-emerald-300">{peptidePreview.data.isoelectricPoint}</div>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">净电荷 pH7.4</div>
                      <div className="text-amber-300">
                        {peptidePreview.data.netChargePh74 >= 0 ? '+' : ''}
                        {peptidePreview.data.netChargePh74}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void insertTemplateSmiles(
                        `多肽 ${peptidePreview.data.sequence3}`,
                        peptidePreview.data.smiles,
                        `多肽构建器 (MW=${peptidePreview.data.approxMw.toFixed(1)}, pI=${peptidePreview.data.isoelectricPoint})`
                      )
                    }
                    className="w-full py-1.5 rounded-md cb-btn-primary font-semibold"
                  >
                    生成多肽 2D/3D 结构到画布
                  </button>
                </div>
              ) : peptidePreview.empty ? (
                <div className="p-2.5 rounded bg-slate-950/60 border border-slate-800 text-slate-400 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  输入 1 字母或 3 字母氨基酸序列后，此处将实时显示分子量、等电点 pI 与生成按钮。
                </div>
              ) : (
                <div className="p-2 rounded bg-rose-950/40 border border-rose-500/40 text-rose-200 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  {peptidePreview.error}
                </div>
              )}
            </div>
          )}

          {buildSubTab === 'nucleic' && (
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
              <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                自动按 5&apos;→3&apos; 磷酸二酯键构建 DNA / RNA 寡核苷酸骨架与手性核糖，同时估算 GC% 与 Wallace 解链温度 Tₘ。全局查库支持 <span className="font-mono text-sky-300">dna:ATGC</span> / <span className="font-mono text-sky-300">rna:AUGC</span>。
              </div>
              <div className="flex gap-1.5">
                {(['DNA', 'RNA'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setNucKind(k);
                      if (k === 'RNA') setNucSeq((s) => s.replace(/T/gi, 'U'));
                      else setNucSeq((s) => s.replace(/U/gi, 'T'));
                    }}
                    className={`flex-1 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-semibold ${
                      nucKind === k
                        ? 'cb-block-active'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <input
                value={nucSeq}
                onChange={(e) => setNucSeq(e.target.value.toUpperCase())}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                placeholder={nucKind === 'DNA' ? '例如 ATGC' : '例如 AUGC'}
              />

              {nucleicPreview.ok ? (
                <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">MW</div>
                      <div>{nucleicPreview.data.approxMw.toFixed(1)}</div>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">GC 含量</div>
                      <div className="text-sky-300">{nucleicPreview.data.gcPercent}%</div>
                    </div>
                    <div className="p-1.5 rounded bg-slate-900">
                      <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">估算 Tₘ</div>
                      <div className="text-amber-300">{nucleicPreview.data.tmCelsius} °C</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void insertTemplateSmiles(
                        `${nucleicPreview.data.kind} 5'-${nucleicPreview.data.sequence}-3'`,
                        nucleicPreview.data.smiles,
                        `核酸构建器 (${nucleicPreview.data.kind}, GC=${nucleicPreview.data.gcPercent}%)`
                      )
                    }
                    className="w-full py-1.5 rounded-md cb-btn-primary font-semibold"
                  >
                    生成寡核苷酸 2D/3D 结构到画布
                  </button>
                </div>
              ) : nucleicPreview.empty ? (
                <div className="p-2.5 rounded bg-slate-950/60 border border-slate-800 text-slate-400 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  输入 5&apos;→3&apos; 碱基序列后，此处将实时计算 MW、GC% 与估算 Tₘ。
                </div>
              ) : (
                <div className="p-2 rounded bg-rose-950/40 border border-rose-500/40 text-rose-200 text-[calc(0.6875rem*var(--cb-text-scale))]">
                  {nucleicPreview.error}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 2 (物化): Molecule-bound PhysChem/Naming/pKa, Quantum HMO/FMO, and Coordination Detection */}
      {inspectorTab === 'tools' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
          <div className="p-2.5 border-b border-slate-800 flex gap-1 bg-slate-950/50 shrink-0">
            {(
              [
                { id: 'physchem', label: '理化/pKa', icon: <Activity className="w-3 h-3" /> },
                { id: 'orbital', label: '量化/轨道', icon: <Orbit className="w-3 h-3" /> },
                { id: 'coord', label: '配位分析', icon: <Gem className="w-3 h-3" /> },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setToolSubTab(s.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[calc(0.6875rem*var(--cb-text-scale))] font-medium ${
                  toolSubTab === s.id
                    ? 'cb-block-active font-semibold'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {s.icon}
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {toolSubTab === 'physchem' && (
              <>
                {activeNode && summary ? (
                  <>
                    <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2.5 space-y-1.5 select-text">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100 truncate">
                          当前分子理化参数 · {activeNode.title}
                        </span>
                        <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-sky-300 shrink-0">
                          {summary.formula}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                        <div className="p-1.5 rounded bg-slate-900">
                          <div className="text-slate-400">分子量 MW</div>
                          <div className="text-slate-100">{summary.mol_weight.toFixed(2)}</div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900">
                          <div className="text-slate-400">精确质量</div>
                          <div className="text-sky-300">{summary.exact_mass.toFixed(4)}</div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900">
                          <div className="text-slate-400">重原子 / 键</div>
                          <div className="text-emerald-300">
                            {activeNode.graph.atoms.filter((a) => a.atomic_num > 1).length} / {activeNode.graph.bonds.length}
                          </div>
                        </div>
                      </div>

                      {/* Naming / SMILES / Custom Alias */}
                      <div className="pt-1.5 border-t border-slate-800/80 space-y-1">
                        <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">规范中文 / IUPAC 系统命名：</div>
                        {iupacZh && (() => {
                          const distinctCommon = formatDistinctCommonName(
                            activeNode?.common_name,
                            iupacZh,
                            cleanNodeIupacEn || offlineIupac
                          );
                          return (
                            <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-medium text-slate-100 break-words">
                              {iupacZh}
                              {distinctCommon ? (
                                <span className="ml-1.5 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                                  （俗称：{distinctCommon}）
                                </span>
                              ) : null}
                            </div>
                          );
                        })()}
                        <div className="font-mono text-[calc(0.6875rem*var(--cb-text-scale))] text-sky-300 break-all">
                          {cleanNodeIupacEn || offlineIupac || '—'}
                        </div>
                        {activeNode?.inchikey && (
                          <div className="font-mono text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">
                            InChIKey: {activeNode.inchikey}
                          </div>
                        )}
                        {activeOclAnalysis?.canonicalSmiles && (
                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400 truncate">
                              SMILES: {activeOclAnalysis.canonicalSmiles}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(activeOclAnalysis.canonicalSmiles);
                                setCopiedSmiles(true);
                                window.setTimeout(() => setCopiedSmiles(false), 1200);
                              }}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-300 shrink-0"
                            >
                              <Copy className="w-2.5 h-2.5" />
                              {copiedSmiles ? '已复制' : '复制'}
                            </button>
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={customAliasInput}
                            onChange={(e) => setCustomAliasInput(e.target.value)}
                            placeholder={`记住自定义俗名（当前：${activeNode.title}）`}
                            className="flex-1 min-w-0 px-2 py-0.5 rounded bg-slate-950/90 border border-slate-700/80 text-[calc(0.625rem*var(--cb-text-scale))] text-slate-200 focus:outline-none focus:border-sky-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = customAliasInput.trim();
                              if (!trimmed || !activeNode) return;
                              const key = activeOclAnalysis?.canonicalSmiles || summary?.formula || activeNode.title;
                              void setUserOverrideName(key, trimmed, activeNode.iupac_en).then(() => {
                                renameNode(activeNode.id, trimmed);
                                setCustomAliasInput('');
                                setAliasSavedHint(true);
                                window.setTimeout(() => setAliasSavedHint(false), 1500);
                              });
                            }}
                            className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-[calc(0.625rem*var(--cb-text-scale))] shrink-0"
                            title="保存为自定义常用名，下次自动优先显示"
                          >
                            {aliasSavedHint ? '已记住' : '记住俗名'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* PhysChem & Drug-Likeness (OpenChemLib real descriptors) */}
                    <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2.5 space-y-1.5 select-text">
                      <div className="font-semibold text-slate-100">物化与成药性描述符 (OpenChemLib)</div>
                      <div className="grid grid-cols-3 gap-1.5 font-mono text-[calc(0.625rem*var(--cb-text-scale))]">
                        <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">cLogP</div>
                          <div className="text-sky-300">
                            {activeOclAnalysis ? activeOclAnalysis.cLogP.toFixed(2) : '…'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">TPSA (Å²)</div>
                          <div className="text-emerald-300">
                            {activeOclAnalysis ? activeOclAnalysis.tpsa.toFixed(1) : '…'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">cLogS</div>
                          <div className="text-slate-200">
                            {activeOclAnalysis ? activeOclAnalysis.cLogS.toFixed(2) : '…'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">HBD / HBA</div>
                          <div className="text-slate-200">
                            {activeOclAnalysis
                              ? `${activeOclAnalysis.hbd} / ${activeOclAnalysis.hba}`
                              : `${summary?.hbd_count ?? 0} / ${summary?.hba_count ?? 0}`}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-slate-900 border border-slate-800 col-span-2">
                          <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">可旋转键</div>
                          <div className="text-slate-200">
                            {activeOclAnalysis ? activeOclAnalysis.rotatableBonds : '…'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const pkaRep = predictPkaAndMicrospecies(activeNode.graph);
                      const condRecs = recommendReactionConditions(activeNode.graph);
                      const colors = ['#38bdf8', '#10b981', '#f59e0b', '#a855f7', '#f43f5e'];
                      return (
                        <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2.5 space-y-2 select-text">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sky-300">实时 pKa 与微物种分布（Hammett/Taft）</span>
                            {pkaRep.isoelectricPoint !== null && (
                              <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">
                                pI ≈ {pkaRep.isoelectricPoint}
                              </span>
                            )}
                          </div>
                          {pkaRep.sites.length === 0 ? (
                            <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                              当前分子未检出水相可电离酸碱位点（pH 0–14 呈中性）。
                            </div>
                          ) : (
                            <>
                              <div className="space-y-1">
                                {pkaRep.sites.map((site, i) => (
                                  <div key={i} className="flex items-center justify-between gap-2 text-[calc(0.6875rem*var(--cb-text-scale))] bg-slate-900/80 rounded px-2 py-1">
                                    <span className="text-slate-200">{site.groupLabel} (#{site.atomId})</span>
                                    <span className="font-mono font-semibold text-amber-300">pKa ≈ {site.pka}</span>
                                  </div>
                                ))}
                              </div>
                              <div className="text-[calc(0.625rem*var(--cb-text-scale))] text-slate-400">
                                生理 pH 7.4 优势形态：<span className="text-emerald-300 font-medium">{pkaRep.dominantAtPh74.label}</span>（{pkaRep.dominantAtPh74.fractionPct}%，净电荷 {pkaRep.dominantAtPh74.netCharge > 0 ? '+' : ''}{pkaRep.dominantAtPh74.netCharge}）
                              </div>
                              <svg viewBox="0 0 260 90" className="w-full h-24 rounded bg-slate-900 border border-slate-800">
                                <line x1="22" y1="74" x2="250" y2="74" stroke="#334155" strokeWidth="1" />
                                <line x1="22" y1="10" x2="22" y2="74" stroke="#334155" strokeWidth="1" />
                                {pkaRep.speciesLabels.map((lbl, sIdx) => {
                                  const pts = pkaRep.curve
                                    .map((pt) => {
                                      const x = 22 + (pt.ph / 14) * 228;
                                      const y = 74 - (pt.fractions[sIdx] ?? 0) * 62;
                                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                                    })
                                    .join(' ');
                                  return (
                                    <polyline
                                      key={lbl}
                                      fill="none"
                                      stroke={colors[sIdx % colors.length]}
                                      strokeWidth="1.8"
                                      points={pts}
                                    />
                                  );
                                })}
                                <text x="22" y="86" fontSize="8" fill="#94a3b8">pH 0</text>
                                <text x="130" y="86" fontSize="8" fill="#94a3b8">7</text>
                                <text x="236" y="86" fontSize="8" fill="#94a3b8">14</text>
                              </svg>
                              {condRecs.length > 0 && (
                                <div className="space-y-1 pt-1 border-t border-slate-800">
                                  <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold text-emerald-300">数据驱动碱 / 溶剂条件推荐</div>
                                  {condRecs.map((rec, rIdx) => (
                                    <div key={rIdx} className="rounded bg-slate-900/70 border border-slate-800 px-2 py-1 text-[calc(0.625rem*var(--cb-text-scale))] space-y-0.5">
                                      <div className="font-semibold text-slate-200">{rec.goal}：{rec.recommendedBaseOrReagent}</div>
                                      <div className="text-slate-400">{rec.solvent} · {rec.tempRange}</div>
                                      <div className="text-slate-300">{rec.rationale}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-400">
                    请先选中画布上的分子或反应中间体以查看实时理化与酸碱分布。
                  </div>
                )}
              </>
            )}

            {toolSubTab === 'orbital' && (
              <>
                {!activeNode || !huckel ? (
                  <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-400">
                    请先选中分子节点以计算 Hückel 前线分子轨道 (HOMO / LUMO)。
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">Hückel 分子轨道 (HMO/FMO)</span>
                      {huckel.hasPiSystem && (
                        <div className="flex gap-1">
                          {(['none', 'homo', 'lumo'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setOrbitalOverlay3D(m);
                                if (m !== 'none') setInspectorTab('3d');
                              }}
                              className={`px-1.5 py-0.5 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono ${
                                orbitalOverlay3D === m
                                  ? 'cb-block-active'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                              title="在 3D 视窗渲染真实体积波函数等值面"
                            >
                              {m === 'none' ? '关' : `3D ${m.toUpperCase()}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {!huckel.hasPiSystem ? (
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">{huckel.aromaticityNote}</div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-1.5 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                          <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                            <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">HOMO–LUMO 能隙</div>
                            <div className="text-emerald-300">
                              {huckel.homoLumoGapBeta !== null
                                ? `${huckel.homoLumoGapBeta.toFixed(2)} |β| (${huckel.homoLumoGapEv?.toFixed(1)} eV)`
                                : '—'}
                            </div>
                          </div>
                          <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                            <div className="text-[calc(0.5625rem*var(--cb-text-scale))] text-slate-400">π 离域能</div>
                            <div className="text-amber-300">
                              {huckel.delocalizationEnergyBeta.toFixed(2)} |β|
                            </div>
                          </div>
                        </div>
                        <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">{huckel.aromaticityNote}</div>
                        <div className="max-h-56 overflow-y-auto space-y-1">
                          {[...huckel.orbitals].reverse().map((o) => (
                            <div
                              key={o.index}
                              className={`flex items-center justify-between px-2 py-1 rounded text-[calc(0.625rem*var(--cb-text-scale))] font-mono border ${
                                o.label === 'HOMO' || o.label === 'SOMO'
                                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                                  : o.label === 'LUMO'
                                    ? 'bg-violet-500/15 border-violet-500/50 text-violet-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                              }`}
                            >
                              <span>
                                ψ{o.index} ({o.label})
                              </span>
                              <span>
                                α {o.xBeta >= 0 ? `+${o.xBeta.toFixed(2)}` : o.xBeta.toFixed(2)}β
                              </span>
                              <span className="text-amber-300">
                                {o.occupancy === 2 ? '↑↓' : o.occupancy === 1 ? '↑' : '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            )}

            {toolSubTab === 'coord' && (
              <>
                {!activeNode ? (
                  <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-400">
                    请先选中分子节点或中间体。
                  </div>
                ) : !detectedComplex ? (
                  <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                    <div className="font-semibold text-slate-200">
                      当前分子不含过渡金属配位中心
                    </div>
                    <p className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400 leading-relaxed">
                      「{activeNode.title}」未检出 d 区过渡金属原子（Ti–Cu / Pd / Pt / Ru 等），因此不适用晶体场分裂（CFT）分析。如需自由演练过渡金属配合物的 d 轨道分裂与溶液显色，请使用顶部工具箱中的晶体场 CFT 计算器。
                    </p>
                    <button
                      type="button"
                      onClick={() => openQuantumModal('cft')}
                      className="cb-btn-secondary px-2.5 py-1 rounded inline-flex items-center gap-1.5 text-[calc(0.6875rem*var(--cb-text-scale))]"
                    >
                      <Wrench className="w-3 h-3" />
                      打开顶部工具箱 · 晶体场 CFT
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sky-300">
                          检测到配位中心：{detectedComplex.metalSymbol} (#{detectedComplex.metalAtom.id})
                        </span>
                        <span className="font-mono text-[calc(0.625rem*var(--cb-text-scale))] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                          CN = {detectedComplex.cn}
                        </span>
                      </div>
                      <div className="text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-400">
                        配位原子：{detectedComplex.donorSummary} · 推断构型：
                        {detectedComplex.detectedGeom === 'octahedral'
                          ? '八面体 Oh'
                          : detectedComplex.detectedGeom === 'square_planar'
                          ? '平面四方 D4h'
                          : '四面体 Td'}
                      </div>
                    </div>

                    {detectedComplex.isClosedShellD10 ? (
                      <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                        {detectedComplex.metalSymbol} 为 d¹⁰ 满壳层金属中心（CFSE = 0，抗磁性 μ = 0 BM，无 d–d 跃迁显色）。
                      </div>
                    ) : detectedComplex.analysis ? (
                      <>
                        <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center gap-3">
                          <div
                            className="w-12 h-12 rounded-full border-2 border-slate-600 shrink-0 shadow-inner"
                            style={{ backgroundColor: detectedComplex.analysis.observedColorHex }}
                          />
                          <div className="space-y-0.5 text-[calc(0.6875rem*var(--cb-text-scale))]">
                            <div className="font-semibold text-slate-100">
                              {detectedComplex.detectedMetalSpec?.label} · {detectedComplex.detectedLigandSpec.formula} 估算：{detectedComplex.analysis.observedColorName} ({detectedComplex.analysis.spinState})
                            </div>
                            <div className="font-mono text-sky-300">
                              Δ = {detectedComplex.analysis.deltaCm1.toFixed(0)} cm⁻¹ · λ ≈ {detectedComplex.analysis.lambdaAbsNm ? `${detectedComplex.analysis.lambdaAbsNm.toFixed(0)} nm` : '无可见吸收'}
                            </div>
                            <div className="font-mono text-slate-400">
                              μ = {detectedComplex.analysis.magneticMomentBM.toFixed(2)} BM · JT: {detectedComplex.analysis.jahnTeller}
                            </div>
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1.5">
                          <div className="text-[calc(0.6875rem*var(--cb-text-scale))] font-mono text-emerald-300">
                            CFSE = {detectedComplex.analysis.cfseFormulaText} ({detectedComplex.analysis.cfseKjMol.toFixed(1)} kJ/mol)
                          </div>
                          <div className="space-y-1 pt-1">
                            {detectedComplex.analysis.levels.map((lv) => (
                              <div
                                key={lv.label}
                                className="flex items-center justify-between px-2 py-1 rounded bg-slate-900 border border-slate-800 font-mono text-[calc(0.625rem*var(--cb-text-scale))]"
                              >
                                <span className="text-sky-300">{lv.label}</span>
                                <span className="text-slate-400">
                                  {lv.energyRelDeltaO >= 0 ? `+${lv.energyRelDeltaO.toFixed(2)}` : lv.energyRelDeltaO.toFixed(2)} Δ₀
                                </span>
                                <span className="text-amber-300">
                                  {lv.slotElectrons.map((occ) => (occ === 2 ? '[↑↓]' : occ === 1 ? '[↑ ]' : '[  ]')).join(' ')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[calc(0.6875rem*var(--cb-text-scale))] text-slate-300">
                        已识别重过渡金属 {detectedComplex.metalSymbol}（4d/5d 元素通常呈现大分裂能低自旋配位）；精细 3d 参数模拟可在顶部「工具箱 → 晶体场 CFT 独立计算器」中演练。
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      </>
      )}
    </aside>
  );
};
