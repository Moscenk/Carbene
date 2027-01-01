import { invoke } from '@tauri-apps/api/core';
import { getRecentDiagnosticLogs, type DiagnosticLogEntry } from './diagnosticLog';
import { extractVisibleCanvasSnapshot, extractVisibleReportSnapshot } from './feedbackCapture';
import { graphToSmilesWorker } from './oclWorkerClient';
import { computeSummary } from '../kernel/localKernel';
import { stripFormulaSuffixFromTitle } from '../kernel/physicalStateEngine';
import type { CanvasNode, ReactionEdge } from '../kernel/types';
import type { WorkspaceState } from '../store/useWorkspaceStore';

export interface FeedbackSpeciesItem {
  title: string;
  formula?: string;
  smiles?: string;
  coeff?: number;
  charge?: number;
  phase?: string;
  role?: string;
  written?: boolean;
  notes?: string;
}

export interface FeedbackCandidateItem {
  smiles: string;
  displayLabel?: string;
  reactionLabel?: string;
  score?: number;
  deltaGKjMol?: number | null;
  deltaGSource?: string | null;
  deltaGDaggerKjMol?: number | null;
  barrierSource?: string | null;
  tracks?: string[];
  atomMismatchWarning?: string | null;
}

export interface FeedbackStage2Meta {
  engine?: string;
  status?: string;
  confidenceTier?: string | null;
  deltaGKjMol?: number | null;
  deltaGSource?: string | null;
  deltaGDaggerKjMol?: number | null;
  kineticVerdict?: string | null;
  aiTopSmiles?: string | null;
  aiConfidence?: number | null;
  consensusSummary?: string;
  summary?: string;
  missingThermoData?: boolean;
  missingThermoSpecies?: string[];
  spectatorFormulas?: string[];
}

export interface ReactionFeedbackInput {
  reactionTitle: string;
  equation: string;
  reactants: FeedbackSpeciesItem[];
  products: FeedbackSpeciesItem[];
  catalysts?: FeedbackSpeciesItem[];
  solvents?: FeedbackSpeciesItem[];
  canvasSpecies?: FeedbackSpeciesItem[];
  stage1Products?: FeedbackSpeciesItem[];
  conditions: {
    solvent?: string;
    tempK?: number;
    pressureBar?: number;
    wavelengthNm?: number;
    reagentsText?: string;
  };
  thermo: {
    deltaGKjMol?: number | null;
    deltaGSource?: string | null;
    stage1DeltaGKjMol?: number | null;
    deltaGDaggerKjMol?: number | null;
    barrierSource?: string | null;
    confidenceTier?: string | null;
    participatingTracks?: string[];
    kineticsSummary?: string;
    halfLifeLabel?: string;
    sigmaKjMol?: number;
    selectivityRangeLabel?: string;
    lowConfidenceAbstain?: boolean;
    refinementReason?: string | null;
  };
  pipeline?: {
    funnelStage?: string;
    stage1Blocked?: boolean;
    stage2Resolved?: boolean;
    isStage2Running?: boolean;
    isStale?: boolean;
    autoMaterializeDeferredReason?: string;
    writeError?: string;
    safetyWarning?: string;
    stoichNotice?: string;
    stoichSummary?: string;
    recommendedSolventText?: string;
    solventConflictText?: string;
    mechanismName?: string;
    mechanismStages?: string[];
    intermediates?: string[];
    competingPathways?: string[];
  };
  stage2Meta?: FeedbackStage2Meta | null;
  summary: string;
  stage2Details?: string[];
  aiCandidates?: FeedbackCandidateItem[];
  engines?: {
    reactionT5Ready?: boolean;
    graphEditOnnxReady?: boolean;
    xtbReady?: boolean;
  };
  visibleReportText?: string;
  visibleCanvasText?: string;
  displaySettings?: {
    hydrogenDisplayMode?: string;
    superatomMode?: string;
    aromaticityStyle?: string;
    showDelocalizedPi?: boolean;
    strokeWidthScale?: number;
  };
  edgeMeta?: {
    yieldPercent?: number | null;
    arrowKind?: string;
    stepLabel?: string;
    reagentsText?: string;
  };
  diagnosticLogs?: DiagnosticLogEntry[];
  screenshotDataUrl?: string | null;
  locale?: string;
  userNote?: string;
}

