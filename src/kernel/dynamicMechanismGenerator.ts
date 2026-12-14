import { elementByNum } from './localKernel';
import type {
  MechAtlasEntry,
  MechVisualStep,
  VisualAtom,
  VisualBond,
} from './mechanismVisualAtlas';
import type { ChemGraph } from './types';

function toSubscriptDigits(n: number): string {
  const map: Record<string, string> = {
    '0': '₀',
    '1': '₁',
    '2': '₂',
    '3': '₃',
    '4': '₄',
    '5': '₅',
    '6': '₆',
    '7': '₇',
    '8': '₈',
    '9': '₉',
  };
  return String(n)
    .split('')
    .map((c) => map[c] ?? c)
    .join('');
}

function formatAtomVisualLabel(
  atomicNum: number,
  implicitH: number,
  formalCharge: number,
  explicitCarbon: boolean
): { label: string; charge?: string } {
  const sym = elementByNum(atomicNum).symbol;
  let label = sym;
  if (atomicNum === 6 && !explicitCarbon) {
    label = 'C';
  } else if (implicitH > 0) {
    label = `${sym}H${implicitH > 1 ? toSubscriptDigits(implicitH) : ''}`;
  }
  const charge =
    formalCharge === 0
      ? undefined
      : formalCharge === 1
        ? '+'
        : formalCharge === -1
          ? '−'
          : formalCharge > 1
            ? `${formalCharge}+`
            : `${Math.abs(formalCharge)}−`;
  return { label, charge };
}

/**
 * 将用户画布上的任意真实分子图自适应缩放投影到 MechanismVisualViewer (520×240) 视口中，
 * 确保图谱直接贴合用户自己绘制的真实底物骨架而非固定死图。
 */
function projectGraphToStage(
  graph: ChemGraph,
  targetBox: { minX: number; maxX: number; minY: number; maxY: number },
  highlightAtomIds: Set<number> = new Set(),
  accentByAtom: Map<number, VisualAtom['accent']> = new Map(),
  idPrefix = 'a'
): {
  atoms: VisualAtom[];
  bonds: VisualBond[];
  atomPos: Map<number, { x: number; y: number; id: string }>;
} {
  if (graph.atoms.length === 0) {
    return { atoms: [], bonds: [], atomPos: new Map() };
  }
  let gMinX = Infinity,
    gMaxX = -Infinity,
    gMinY = Infinity,
    gMaxY = -Infinity;
  for (const a of graph.atoms) {
    gMinX = Math.min(gMinX, a.pos_2d[0]);
    gMaxX = Math.max(gMaxX, a.pos_2d[0]);
    gMinY = Math.min(gMinY, a.pos_2d[1]);
    gMaxY = Math.max(gMaxY, a.pos_2d[1]);
  }
  const gw = Math.max(40, gMaxX - gMinX);
  const gh = Math.max(40, gMaxY - gMinY);
  const tw = targetBox.maxX - targetBox.minX;
  const th = targetBox.maxY - targetBox.minY;
  const scale = Math.min(tw / gw, th / gh, 0.92);
  const gCx = (gMinX + gMaxX) / 2;
  const gCy = (gMinY + gMaxY) / 2;
  const tCx = (targetBox.minX + targetBox.maxX) / 2;
  const tCy = (targetBox.minY + targetBox.maxY) / 2;

  const degMap = new Map<number, number>();
  for (const b of graph.bonds) {
    degMap.set(b.from, (degMap.get(b.from) ?? 0) + 1);
    degMap.set(b.to, (degMap.get(b.to) ?? 0) + 1);
  }

  const atomPos = new Map<number, { x: number; y: number; id: string }>();
  const atoms: VisualAtom[] = graph.atoms.map((a) => {
    const x = Math.round(tCx + (a.pos_2d[0] - gCx) * scale);
    const y = Math.round(tCy + (a.pos_2d[1] - gCy) * scale);
    const id = `${idPrefix}${a.id}`;
    atomPos.set(a.id, { x, y, id });

    const deg = degMap.get(a.id) ?? 0;
    const isHighlighted = highlightAtomIds.has(a.id);
    const isTerminal = deg <= 1 && a.atomic_num === 6;
    const explicitC = isHighlighted || isTerminal || graph.atoms.length <= 5;
    const { label, charge } = formatAtomVisualLabel(
      a.atomic_num,
      a.implicit_h,
      a.formal_charge,
      explicitC
    );
    const lonePairs =
      a.lone_pairs > 0 && isHighlighted
        ? [{ angleDeg: -90 }]
        : undefined;
    return {
      id,
      x,
      y,
      label: a.atomic_num === 6 && !explicitC ? 'C' : label,
      charge,
      lonePairs,
      accent: accentByAtom.get(a.id),
    };
  });

  const bonds: VisualBond[] = graph.bonds.map((b) => ({
    from: `${idPrefix}${b.from}`,
    to: `${idPrefix}${b.to}`,
    style:
      b.order >= 3
        ? 'triple'
        : b.order === 2
          ? 'double'
          : b.stereo === 'Wedge'
            ? 'wedge'
            : b.stereo === 'Dash'
              ? 'dash'
              : 'single',
  }));

  return { atoms, bonds, atomPos };
}

