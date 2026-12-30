import { invoke } from '@tauri-apps/api/core';

export interface FeedbackSpeciesItem {
  title: string;
  formula?: string;
  smiles?: string;
  coeff?: number;
  charge?: number;
  phase?: string;
}

export interface FeedbackCandidateItem {
  smiles: string;
  displayLabel?: string;
  score?: number;
  deltaGKjMol?: number | null;
  deltaGSource?: string | null;
  deltaGDaggerKjMol?: number | null;
  barrierSource?: string | null;
  tracks?: string[];
  atomMismatchWarning?: string | null;
}

export interface ReactionFeedbackInput {
  reactionTitle: string;
  equation: string;
  reactants: FeedbackSpeciesItem[];
  products: FeedbackSpeciesItem[];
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
  };
  summary: string;
  stage2Details?: string[];
  aiCandidates?: FeedbackCandidateItem[];
  engines?: {
    reactionT5Ready?: boolean;
    graphEditOnnxReady?: boolean;
    xtbReady?: boolean;
  };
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
    return `- ${parts.join(' · ')}`;
  });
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
  lines.push('', '### Products', ...(input.products.length ? fmtSpecies(input.products) : ['- (none)']));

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
    ...(input.thermo.participatingTracks?.length
      ? [`- **Tracks**: ${input.thermo.participatingTracks.join(', ')}`]
      : []),
  );

  if (input.engines) {
    lines.push(
      '',
      '### Engines',
      `- ReactionT5v2: \`${input.engines.reactionT5Ready ? 'ready' : 'off'}\` · GraphEdit ONNX: \`${input.engines.graphEditOnnxReady ? 'ready' : 'builtin-be'}\` · GFN2-xTB: \`${input.engines.xtbReady ? 'ready' : 'off'}\``,
    );
  }

  if (input.summary) {
    lines.push('', '### Summary', '', input.summary.slice(0, 1200));
  }

  const details = (input.stage2Details ?? []).slice(0, 12);
  if (details.length > 0) {
    lines.push('', '### Audit Log', ...details.map((d) => `- ${d.slice(0, 260)}`));
  }

  const cands = (input.aiCandidates ?? []).slice(0, 5);
  if (cands.length > 0) {
    lines.push(
      '',
      '### Top Candidates',
      ...cands.map((c, i) => {
        const meta = [
          typeof c.score === 'number' ? `score=${c.score.toFixed(3)}` : '',
          typeof c.deltaGKjMol === 'number' ? `dG=${c.deltaGKjMol.toFixed(1)}` : '',
          c.tracks?.length ? `tracks=[${c.tracks.join('+')}]` : '',
          c.atomMismatchWarning ? `warn=${c.atomMismatchWarning}` : '',
        ]
          .filter(Boolean)
          .join(', ');
        return `${i + 1}. \`${c.smiles.slice(0, 180)}\`${meta ? ` (${meta})` : ''}`;
      }),
    );
  }

  const markdown = lines.join('\n');
  const issueTitle = `[Reaction Bug] ${input.reactionTitle || input.equation || 'Untitled'} (v${appVersion})`.slice(0, 180);
  const issueBody = markdown.length > 5200 ? `${markdown.slice(0, 5150)}\n\n...(truncated)` : markdown;
  const githubIssueUrl = `https://github.com/Moscenk/Carbene/issues/new?title=${encodeURIComponent(issueTitle)}&labels=reaction-bug&body=${encodeURIComponent(issueBody)}`;

  const payload: Record<string, unknown> = {
    appVersion: `v${appVersion}`,
    platform,
    locale: input.locale || 'zh',
    reactionTitle: input.reactionTitle,
    equation: input.equation,
    userNote,
    reportMarkdown: markdown,
    payload: {
      runtime,
      timestamp,
      reactants: input.reactants,
      products: input.products,
      conditions: input.conditions,
      thermo: input.thermo,
      engines: input.engines,
      stage2Details: details,
      aiCandidates: cands,
    },
  };

  let payloadJson = JSON.stringify(payload);
  if (payloadJson.length > 31000) {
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