export interface BuiltReactionFeedback {
  appVersion: string;
  platform: string;
  runtime: 'desktop' | 'web';
  markdown: string;
  payload: Record<string, unknown>;
  payloadJson: string;
  githubIssueUrl: string;
}

export interface ReactionFeedbackResult {
  ok: boolean;
  id?: number;
  storage?: string;
  issueUrl?: string | null;
  copiedFallback?: boolean;
  githubIssueUrl: string;
  error?: string;
}

export interface CollectFeedbackArgs {
  activeReportEdge: ReactionEdge | null;
  lastSandboxReport: NonNullable<WorkspaceState['lastSandboxReport']>;
  nodeMap: Map<string, CanvasNode>;
  sandboxConditions: WorkspaceState['sandboxConditions'];
  effectiveReportTitle: string;
  effectiveReportSummary: string;
  activeReportThermo?: WorkspaceState['edgeThermoById'][string];
  reactionT5Ready: boolean;
  graphEditOnnxReady: boolean;
  xtbReady: boolean;
  locale: string;
  userNote: string;
  displaySettings?: ReactionFeedbackInput['displaySettings'];
  screenshotDataUrl?: string | null;
}

function getAppVersion(): string {
  try {
    return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown';
  } catch {
    return 'unknown';
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function getFeedbackEndpoint(): string {
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('carbene.pages.dev')) {
    return '/api/feedback';
  }
  return 'https://carbene.pages.dev/api/feedback';
}

function fmtSpecies(list: FeedbackSpeciesItem[]): string[] {
  return list.map((s) => {
    const parts: string[] = [];
    if (s.coeff && s.coeff !== 1) parts.push(`${s.coeff}x`);
    parts.push(s.title || '(untitled)');
    if (s.formula) parts.push(`[${s.formula}]`);
    if (s.smiles) parts.push(`SMILES: \`${s.smiles}\``);
    if (typeof s.charge === 'number' && s.charge !== 0) parts.push(`q=${s.charge > 0 ? `+${s.charge}` : s.charge}`);
    if (s.phase) parts.push(`phase=${s.phase}`);
    if (s.role) parts.push(`role=${s.role}`);
    if (typeof s.written === 'boolean') parts.push(s.written ? '[已写入画布]' : '[未自动写入]');
    if (s.notes) parts.push(`(${s.notes.slice(0, 120)})`);
    return `- ${parts.join(' · ')}`;
  });
}

async function safeSmiles(graph: CanvasNode['graph'] | undefined): Promise<string | undefined> {
  if (!graph || graph.atoms.length === 0) return undefined;
  try {
    const s = await graphToSmilesWorker(graph);
    if (s && s.trim()) return s.trim();
  } catch {
    // fall through to structural summary
  }
  const q = graph.atoms.reduce((acc, a) => acc + (a.formal_charge || 0), 0);
  const rad = graph.atoms.reduce((acc, a) => acc + (a.radical_electrons || 0), 0);
  return `[graph:${graph.atoms.length}a/${graph.bonds.length}b/q=${q}/rad=${rad}]`;
}

async function mapNodeRefs(
  refs: Array<{ node_id: string; coeff?: number }> | undefined,
  nodeMap: Map<string, CanvasNode>,
  role?: string
): Promise<FeedbackSpeciesItem[]> {
  if (!refs || refs.length === 0) return [];
  return Promise.all(
    refs.map(async (r) => {
      const n = nodeMap.get(r.node_id);
      const sum = n?.graph ? computeSummary(n.graph) : null;
      return {
        title: stripFormulaSuffixFromTitle(n?.title || r.node_id),
        formula: sum?.formula,
        smiles: await safeSmiles(n?.graph),
        coeff: r.coeff,
        charge: sum?.net_charge ?? undefined,
        role,
      };
    })
  );
}

export async function collectReactionFeedbackInput(args: CollectFeedbackArgs): Promise<ReactionFeedbackInput> {
  const {
    activeReportEdge,
    lastSandboxReport,
    nodeMap,
    sandboxConditions,
    effectiveReportTitle,
    effectiveReportSummary,
    activeReportThermo,
    reactionT5Ready,
    graphEditOnnxReady,
    xtbReady,
    locale,
    userNote,
    displaySettings,
    screenshotDataUrl,
  } = args;
  const cond = lastSandboxReport.conditionsUsed ?? sandboxConditions;

  const reactants = activeReportEdge
    ? await mapNodeRefs(activeReportEdge.reactants, nodeMap)
    : await mapNodeRefs(
        (lastSandboxReport.stage1ReactantIds ?? []).map((id) => ({ node_id: id })),
        nodeMap
      );
  const catalysts = activeReportEdge ? await mapNodeRefs(activeReportEdge.catalysts, nodeMap, 'catalyst') : [];
  const solvents = activeReportEdge ? await mapNodeRefs(activeReportEdge.solvents, nodeMap, 'solvent') : [];

  const stage1Products: FeedbackSpeciesItem[] = await Promise.all(
    (lastSandboxReport.stage1Products ?? []).map(async (p) => ({
      title: stripFormulaSuffixFromTitle(p.title),
      formula: p.formula,
      smiles: await safeSmiles(p.graph),
      written: Boolean(p.writtenNodeId),
      notes: p.notes || undefined,
    }))
  );

  const products: FeedbackSpeciesItem[] =
    activeReportEdge && activeReportEdge.products.length > 0
      ? await mapNodeRefs(activeReportEdge.products, nodeMap)
      : stage1Products;

  const canvasSpecies: FeedbackSpeciesItem[] = await Promise.all(
    Array.from(nodeMap.values())
      .slice(0, 20)
      .map(async (n) => {
        const sum = n.graph ? computeSummary(n.graph) : null;
        return {
          title: stripFormulaSuffixFromTitle(n.title || n.id),
          formula: sum?.formula,
          smiles: await safeSmiles(n.graph),
          charge: sum?.net_charge ?? undefined,
          role: n.stoich_mode ? `${n.stoich_mode}${n.stoich_ratio ? `:${n.stoich_ratio}` : ''}` : undefined,
        };
      })
  );

  const eqLeft = reactants.map((r) => `${r.coeff && r.coeff > 1 ? `${r.coeff} ` : ''}${r.title}`).join(' + ');
  const eqRight = products.map((p) => `${p.coeff && p.coeff > 1 ? `${p.coeff} ` : ''}${p.title}`).join(' + ');
  const s2 = lastSandboxReport.stage2Report;
  const recSol = lastSandboxReport.recommendedSolvent;
  const solConf = lastSandboxReport.solventConflict;

  return {
    reactionTitle: effectiveReportTitle || 'Untitled Reaction',
    equation: `${eqLeft || '(none)'} -> ${eqRight || '(pending)'}`,
    reactants,
    products,
    catalysts,
    solvents,
    canvasSpecies,
    stage1Products,
    conditions: {
      solvent: cond.solvent,
      tempK: cond.tempK,
      pressureBar: cond.pressureBar ?? undefined,
      wavelengthNm: cond.wavelengthNm ?? undefined,
      reagentsText: activeReportEdge?.reagents_text || lastSandboxReport.stage1ReagentsText,
    },
    thermo: {
      deltaGKjMol: s2?.deltaGKjMol ?? activeReportThermo?.deltaGKjMol ?? null,
      deltaGSource: s2?.deltaGSource ?? activeReportThermo?.source ?? null,
      stage1DeltaGKjMol: lastSandboxReport.stage1DeltaGKjMol ?? null,
      deltaGDaggerKjMol: s2?.deltaGDaggerKjMol ?? lastSandboxReport.deltaGDaggerKjMol ?? null,
      barrierSource: lastSandboxReport.barrierSource ?? null,
      confidenceTier: lastSandboxReport.confidenceTier ?? s2?.confidenceTier ?? null,
      participatingTracks: s2?.participatingTracks ?? [],
      kineticsSummary: lastSandboxReport.kineticsSummary,
      halfLifeLabel: lastSandboxReport.halfLifeLabel,
      sigmaKjMol: lastSandboxReport.sigmaKjMol,
      selectivityRangeLabel: lastSandboxReport.selectivityRangeLabel,
      lowConfidenceAbstain: lastSandboxReport.lowConfidenceAbstain,
      refinementReason: lastSandboxReport.refinementReason,
    },
    pipeline: {
      funnelStage: lastSandboxReport.funnelStage,
      stage1Blocked: lastSandboxReport.stage1Blocked,
      stage2Resolved: lastSandboxReport.stage2Resolved,
      isStage2Running: lastSandboxReport.isStage2Running,
      isStale: lastSandboxReport.isStale,
      autoMaterializeDeferredReason: lastSandboxReport.autoMaterializeDeferredReason,
      writeError: lastSandboxReport.writeError,
      safetyWarning: lastSandboxReport.safetyWarning,
      stoichNotice: lastSandboxReport.stoichNotice,
      stoichSummary: lastSandboxReport.stoichSummary,
      recommendedSolventText: recSol ? `${recSol.label || recSol.solvent} (${recSol.reason})` : undefined,
      solventConflictText: solConf ? `[${solConf.severity}] ${solConf.title}: ${solConf.shortReason}` : undefined,
      mechanismName: lastSandboxReport.mechanismName,
      mechanismStages: (lastSandboxReport.mechanismStages ?? []).map(
        (st, i) => `${i + 1}. ${st.label || st.shortLabel}${st.description ? `: ${st.description}` : ''}`
      ),
      intermediates: (lastSandboxReport.intermediates ?? []).map((im) => `${im.title}${im.formula ? ` [${im.formula}]` : ''}`),
      competingPathways: (lastSandboxReport.competingPathways ?? []).map(
        (cp) => `${cp.label} [${cp.severity}, ${cp.estimatedShare}]: ${cp.mechanism}${cp.sideProducts ? ` -> ${cp.sideProducts}` : ''}`
      ),
    },
    stage2Meta: s2
      ? {
          engine: s2.engine,
          status: s2.status,
          confidenceTier: s2.confidenceTier ?? null,
          deltaGKjMol: s2.deltaGKjMol ?? null,
          deltaGSource: s2.deltaGSource ?? null,
          deltaGDaggerKjMol: s2.deltaGDaggerKjMol ?? null,
          kineticVerdict: s2.kineticVerdict ?? null,
          aiTopSmiles: s2.aiTopSmiles ?? null,
          aiConfidence: s2.aiConfidence ?? null,
          consensusSummary: s2.consensusSummary,
          summary: s2.summary,
          missingThermoData: s2.missingThermoData,
          missingThermoSpecies: s2.missingThermoSpecies,
          spectatorFormulas: s2.spectatorFormulas,
        }
      : null,
    summary: effectiveReportSummary || '',
    stage2Details: s2?.details ?? [],
    aiCandidates: (s2?.aiCandidates ?? []).slice(0, 10).map((c) => ({
      smiles: c.smiles,
      displayLabel: c.displayLabel,
      reactionLabel: c.reactionLabel,
      score: c.score,
      deltaGKjMol: c.deltaGKjMol,
      deltaGSource: c.deltaGSource,
      deltaGDaggerKjMol: c.deltaGDaggerKjMol,
      barrierSource: c.barrierSource,
      tracks: c.tracks,
      atomMismatchWarning: c.atomMismatchWarning,
    })),
    engines: { reactionT5Ready, graphEditOnnxReady, xtbReady },
    visibleReportText: extractVisibleReportSnapshot(5000),
    visibleCanvasText: extractVisibleCanvasSnapshot(2500),
    displaySettings,
    edgeMeta: activeReportEdge
      ? {
          yieldPercent: activeReportEdge.yield_percent ?? null,
          arrowKind: activeReportEdge.arrow_kind,
          stepLabel: activeReportEdge.step_label,
          reagentsText: activeReportEdge.reagents_text,
        }
      : undefined,
    diagnosticLogs: getRecentDiagnosticLogs(40),
    screenshotDataUrl: screenshotDataUrl ?? null,
    locale,
    userNote,
  };
}

export function buildReactionBugReport(input: ReactionFeedbackInput): BuiltReactionFeedback {
  const appVersion = getAppVersion();
  const runtime: 'desktop' | 'web' = isTauriRuntime() ? 'desktop' : 'web';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const platform = `${runtime === 'desktop' ? 'Tauri Desktop' : 'Web Demo'} (${ua.slice(0, 80)})`;
  const timestamp = new Date().toISOString();
  const userNote = (input.userNote ?? '').trim();

  const lines: string[] = [
    `### Reaction Calculation Bug Report`,
    '',
    `- **Version**: \`v${appVersion}\``,
    `- **Runtime**: ${platform}`,
    `- **Locale**: \`${input.locale || 'zh'}\``,
    `- **Time**: \`${timestamp}\``,
    `- **Reaction**: ${input.reactionTitle || '(untitled)'}`,
    `- **Equation**: \`${input.equation || '(empty)'}\``,
  ];

  if (userNote) {
    lines.push('', '### User Note', '', userNote);
  }

  lines.push('', '### Reactants', ...(input.reactants.length ? fmtSpecies(input.reactants) : ['- (none)']));
  if (input.catalysts?.length) lines.push('', '### Catalysts (on Edge)', ...fmtSpecies(input.catalysts));
  if (input.solvents?.length) lines.push('', '### Solvents (on Edge)', ...fmtSpecies(input.solvents));
  lines.push('', '### Products (Written / Active)', ...(input.products.length ? fmtSpecies(input.products) : ['- (none)']));
  if (input.stage1Products?.length) {
    lines.push('', '### Stage 1 Suggested / Preview Products', ...fmtSpecies(input.stage1Products));
  }
  if (input.canvasSpecies?.length) {
    lines.push('', '### All Canvas Species', ...fmtSpecies(input.canvasSpecies));
  }

  lines.push(
    '',
    '### Conditions',
    `- **Solvent**: \`${input.conditions.solvent || 'neat'}\``,
    `- **Temperature**: ${typeof input.conditions.tempK === 'number' ? `${input.conditions.tempK.toFixed(2)} K` : 'N/A'}`,
    `- **Pressure**: ${typeof input.conditions.pressureBar === 'number' ? `${input.conditions.pressureBar} bar` : '1 bar'}`,
    ...(input.conditions.wavelengthNm ? [`- **Light**: ${input.conditions.wavelengthNm} nm`] : []),
    ...(input.conditions.reagentsText ? [`- **Reagents**: ${input.conditions.reagentsText}`] : []),
  );

  lines.push(
    '',
    '### Thermodynamics & Kinetics',
    `- **Confidence Tier**: \`${input.thermo.confidenceTier || 'N/A'}\``,
    `- **ΔG (Stage 2 / Calc)**: ${typeof input.thermo.deltaGKjMol === 'number' ? `${input.thermo.deltaGKjMol.toFixed(2)} kJ/mol (${input.thermo.deltaGSource || 'unknown'})` : 'N/A'}`,
    ...(typeof input.thermo.stage1DeltaGKjMol === 'number'
      ? [`- **ΔG° (Stage 1 Est)**: ${input.thermo.stage1DeltaGKjMol.toFixed(2)} kJ/mol`]
      : []),
    `- **ΔG‡**: ${typeof input.thermo.deltaGDaggerKjMol === 'number' ? `${input.thermo.deltaGDaggerKjMol.toFixed(2)} kJ/mol (${input.thermo.barrierSource || 'unknown'})` : 'N/A'}`,
    ...(input.thermo.kineticsSummary ? [`- **Kinetics**: ${input.thermo.kineticsSummary}`] : []),
    ...(input.thermo.halfLifeLabel ? [`- **Half-Life**: ${input.thermo.halfLifeLabel}`] : []),
    ...(typeof input.thermo.sigmaKjMol === 'number' ? [`- **Uncertainty σ**: ${input.thermo.sigmaKjMol.toFixed(2)} kJ/mol`] : []),
    ...(input.thermo.selectivityRangeLabel ? [`- **Selectivity Range**: ${input.thermo.selectivityRangeLabel}`] : []),
    ...(input.thermo.lowConfidenceAbstain ? [`- **Low-Confidence Abstain**: \`true\``] : []),
    ...(input.thermo.refinementReason ? [`- **Refinement Reason**: ${input.thermo.refinementReason}`] : []),
    ...(input.thermo.participatingTracks?.length ? [`- **Tracks**: ${input.thermo.participatingTracks.join(', ')}`] : []),
  );

  const p = input.pipeline;
  if (p) {
    const pLines = [
      p.funnelStage ? `- **Funnel Stage**: \`${p.funnelStage}\`` : '',
      typeof p.stage1Blocked === 'boolean' ? `- **Stage 1 Blocked**: \`${p.stage1Blocked}\`` : '',
      typeof p.stage2Resolved === 'boolean' ? `- **Stage 2 Resolved**: \`${p.stage2Resolved}\`` : '',
      typeof p.isStage2Running === 'boolean' ? `- **Stage 2 Still Running at Submit**: \`${p.isStage2Running}\`` : '',
      p.isStale ? `- **Report Stale**: \`true\`` : '',
      p.autoMaterializeDeferredReason ? `- **Auto-Materialize Deferred Reason**: ${p.autoMaterializeDeferredReason}` : '',
      p.writeError ? `- **Write Error**: ${p.writeError}` : '',
      p.safetyWarning ? `- **Safety Warning**: ${p.safetyWarning}` : '',
      p.stoichSummary ? `- **Stoichiometry**: ${p.stoichSummary}` : '',
      p.stoichNotice ? `- **Stoich Notice**: ${p.stoichNotice}` : '',
      p.recommendedSolventText ? `- **Recommended Solvent**: ${p.recommendedSolventText}` : '',
      p.solventConflictText ? `- **Solvent Conflict**: ${p.solventConflictText}` : '',
      p.mechanismName ? `- **Mechanism**: ${p.mechanismName}` : '',
    ].filter(Boolean);
    if (pLines.length > 0) lines.push('', '### Pipeline & UI State', ...pLines);
    if (p.mechanismStages?.length) lines.push('', '### Mechanism Stages', ...p.mechanismStages.map((s) => `- ${s}`));
    if (p.intermediates?.length) lines.push('', '### Intermediates', ...p.intermediates.map((s) => `- ${s}`));
    if (p.competingPathways?.length) lines.push('', '### Competing Pathways', ...p.competingPathways.map((s) => `- ${s}`));
  }

  if (input.engines) {
    lines.push(
      '',
      '### Engines',
      `- ReactionT5v2: \`${input.engines.reactionT5Ready ? 'ready' : 'off'}\` · GraphEdit ONNX: \`${input.engines.graphEditOnnxReady ? 'ready' : 'builtin-be'}\` · GFN2-xTB: \`${input.engines.xtbReady ? 'ready' : 'off'}\``,
    );
  }

  if (input.summary) {
    lines.push('', '### Summary', '', input.summary.slice(0, 1800));
  }

  const s2m = input.stage2Meta;
  if (s2m) {
    const s2Lines = [
      s2m.engine ? `- **Engine**: \`${s2m.engine}\` · **Status**: \`${s2m.status || 'unknown'}\`` : '',
      s2m.aiTopSmiles ? `- **AI Top SMILES**: \`${s2m.aiTopSmiles}\`${typeof s2m.aiConfidence === 'number' ? ` (conf=${s2m.aiConfidence.toFixed(3)})` : ''}` : '',
      s2m.consensusSummary ? `- **Consensus**: ${s2m.consensusSummary}` : '',
      s2m.kineticVerdict ? `- **Kinetic Verdict**: ${s2m.kineticVerdict}` : '',
      s2m.missingThermoSpecies?.length ? `- **Missing Thermo Species**: ${s2m.missingThermoSpecies.join(', ')}` : '',
      s2m.spectatorFormulas?.length ? `- **Spectator Formulas**: ${s2m.spectatorFormulas.join(', ')}` : '',
      s2m.summary ? `- **Stage 2 Summary**: ${s2m.summary.slice(0, 1200)}` : '',
    ].filter(Boolean);
    if (s2Lines.length > 0) lines.push('', '### Stage 2 Verification', ...s2Lines);
  }

  const cands = (input.aiCandidates ?? []).slice(0, 10);
  if (cands.length > 0) {
    lines.push(
      '',
      '### All Multi-Engine Candidates',
      ...cands.map((c, i) => {
        const meta = [
          c.displayLabel ? `label="${c.displayLabel}"` : '',
          c.reactionLabel && c.reactionLabel !== c.displayLabel ? `rxn="${c.reactionLabel}"` : '',
          typeof c.score === 'number' ? `score=${c.score.toFixed(3)}` : '',
          typeof c.deltaGKjMol === 'number' ? `ΔG=${c.deltaGKjMol.toFixed(2)} kJ/mol (${c.deltaGSource || '?'})` : '',
          typeof c.deltaGDaggerKjMol === 'number' ? `ΔG‡=${c.deltaGDaggerKjMol.toFixed(2)} kJ/mol (${c.barrierSource || '?'})` : '',
          c.tracks?.length ? `tracks=[${c.tracks.join('+')}]` : '',
          c.atomMismatchWarning ? `warn=${c.atomMismatchWarning}` : '',
        ]
          .filter(Boolean)
          .join(', ');
        return `${i + 1}. \`${c.smiles.slice(0, 220)}\`${meta ? ` (${meta})` : ''}`;
      }),
    );
  }

  const details = (input.stage2Details ?? []).slice(0, 30);
  if (details.length > 0) {
    lines.push('', '### Audit Log', ...details.map((d) => `- ${d.slice(0, 360)}`));
  }

  const visibleSnap = (input.visibleReportText ?? '').trim();
  if (visibleSnap) {
    lines.push(
      '',
      '<details>',
      '<summary>用户界面完整可见内容快照 (Visible Report Panel Snapshot)</summary>',
      '',
      '```text',
      visibleSnap.slice(0, 5000),
      '```',
      '</details>',
    );
  }

  const visibleCanvas = (input.visibleCanvasText ?? '').trim();
  if (visibleCanvas) {
    lines.push(
      '',
      '<details>',
      '<summary>画布卡片可见文字快照 (Visible Canvas Cards Snapshot)</summary>',
      '',
      '```text',
      visibleCanvas.slice(0, 2500),
      '```',
      '</details>',
    );
  }

  const logs = (input.diagnosticLogs ?? []).slice(-40);
  if (logs.length > 0) {
    lines.push(
      '',
      '<details>',
      `<summary>内部运行与控制台日志 (${logs.length} entries)</summary>`,
      '',
      '```text',
      ...logs.map((l) => `[${l.ts}] [${l.level.toUpperCase()}] [${l.scope}] ${l.message}`),
      '```',
      '</details>',
    );
  }

  const markdown = lines.join('\n');
  const issueTitle = `[Reaction Bug] ${input.reactionTitle || input.equation || 'Untitled'} (v${appVersion})`.slice(0, 180);
  const issueBody = markdown.length > 6000 ? `${markdown.slice(0, 5950)}\n\n...(truncated for URL)` : markdown;
  const githubIssueUrl = `https://github.com/Moscenk/Carbene/issues/new?title=${encodeURIComponent(issueTitle)}&labels=reaction-bug&body=${encodeURIComponent(issueBody)}`;

  const payload: Record<string, unknown> = {
    appVersion: `v${appVersion}`,
    platform,
    locale: input.locale || 'zh',
    reactionTitle: input.reactionTitle,
    equation: input.equation,
    userNote,
    reportMarkdown: markdown,
    ...(input.screenshotDataUrl ? { screenshotDataUrl: input.screenshotDataUrl } : {}),
    payload: {
      runtime,
      timestamp,
      reactants: input.reactants,
      products: input.products,
      catalysts: input.catalysts,
      solvents: input.solvents,
      stage1Products: input.stage1Products,
      canvasSpecies: input.canvasSpecies,
      conditions: input.conditions,
      thermo: input.thermo,
      pipeline: input.pipeline,
      stage2Meta: input.stage2Meta,
      engines: input.engines,
      stage2Details: details,
      aiCandidates: cands,
      diagnosticLogs: logs,
      edgeMeta: input.edgeMeta,
      displaySettings: input.displaySettings,
      hasScreenshot: Boolean(input.screenshotDataUrl),
    },
  };

  let payloadJson = JSON.stringify(payload);
  if (payloadJson.length > 490000) {
    delete payload.screenshotDataUrl;
    if (payload.payload && typeof payload.payload === 'object') {
      (payload.payload as Record<string, unknown>).screenshotOmittedReason = 'exceeded_490kb_budget';
      (payload.payload as Record<string, unknown>).hasScreenshot = false;
    }
    payloadJson = JSON.stringify(payload);
  }
  if (payloadJson.length > 490000) {
    payload.payload = { runtime, timestamp, truncated: true };
    payloadJson = JSON.stringify(payload);
  }

  return { appVersion: `v${appVersion}`, platform, runtime, markdown, payload, payloadJson, githubIssueUrl };
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  return false;
}

export async function submitReactionBugReport(input: ReactionFeedbackInput): Promise<ReactionFeedbackResult> {
  const built = buildReactionBugReport(input);
  try {
    let rawText = '';
    if (built.runtime === 'desktop') {
      rawText = await invoke<string>('submit_reaction_feedback', { payloadJson: built.payloadJson });
    } else {
      const resp = await fetch(getFeedbackEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: built.payloadJson,
      });
      rawText = await resp.text();
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}: ${rawText.slice(0, 180)}`);
      }
    }
    const parsed = JSON.parse(rawText) as {
      ok?: boolean;
      id?: number;
      storage?: string;
      issueUrl?: string | null;
      error?: string;
    };
    if (!parsed.ok) {
      throw new Error(parsed.error || 'Server rejected feedback');
    }
    return {
      ok: true,
      id: parsed.id,
      storage: parsed.storage,
      issueUrl: parsed.issueUrl ?? null,
      githubIssueUrl: built.githubIssueUrl,
    };
  } catch (err) {
    const copiedFallback = await copyTextSafely(built.markdown);
    return {
      ok: false,
      copiedFallback,
      githubIssueUrl: built.githubIssueUrl,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