function findLeavingGroupSite(graph: ChemGraph): {
  alphaCarbonId: number;
  leavingAtomId: number;
  leavingSymbol: string;
  betaCarbonId: number | null;
} | null {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  const adj = new Map<number, number[]>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  for (const b of graph.bonds) {
    if (b.order !== 1) continue;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    const isHalo1 = [17, 35, 53].includes(a1.atomic_num);
    const isHalo2 = [17, 35, 53].includes(a2.atomic_num);
    let cAtom = null;
    let xAtom = null;
    if (a1.atomic_num === 6 && isHalo2) {
      cAtom = a1;
      xAtom = a2;
    } else if (a2.atomic_num === 6 && isHalo1) {
      cAtom = a2;
      xAtom = a1;
    }
    if (!cAtom || !xAtom) continue;

    const betaId =
      (adj.get(cAtom.id) ?? []).find((nid) => {
        const nb = amap.get(nid);
        return nb && nb.atomic_num === 6 && (nb.implicit_h > 0 || (adj.get(nid)?.length ?? 0) < 4);
      }) ?? null;

    return {
      alphaCarbonId: cAtom.id,
      leavingAtomId: xAtom.id,
      leavingSymbol: elementByNum(xAtom.atomic_num).symbol,
      betaCarbonId: betaId,
    };
  }
  return null;
}

function findCarbonylSite(graph: ChemGraph): { carbonId: number; oxygenId: number } | null {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  for (const b of graph.bonds) {
    if (b.order !== 2) continue;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    if (a1.atomic_num === 6 && a2.atomic_num === 8) return { carbonId: a1.id, oxygenId: a2.id };
    if (a2.atomic_num === 6 && a1.atomic_num === 8) return { carbonId: a2.id, oxygenId: a1.id };
  }
  return null;
}

function findAlkeneSite(graph: ChemGraph): { c1Id: number; c2Id: number } | null {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  for (const b of graph.bonds) {
    if (b.order !== 2) continue;
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (a1?.atomic_num === 6 && a2?.atomic_num === 6) {
      return { c1Id: a1.id, c2Id: a2.id };
    }
  }
  return null;
}

function inferNucleophileLabel(reagentsText: string): { label: string; charge?: string; name: string } {
  const r = reagentsText.toLowerCase();
  if (/cn|氰/.test(r)) return { label: 'CN', charge: '−', name: '氰根离子' };
  if (/nh3|amine|氨|胺/.test(r)) return { label: 'NH₃', name: '氨亲核试剂' };
  if (/ome|meo|甲氧/.test(r)) return { label: 'MeO', charge: '−', name: '甲氧负离子' };
  if (/oet|eto|乙氧/.test(r)) return { label: 'EtO', charge: '−', name: '乙氧负离子' };
  if (/n3|叠氮/.test(r)) return { label: 'N₃', charge: '−', name: '叠氮负离子' };
  return { label: 'HO', charge: '−', name: '氢氧根亲核试剂' };
}

/**
 * 动态底物机理图谱生成器：
 * 直接基于用户画布上真实的反应物拓扑与几何坐标，实时合成带语义几何锚定的 2e 分步弯箭头图谱，
 * 让用户在自己画的任意卤代烃 / 烯烃 / 醛酮底物上看到真实贴合的教科书分步弯箭头演示。
 */
