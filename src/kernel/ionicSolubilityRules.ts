import rawInsolubleIonPairs from '../data/ionic_solubility_rules.json';

/**
 * 常见水相难溶盐沉淀规则（通用阳离子 × 阴离子 Ksp 表）
 * 供 Layer-0 反应漏斗（propertyReactivityEngine）与产物图重写器（productGraphRewriter）共用，
 * 避免多离子盐复分解时只识别单一沉淀而把其他难溶物错当成“可溶盐副产物”。
 */
export const INSOLUBLE_ION_PAIRS: Record<string, Record<string, string>> =
  rawInsolubleIonPairs as Record<string, Record<string, string>>;
