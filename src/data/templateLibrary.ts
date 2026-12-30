/**
 * 常用化学结构模板库（48 个标准有机/杂环/保护基/桥环/配体/生物小分子模板）
 * 参考 ChemDraw / Ketcher / RDKit 模板分类，直接对接 OpenChemLib 规范 2D 排布插入画布或编辑器。
 */

export type TemplateCategory =
  | '芳环与杂环'
  | '环系与桥环'
  | '保护基与官能团'
  | '配体与催化剂'
  | '糖类与生物单元'
  | '药物与天然骨架';

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  '芳环与杂环',
  '环系与桥环',
  '保护基与官能团',
  '配体与催化剂',
  '糖类与生物单元',
  '药物与天然骨架',
];

export interface StructureTemplate {
  id: string;
  nameZh: string;
  nameEn: string;
  category: TemplateCategory;
  smiles: string;
  formulaHint: string;
}

export const STRUCTURE_TEMPLATES: StructureTemplate[] = [
  // 芳环与杂环
  { id: 'benzene', nameZh: '苯', nameEn: 'Benzene', category: '芳环与杂环', smiles: 'c1ccccc1', formulaHint: 'C₆H₆' },
  { id: 'naphthalene', nameZh: '萘', nameEn: 'Naphthalene', category: '芳环与杂环', smiles: 'c1ccc2ccccc2c1', formulaHint: 'C₁₀H₈' },
  { id: 'anthracene', nameZh: '蒽', nameEn: 'Anthracene', category: '芳环与杂环', smiles: 'c1ccc2cc3ccccc3cc2c1', formulaHint: 'C₁₄H₁₀' },
  { id: 'phenanthrene', nameZh: '菲', nameEn: 'Phenanthrene', category: '芳环与杂环', smiles: 'c1ccc2c(c1)ccc3ccccc32', formulaHint: 'C₁₄H₁₀' },
  { id: 'pyridine', nameZh: '吡啶', nameEn: 'Pyridine', category: '芳环与杂环', smiles: 'c1ccncc1', formulaHint: 'C₅H₅N' },
  { id: 'pyrimidine', nameZh: '嘧啶', nameEn: 'Pyrimidine', category: '芳环与杂环', smiles: 'c1cncnc1', formulaHint: 'C₄H₄N₂' },
  { id: 'pyrazine', nameZh: '吡嗪', nameEn: 'Pyrazine', category: '芳环与杂环', smiles: 'c1cnccn1', formulaHint: 'C₄H₄N₂' },
  { id: 'pyrrole', nameZh: '吡咯', nameEn: 'Pyrrole', category: '芳环与杂环', smiles: 'c1cc[nH]c1', formulaHint: 'C₄H₅N' },
  { id: 'furan', nameZh: '呋喃', nameEn: 'Furan', category: '芳环与杂环', smiles: 'c1ccoc1', formulaHint: 'C₄H₄O' },
  { id: 'thiophene', nameZh: '噻吩', nameEn: 'Thiophene', category: '芳环与杂环', smiles: 'c1ccsc1', formulaHint: 'C₄H₄S' },
  { id: 'imidazole', nameZh: '咪唑', nameEn: 'Imidazole', category: '芳环与杂环', smiles: 'c1c[nH]cn1', formulaHint: 'C₃H₄N₂' },
  { id: 'oxazole', nameZh: '恶唑', nameEn: 'Oxazole', category: '芳环与杂环', smiles: 'c1cocn1', formulaHint: 'C₃H₃NO' },
  { id: 'thiazole', nameZh: '噻唑', nameEn: 'Thiazole', category: '芳环与杂环', smiles: 'c1cscn1', formulaHint: 'C₃H₃NS' },
  { id: 'indole', nameZh: '吲哚', nameEn: 'Indole', category: '芳环与杂环', smiles: 'c1ccc2[nH]ccc2c1', formulaHint: 'C₈H₇N' },
  { id: 'quinoline', nameZh: '喹啉', nameEn: 'Quinoline', category: '芳环与杂环', smiles: 'c1ccc2ncccc2c1', formulaHint: 'C₉H₇N' },
  { id: 'purine', nameZh: '嘌呤', nameEn: 'Purine', category: '芳环与杂环', smiles: 'c1ncc2[nH]cnc2n1', formulaHint: 'C₅H₄N₄' },
  { id: 'benzimidazole', nameZh: '苯并咪唑', nameEn: 'Benzimidazole', category: '芳环与杂环', smiles: 'c1ccc2[nH]cnc2c1', formulaHint: 'C₇H₆N₂' },

  // 环系与桥环
  { id: 'cyclopropane', nameZh: '环丙烷', nameEn: 'Cyclopropane', category: '环系与桥环', smiles: 'C1CC1', formulaHint: 'C₃H₆' },
  { id: 'cyclobutane', nameZh: '环丁烷', nameEn: 'Cyclobutane', category: '环系与桥环', smiles: 'C1CCC1', formulaHint: 'C₄H₈' },
  { id: 'cyclopentane', nameZh: '环戊烷', nameEn: 'Cyclopentane', category: '环系与桥环', smiles: 'C1CCCC1', formulaHint: 'C₅H₁₀' },
  { id: 'cyclohexane', nameZh: '环己烷', nameEn: 'Cyclohexane', category: '环系与桥环', smiles: 'C1CCCCC1', formulaHint: 'C₆H₁₂' },
  { id: 'cycloheptane', nameZh: '环庚烷', nameEn: 'Cycloheptane', category: '环系与桥环', smiles: 'C1CCCCCC1', formulaHint: 'C₇H₁₄' },
  { id: 'piperidine', nameZh: '哌啶', nameEn: 'Piperidine', category: '环系与桥环', smiles: 'C1CCNCC1', formulaHint: 'C₅H₁₁N' },
  { id: 'morpholine', nameZh: '吗啉', nameEn: 'Morpholine', category: '环系与桥环', smiles: 'C1COCCN1', formulaHint: 'C₄H₉NO' },
  { id: 'decalin', nameZh: '十氢萘', nameEn: 'Decalin', category: '环系与桥环', smiles: 'C1CCC2CCCCC2C1', formulaHint: 'C₁₀H₁₈' },
  { id: 'norbornane', nameZh: '降冰片烷', nameEn: 'Norbornane', category: '环系与桥环', smiles: 'C1CC2CCC1C2', formulaHint: 'C₇H₁₂' },
  { id: 'adamantane', nameZh: '金刚烷', nameEn: 'Adamantane', category: '环系与桥环', smiles: 'C1C2CC3CC1CC(C2)C3', formulaHint: 'C₁₀H₁₆' },
  { id: 'steroid', nameZh: '甾体四环母核', nameEn: 'Gonane (Steroid Core)', category: '环系与桥环', smiles: 'C1CCC2C(C1)CCC3C2CCC4CCCC34', formulaHint: 'C₁₇H₂₈' },

  // 保护基与官能团
  { id: 'boc-nh', nameZh: 'Boc 保护胺 (Boc-NHMe)', nameEn: 'Boc-Protected Amine', category: '保护基与官能团', smiles: 'CC(C)(C)OC(=O)NC', formulaHint: 'Boc–NHMe' },
  { id: 'cbz-nh', nameZh: 'Cbz 保护胺 (Cbz-NHMe)', nameEn: 'Cbz-Protected Amine', category: '保护基与官能团', smiles: 'CNC(=O)OCc1ccccc1', formulaHint: 'Cbz–NHMe' },
  { id: 'fmoc-oh', nameZh: 'Fmoc 保护基模型', nameEn: 'Fmoc-Cl', category: '保护基与官能团', smiles: 'O=C(Cl)OCC1c2ccccc2c3ccccc13', formulaHint: 'Fmoc–Cl' },
  { id: 'tosyl', nameZh: '对甲苯磺酰氯 (TsCl)', nameEn: 'Tosyl Chloride', category: '保护基与官能团', smiles: 'Cc1ccc(S(=O)(=O)Cl)cc1', formulaHint: 'TsCl' },
  { id: 'triflate', nameZh: '三氟甲磺酸酐 (Tf₂O)', nameEn: 'Triflic Anhydride', category: '保护基与官能团', smiles: 'FC(F)(F)S(=O)(=O)OS(=O)(=O)C(F)(F)F', formulaHint: 'Tf₂O' },
  { id: 'tbdms', nameZh: 'TBDMS-Cl (TBSCl)', nameEn: 'tert-Butyldimethylsilyl Chloride', category: '保护基与官能团', smiles: 'CC(C)(C)[Si](C)(C)Cl', formulaHint: 'TBSCl' },
  { id: 'dmf', nameZh: 'N,N-二甲基甲酰胺 (DMF)', nameEn: 'DMF', category: '保护基与官能团', smiles: 'CN(C)C=O', formulaHint: 'C₃H₇NO' },
  { id: 'maleic-anh', nameZh: '马来酸酐 (亲二烯体)', nameEn: 'Maleic Anhydride', category: '保护基与官能团', smiles: 'O=C1OC(=O)C=C1', formulaHint: 'C₄H₂O₃' },
  { id: 'benzylic-amide', nameZh: 'N-甲基乙酰胺 (酰胺链)', nameEn: 'N-Methylacetamide', category: '保护基与官能团', smiles: 'CNC(=O)C', formulaHint: 'C₃H₇NO' },

  // 配体与催化剂
  { id: 'pph3', nameZh: '三苯基膦 (PPh₃)', nameEn: 'Triphenylphosphine', category: '配体与催化剂', smiles: 'c1ccc(P(c2ccccc2)c3ccccc3)cc1', formulaHint: 'C₁₈H₁₅P' },
  { id: 'bpy', nameZh: '2,2\'-联吡啶 (bpy)', nameEn: '2,2-Bipyridine', category: '配体与催化剂', smiles: 'c1ccc(-c2ccccn2)nc1', formulaHint: 'C₁₀H₈N₂' },
  { id: 'phen', nameZh: '1,10-菲咯啉 (phen)', nameEn: '1,10-Phenanthroline', category: '配体与催化剂', smiles: 'c1cnc2c(c1)ccc3cccnc32', formulaHint: 'C₁₂H₈N₂' },
  { id: 'binap-core', nameZh: '1,1\'-联萘酚 (BINOL 轴手性)', nameEn: 'BINOL', category: '配体与催化剂', smiles: 'Oc1ccc2ccccc2c1-c3c(O)ccc4ccccc34', formulaHint: 'C₂₀H₁₄O₂' },
  { id: 'edta', nameZh: 'EDTA 螯合配体', nameEn: 'EDTA', category: '配体与催化剂', smiles: 'OC(=O)CN(CC(=O)O)CCN(CC(=O)O)CC(=O)O', formulaHint: 'C₁₀H₁₆N₂O₈' },

  // 药物与天然骨架
  { id: 'aspirin', nameZh: '阿司匹林', nameEn: 'Aspirin', category: '药物与天然骨架', smiles: 'CC(=O)Oc1ccccc1C(=O)O', formulaHint: 'C₉H₈O₄' },
  { id: 'ibuprofen', nameZh: '(S)-布洛芬', nameEn: '(S)-Ibuprofen', category: '药物与天然骨架', smiles: 'CC(C)Cc1ccc([C@@H](C)C(=O)O)cc1', formulaHint: 'C₁₃H₁₈O₂' },
  { id: 'caffeine', nameZh: '咖啡因', nameEn: 'Caffeine', category: '药物与天然骨架', smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C', formulaHint: 'C₈H₁₀N₄O₂' },
  { id: 'paracetamol', nameZh: '对乙酰氨基酚', nameEn: 'Paracetamol', category: '药物与天然骨架', smiles: 'CC(=O)Nc1ccc(O)cc1', formulaHint: 'C₈H₉NO₂' },
  { id: 'penicillin-g', nameZh: '青霉素 G', nameEn: 'Penicillin G', category: '药物与天然骨架', smiles: 'CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O', formulaHint: 'C₁₆H₁₈N₂O₄S' },
  { id: 'cholesterol', nameZh: '胆固醇', nameEn: 'Cholesterol', category: '药物与天然骨架', smiles: 'CC(C)CCC[C@@H](C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C', formulaHint: 'C₂₇H₄₆O' },
];

let extendedTemplates: StructureTemplate[] = [];
let extendedTplLoaded = false;
let extendedTplPromise: Promise<number> | null = null;
const tplListeners = new Set<() => void>();

function notifyTplListeners(): void {
  for (const fn of tplListeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

export function subscribeTemplatesLoaded(fn: () => void): () => void {
  tplListeners.add(fn);
  return () => { tplListeners.delete(fn); };
}

export function registerTemplatePack(entries: StructureTemplate[]): number {
  const map = new Map<string, StructureTemplate>();
  for (const t of extendedTemplates) map.set(t.id, t);
  let added = 0;
  for (const item of entries) {
    if (!item || typeof item.id !== 'string' || typeof item.smiles !== 'string') continue;
    if (!map.has(item.id)) added++;
    map.set(item.id, item);
  }
  extendedTemplates = Array.from(map.values());
  extendedTplLoaded = true;
  if (added > 0) notifyTplListeners();
  return added;
}

/** 按需加载内置扩展模板 public/data/kb/templates_extended.json + 桌面端 data/kb/templates*.json */
export async function ensureExtendedTemplatesLoaded(): Promise<number> {
  if (extendedTplLoaded && extendedTemplates.length > 0) return extendedTemplates.length;
  if (extendedTplPromise) return extendedTplPromise;

  extendedTplPromise = (async () => {
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('./data/kb/templates_extended.json');
        if (res.ok) {
          const pack = (await res.json()) as { entries?: StructureTemplate[] } | StructureTemplate[];
          const list = Array.isArray(pack) ? pack : (pack.entries ?? []);
          registerTemplatePack(list);
        }
      } catch {
        // 离线或 Node 环境忽略
      }
    }

    try {
      const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        const files = await invoke<Array<{ fileName: string; content: string }>>('list_data_subdir_json', {
          subdir: 'kb',
        });
        for (const f of files) {
          if (!/^template/i.test(f.fileName)) continue;
          try {
            const parsed = JSON.parse(f.content) as { entries?: StructureTemplate[] } | StructureTemplate[];
            const list = Array.isArray(parsed) ? parsed : (parsed.entries ?? []);
            registerTemplatePack(list);
          } catch {
            // skip invalid json
          }
        }
      }
    } catch {
      // ignore non-tauri
    }

    extendedTplLoaded = true;
    notifyTplListeners();
    return extendedTemplates.length;
  })();

  try {
    return await extendedTplPromise;
  } finally {
    extendedTplPromise = null;
  }
}

export function getAllStructureTemplates(): StructureTemplate[] {
  const map = new Map<string, StructureTemplate>();
  for (const t of STRUCTURE_TEMPLATES) map.set(t.id, t);
  for (const t of extendedTemplates) {
    if (!map.has(t.id)) map.set(t.id, t);
  }
  return Array.from(map.values());
}