export function generateDynamicVisualMechanism(
  reactantGraph: ChemGraph,
  productGraph: ChemGraph | null,
  reagentsText: string,
  reactantTitle = '当前底物'
): MechAtlasEntry | null {
  if (!reactantGraph || reactantGraph.atoms.length === 0) return null;
  const rLower = reagentsText.toLowerCase();

  // 1. E2 双分子消除：C(β)-C(α)-X + 强碱/t-BuOK/KOH/加热消除
  const rxSite = findLeavingGroupSite(reactantGraph);
  if (
    rxSite &&
    rxSite.betaCarbonId !== null &&
    /t-buok|buok|ko-t-bu|消除|e2|koh.*(?:etoh|δ|热|heat)|naoh.*(?:etoh|δ|热)/i.test(reagentsText)
  ) {
    const accent = new Map<number, VisualAtom['accent']>([
      [rxSite.alphaCarbonId, 'carbene'],
      [rxSite.betaCarbonId, 'nucleophile'],
      [rxSite.leavingAtomId, 'leaving'],
    ]);
    const proj1 = projectGraphToStage(
      reactantGraph,
      { minX: 165, maxX: 465, minY: 44, maxY: 205 },
      new Set([rxSite.alphaCarbonId, rxSite.betaCarbonId, rxSite.leavingAtomId]),
      accent,
      's1_'
    );
    const bPos = proj1.atomPos.get(rxSite.betaCarbonId)!;
    const aPos = proj1.atomPos.get(rxSite.alphaCarbonId)!;
    const xPos = proj1.atomPos.get(rxSite.leavingAtomId)!;
    const baseAtom: VisualAtom = {
      id: 's1_base',
      x: Math.max(46, bPos.x - 95),
      y: Math.max(42, bPos.y - 54),
      label: /buok/i.test(reagentsText) ? 't-BuO' : 'HO',
      charge: '−',
      lonePairs: [{ angleDeg: 18 }],
      accent: 'nucleophile',
    };
    const betaH: VisualAtom = {
      id: 's1_hb',
      x: Math.round((baseAtom.x + bPos.x) / 2 + 12),
      y: Math.max(44, bPos.y - 46),
      label: 'H',
    };

    const step1: MechVisualStep = {
      stepNumber: 1,
      title: `步骤 1：在「${reactantTitle}」上一步协同反式 E2 消除`,
      stageKind: 'transition_state',
      atoms: [...proj1.atoms, baseAtom, betaH],
      bonds: [...proj1.bonds, { from: bPos.id, to: 's1_hb', style: 'single' }],
      arrows: [
        {
          kind: '2e',
          from: { lonePair: 's1_base', index: 0 },
          to: { atom: 's1_hb' },
          bend: -24,
          label: '夺取 β-H',
        },
        {
          kind: '2e',
          from: { bond: [bPos.id, 's1_hb'] },
          to: { bond: [bPos.id, aPos.id] },
          bend: -22,
          label: '生成 C=C π键',
        },
        {
          kind: '2e',
          from: { bond: [aPos.id, xPos.id] },
          to: { atom: xPos.id },
          bend: -22,
          label: `${rxSite.leavingSymbol}⁻ 离去`,
        },
      ],
      callouts: [
        { x: 260, y: 222, text: `实时贴合底物：C${rxSite.betaCarbonId}–H 与 C${rxSite.alphaCarbonId}–${rxSite.leavingSymbol} 呈反式共平面同步断裂`, tone: 'info' },
      ],
      caption: `强碱孤对电子进攻你所选底物的 β-H，同时 Cβ–H 电子对折向 Cα–Cβ 形成双键并推动 ${rxSite.leavingSymbol}⁻ 离去。`,
    };

    const steps: MechVisualStep[] = [step1];
    if (productGraph && productGraph.atoms.length > 0) {
      const projP = projectGraphToStage(
        productGraph,
        { minX: 90, maxX: 390, minY: 46, maxY: 195 },
        new Set(),
        new Map(),
        'p_'
      );
      const lgAtom: VisualAtom = {
        id: 'p_lg',
        x: 448,
        y: 120,
        label: rxSite.leavingSymbol,
        charge: '−',
        lonePairs: [{ angleDeg: -90 }, { angleDeg: 180 }],
        accent: 'leaving',
      };
      steps.push({
        stepNumber: 2,
        title: `步骤 2：生成消除烯烃产物 + ${rxSite.leavingSymbol}⁻`,
        stageKind: 'product',
        plusSigns: [[414, 120]],
        atoms: [...projP.atoms, lgAtom],
        bonds: projP.bonds,
        arrows: [],
        callouts: [
          { x: 260, y: 222, text: '消除反应完全，生成烯烃产物并释放离去基阴离子', tone: 'stereo' },
        ],
        caption: `三对电子协同重排得到对应的烯烃主产物（Zaitsev / Hofmann 选择性取决于碱位阻）。`,
      });
    }

    return {
      id: 'dynamic_current_substrate',
      titleZh: `✨ 当前底物实时机理：${reactantTitle} E2 消除`,
      titleEn: `Dynamic E2 Mechanism (${reactantTitle})`,
      domain: 'organic',
      equationSummary: `${reactantTitle} + Base ⟶ [反式共平面过渡态]‡ ⟶ 烯烃 + ${rxSite.leavingSymbol}⁻`,
      electronKindLabel: '2e 动态贴合底物 · 三箭协同消除',
      sourceRef: 'Carbene 动态机理引擎（实时底物投影）',
      keywords: ['动态', 'e2', '消除'],
      steps,
    };
  }

  // 2. SN2 背面进攻（卤代烃 + 亲核试剂）
  if (rxSite && /naoh|koh|ho-|cn|nacn|kcn|meo|eto|nh3|n3|sn2|水|碘|溴|替代|取代/i.test(rLower)) {
    const nuc = inferNucleophileLabel(reagentsText);
    const accent = new Map<number, VisualAtom['accent']>([
      [rxSite.alphaCarbonId, 'carbene'],
      [rxSite.leavingAtomId, 'leaving'],
    ]);
    const proj1 = projectGraphToStage(
      reactantGraph,
      { minX: 165, maxX: 465, minY: 48, maxY: 196 },
      new Set([rxSite.alphaCarbonId, rxSite.leavingAtomId]),
      accent,
      'sn_'
    );
    const aPos = proj1.atomPos.get(rxSite.alphaCarbonId)!;
    const xPos = proj1.atomPos.get(rxSite.leavingAtomId)!;
    const dx = aPos.x - xPos.x;
    const dy = aPos.y - xPos.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;
    const nucX = Math.max(48, Math.min(472, Math.round(aPos.x + ux * 92)));
    const nucY = Math.max(44, Math.min(198, Math.round(aPos.y + uy * 92)));
    const attackAngle = Math.round((Math.atan2(aPos.y - nucY, aPos.x - nucX) * 180) / Math.PI);

    const nucAtom: VisualAtom = {
      id: 'sn_nuc',
      x: nucX,
      y: nucY,
      label: nuc.label,
      charge: nuc.charge,
      lonePairs: [{ angleDeg: attackAngle }],
      accent: 'nucleophile',
    };

    const step1: MechVisualStep = {
      stepNumber: 1,
      title: `步骤 1：${nuc.name} 从「${reactantTitle}」的 C–${rxSite.leavingSymbol} σ* 背面 180° 进攻`,
      stageKind: 'reactants',
      atoms: [...proj1.atoms, nucAtom],
      bonds: proj1.bonds,
      arrows: [
        {
          kind: '2e',
          from: { lonePair: 'sn_nuc', index: 0 },
          to: { atom: aPos.id },
          bend: -26,
          label: '2e 背面进攻 α-C',
        },
        {
          kind: '2e',
          from: { bond: [aPos.id, xPos.id] },
          to: { atom: xPos.id },
          bend: -24,
          label: `离去基 ${rxSite.leavingSymbol}⁻`,
        },
      ],
      callouts: [
        { x: 260, y: 222, text: `实时底物投影：进攻方向与 C${rxSite.alphaCarbonId}–${rxSite.leavingSymbol} 夹角呈 180°`, tone: 'stereo' },
      ],
      caption: `${nuc.label} 孤对电子沿着 C–${rxSite.leavingSymbol} 键背面的 σ* 反键轨道进攻你绘制的 α-碳，同时推动 ${rxSite.leavingSymbol} 带着成键电子离去。`,
    };

    const stepTs: MechVisualStep = {
      stepNumber: 2,
      title: '步骤 2：五配位三角双锥协同过渡态 [⋯]‡',
      stageKind: 'transition_state',
      bracketBox: { x: 112, y: 36, w: 296, h: 164, isTs: true, topRight: '‡' },
      atoms: [
        { id: 'ts_nuc', x: 158, y: 118, label: nuc.label, charge: 'δ−', accent: 'nucleophile' },
        { id: 'ts_c', x: 260, y: 118, label: 'C', accent: 'carbene' },
        { id: 'ts_x', x: 362, y: 118, label: rxSite.leavingSymbol, charge: 'δ−', accent: 'leaving' },
        { id: 'ts_r', x: 260, y: 58, label: 'R', accent: undefined },
        { id: 'ts_h1', x: 226, y: 168, label: 'H' },
        { id: 'ts_h2', x: 294, y: 168, label: 'H' },
      ],
      bonds: [
        { from: 'ts_nuc', to: 'ts_c', style: 'partial' },
        { from: 'ts_c', to: 'ts_x', style: 'partial' },
        { from: 'ts_c', to: 'ts_r', style: 'single' },
        { from: 'ts_c', to: 'ts_h1', style: 'wedge' },
        { from: 'ts_c', to: 'ts_h2', style: 'dash' },
      ],
      arrows: [],
      callouts: [
        { x: 260, y: 222, text: 'α-碳经 sp² 平面五配位伞面翻转，成键与断键同时完成', tone: 'stereo' },
      ],
      caption: '随着新键形成与旧键拉长，其余三个基团瞬间平展到同一赤道面并向右侧翻转。',
    };

    const steps: MechVisualStep[] = [step1, stepTs];
    if (productGraph && productGraph.atoms.length > 0) {
      const projP = projectGraphToStage(
        productGraph,
        { minX: 90, maxX: 380, minY: 48, maxY: 196 },
        new Set(),
        new Map(),
        'snp_'
      );
      steps.push({
        stepNumber: 3,
        title: `步骤 3：构型翻转产物 + ${rxSite.leavingSymbol}⁻`,
        stageKind: 'product',
        plusSigns: [[412, 120]],
        atoms: [
          ...projP.atoms,
          { id: 'snp_x', x: 452, y: 120, label: rxSite.leavingSymbol, charge: '−', accent: 'leaving' },
        ],
        bonds: projP.bonds,
        arrows: [],
        callouts: [
          { x: 260, y: 222, text: '瓦尔登翻转完成（100% 构型翻转）', tone: 'stereo' },
        ],
        caption: '取代反应一步完成，手性碳发生 100% 瓦尔登构型翻转。',
      });
    }

    return {
      id: 'dynamic_current_substrate',
      titleZh: `✨ 当前底物实时机理：${reactantTitle} Sₙ2 取代`,
      titleEn: `Dynamic SN2 Mechanism (${reactantTitle})`,
      domain: 'organic',
      equationSummary: `${reactantTitle} + ${nuc.label} ⟶ [五配位过渡态]‡ ⟶ 翻转产物 + ${rxSite.leavingSymbol}⁻`,
      electronKindLabel: '2e 动态贴合底物 · 180° 背面进攻',
      sourceRef: 'Carbene 动态机理引擎（实时底物投影）',
      keywords: ['动态', 'sn2', '取代'],
      steps,
    };
  }

  // 3. 烯烃环氧化 / 亲电加成（C=C + mCPBA / Br₂ / HBr）
  const alkSite = findAlkeneSite(reactantGraph);
  if (alkSite && /mcpba|peracid|过氧|环氧|br2|cl2|hbr|hcl|烯/i.test(rLower)) {
    const isEpox = /mcpba|peracid|过氧|环氧/i.test(rLower);
    const accent = new Map<number, VisualAtom['accent']>([
      [alkSite.c1Id, 'carbene'],
      [alkSite.c2Id, 'carbene'],
    ]);
    const proj = projectGraphToStage(
      reactantGraph,
      { minX: 70, maxX: 350, minY: 64, maxY: 200 },
      new Set([alkSite.c1Id, alkSite.c2Id]),
      accent,
      'alk_'
    );
    const c1 = proj.atomPos.get(alkSite.c1Id)!;
    const c2 = proj.atomPos.get(alkSite.c2Id)!;
    const eX = Math.min(450, Math.round((c1.x + c2.x) / 2 + 125));
    const eY = 92;

    const electrophileAtoms: VisualAtom[] = isEpox
      ? [
          { id: 'e_o1', x: eX - 24, y: eY, label: 'O', lonePairs: [{ angleDeg: -140 }], accent: 'nucleophile' },
          { id: 'e_o2', x: eX + 28, y: eY, label: 'O', accent: 'leaving' },
          { id: 'e_r', x: eX + 76, y: eY + 26, label: 'ArCO' },
        ]
      : [
          { id: 'e_o1', x: eX - 20, y: eY, label: /br/i.test(rLower) ? 'Br' : 'Cl', lonePairs: [{ angleDeg: 180 }], accent: 'nucleophile' },
          { id: 'e_o2', x: eX + 36, y: eY, label: /br/i.test(rLower) ? 'Br' : 'Cl', accent: 'leaving' },
        ];

    const step1: MechVisualStep = {
      stepNumber: 1,
      title: `步骤 1：「${reactantTitle}」的 C=C π 键进攻亲电试剂`,
      stageKind: 'reactants',
      atoms: [...proj.atoms, ...electrophileAtoms],
      bonds: [
        ...proj.bonds,
        { from: 'e_o1', to: 'e_o2', style: 'single' },
        ...(isEpox ? [{ from: 'e_o2', to: 'e_r', style: 'single' as const }] : []),
      ],
      arrows: [
        {
          kind: '2e',
          from: { bond: [c1.id, c2.id] },
          to: { atom: 'e_o1' },
          bend: -34,
          label: 'π HOMO 进攻',
        },
        {
          kind: '2e',
          from: { lonePair: 'e_o1', index: 0 },
          to: { atom: c1.id },
          bend: 26,
          label: isEpox ? '协同反配形成三元环' : '成环溴鎓离子',
        },
        {
          kind: '2e',
          from: { bond: ['e_o1', 'e_o2'] },
          to: { atom: 'e_o2' },
          bend: -22,
          label: isEpox ? '弱 O–O 键断裂' : 'X⁻ 离去',
        },
      ],
      callouts: [
        {
          x: 260,
          y: 222,
          text: isEpox ? 'Prilezhaev 蝴蝶式协同氧转移，顺/反构型 100% 保持' : '生成环状三元鎓离子中间体',
          tone: 'stereo',
        },
      ],
      caption: `你绘制的 C=C 双键作为亲核电子源进攻${isEpox ? '过氧酸末端亲电氧' : '卤素亲电端'}，同时孤对反馈完成三元环闭环。`,
    };

    const steps: MechVisualStep[] = [step1];
    if (productGraph && productGraph.atoms.length > 0) {
      const projP = projectGraphToStage(productGraph, { minX: 110, maxX: 410, minY: 46, maxY: 196 }, new Set(), new Map(), 'alkp_');
      steps.push({
        stepNumber: 2,
        title: `步骤 2：生成目标环氧化 / 加成产物`,
        stageKind: 'product',
        atoms: projP.atoms,
        bonds: projP.bonds,
        arrows: [],
        callouts: [{ x: 260, y: 222, text: 'C=C 转化为饱和三元环氧或邻二卤代结构', tone: 'stereo' }],
        caption: '加成成环完成。',
      });
    }

    return {
      id: 'dynamic_current_substrate',
      titleZh: `✨ 当前底物实时机理：${reactantTitle} 烯烃反应`,
      titleEn: `Dynamic Alkene Mechanism (${reactantTitle})`,
      domain: 'organic',
      equationSummary: `${reactantTitle} + 亲电试剂 ⟶ ${isEpox ? '环氧化物' : '加成产物'}`,
      electronKindLabel: '2e 动态贴合底物 · 烯烃 π 键反应',
      sourceRef: 'Carbene 动态机理引擎（实时底物投影）',
      keywords: ['动态', '烯烃', '环氧化', '加成'],
      steps,
    };
  }

  // 4. 羰基亲核加成 / 还原（C=O + NaBH4 / LiAlH4 / RMgBr / HO-）
  const coSite = findCarbonylSite(reactantGraph);
  if (coSite && /nabh4|lialh4|lah|rmgbr|mgbr|ho-|oh|cn|grignard|还原|格氏|羰基/i.test(rLower)) {
    const nuc = /nabh4|lialh4|lah|还原/i.test(rLower)
      ? { label: 'H', charge: '−', name: '氢负离子 H⁻ (来自 BH₄⁻/AlH₄⁻)' }
      : /mgbr/i.test(rLower)
        ? { label: 'R', charge: 'δ−', name: '格氏试剂亲核碳负离子' }
        : inferNucleophileLabel(reagentsText);

    const accent = new Map<number, VisualAtom['accent']>([
      [coSite.carbonId, 'carbene'],
      [coSite.oxygenId, 'leaving'],
    ]);
    const proj = projectGraphToStage(
      reactantGraph,
      { minX: 145, maxX: 455, minY: 48, maxY: 196 },
      new Set([coSite.carbonId, coSite.oxygenId]),
      accent,
      'co_'
    );
    const cPos = proj.atomPos.get(coSite.carbonId)!;
    const oPos = proj.atomPos.get(coSite.oxygenId)!;
    const nucX = Math.max(46, Math.round(cPos.x - 102));
    const nucY = Math.min(198, Math.round(cPos.y + 58));

    const step1: MechVisualStep = {
      stepNumber: 1,
      title: `步骤 1：${nuc.name} Bürgi–Dunitz (~107°) 进攻「${reactantTitle}」羰基碳`,
      stageKind: 'reactants',
      atoms: [
        ...proj.atoms,
        {
          id: 'co_nuc',
          x: nucX,
          y: nucY,
          label: nuc.label,
          charge: nuc.charge,
          lonePairs: [{ angleDeg: -28 }],
          accent: 'nucleophile',
        },
      ],
      bonds: proj.bonds,
      arrows: [
        {
          kind: '2e',
          from: { lonePair: 'co_nuc', index: 0 },
          to: { atom: cPos.id },
          bend: 26,
          label: '2e 进攻 C=O π*',
        },
        {
          kind: '2e',
          from: { bond: [cPos.id, oPos.id] },
          to: { atom: oPos.id },
          bend: -24,
          label: 'π 电子归 O⁻',
        },
      ],
      callouts: [
        { x: 260, y: 222, text: '平面 sp² 羰基碳转为四面体 sp³ 烷氧负离子中间体', tone: 'info' },
      ],
      caption: `${nuc.label} 沿 Bürgi–Dunitz 约 107° 角进攻你所选分子的缺电子羰基碳，同时 C=O π 键一对电子完全退向氧原子。`,
    };

    const steps: MechVisualStep[] = [step1];
    if (productGraph && productGraph.atoms.length > 0) {
      const projP = projectGraphToStage(productGraph, { minX: 110, maxX: 410, minY: 48, maxY: 196 }, new Set(), new Map(), 'cop_');
      steps.push({
        stepNumber: 2,
        title: '步骤 2：质子化淬灭生成醇产物',
        stageKind: 'product',
        atoms: projP.atoms,
        bonds: projP.bonds,
        arrows: [],
        callouts: [{ x: 260, y: 222, text: 'C=O 还原/加成完成，得到四面体醇产物', tone: 'stereo' }],
        caption: '烷氧负离子质子化后得到稳定醇产物。',
      });
    }

    return {
      id: 'dynamic_current_substrate',
      titleZh: `✨ 当前底物实时机理：${reactantTitle} 羰基亲核加成`,
      titleEn: `Dynamic Carbonyl Addition (${reactantTitle})`,
      domain: 'organic',
      equationSummary: `${reactantTitle} + ${nuc.label} ⟶ [四面体烷氧负离子] ⟶ 醇产物`,
      electronKindLabel: '2e 动态贴合底物 · 107° 羰基进攻',
      sourceRef: 'Carbene 动态机理引擎（实时底物投影）',
      keywords: ['动态', '羰基', '还原', '加成'],
      steps,
    };
  }

  return null;
}
