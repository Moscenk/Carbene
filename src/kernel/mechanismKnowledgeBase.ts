import rawMechanismKnowledgeBase from '../data/mechanisms_kb.json';

/**
 * 化学界经典已知机理知识库（本科有机/无机/物化核心体系，纯离线）
 * 供「反应沙盒」与「机理自动引用引擎」在完成热动力学/前线轨道推演后自动匹配并给出教科书级机理解释。
 */

export interface EnergyStationaryPoint {
  xi: number; // 反应坐标 0.0 -> 1.0
  energyKj: number; // 相对自由能 ΔG (kJ/mol)
  label: string;
  kind: 'reactant' | 'ts' | 'intermediate' | 'product';
}

export interface KnownMechanismEntry {
  id: string;
  nameZh: string;
  nameEn: string;
  category: '取代' | '消除' | '周环' | '加成' | '酰基取代' | '芳环取代' | '酸碱' | '自由基';
  citation: string;
  rateLaw: string;
  stereochemistry: string;
  fmoExplanation: string;
  conditionSummary: string;
  stepsSummary: string[];
  typicalDeltaHKj: number; // 典型活化焓 ΔH‡ (kJ/mol)
  typicalDeltaSJ: number; // 典型活化熵 ΔS‡ (J/(mol·K))
  typicalDeltaGRxnKj: number; // 典型反应自由能 ΔG_rxn (kJ/mol)
  energyProfile: EnergyStationaryPoint[];
}

export const MECHANISM_KNOWLEDGE_BASE: Record<string, KnownMechanismEntry> =
  rawMechanismKnowledgeBase as unknown as Record<string, KnownMechanismEntry>;
