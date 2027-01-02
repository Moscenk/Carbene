import type { CanvasNode } from '../kernel/types';
import { buildNuclideCanvasNode } from '../kernel/nuclearChemEngine';
import type { SandboxReactionConditions } from '../kernel/universalReactionSandbox';

/**
 * 为电化学（通电）与光化学（光照）反应自动生成对应的粒子催化剂卡片：
 * - 电化学反应：电子卡片（e⁻）
 * - 光化学反应：光子卡片（γ）
 * 均标记为 `ephemeral_catalyst`，由画布渲染为专属紫色边框与紫色催化连线，且支持「清除标记」恢复为独立粒子卡。
 */
export function buildEnergyCatalystNodes(
  cond: Pick<SandboxReactionConditions, 'voltageV' | 'lightMode' | 'wavelengthNm'>,
  metaText: string,
  existingNodes: readonly (CanvasNode | undefined)[],
  stamp: number
): CanvasNode[] {
  const isElectro =
    (typeof cond.voltageV === 'number' && Math.abs(cond.voltageV) >= 1e-3) ||
    /通电|电解|电化学|阳极|阴极|electro/i.test(metaText);
  const isPhoto =
    (cond.lightMode && cond.lightMode !== 'dark' && cond.lightMode !== 'ir') ||
    (typeof cond.wavelengthNm === 'number' && cond.wavelengthNm > 0) ||
    /h[νv]|光照|光催化|紫外|\buv[abc]?\b/i.test(metaText);
  const hasSym = (sym: string) =>
    existingNodes.some((n) => n?.graph.atoms.some((a) => a.atomic_num === 0 && a.r_group_label === sym));
  const out: CanvasNode[] = [];
  if (isElectro && !hasSym('e⁻')) {
    const eNode = buildNuclideCanvasNode(-1, 0, 0, 0, `cat-e-${stamp}`, 'electron');
    eNode.node_role = 'ephemeral_catalyst';
    if (typeof cond.voltageV === 'number' && Math.abs(cond.voltageV) >= 1e-3) {
      eNode.notes = `外加电压 ${cond.voltageV > 0 ? '+' : ''}${cond.voltageV} V · 电化学电子转移`;
    }
    out.push(eNode);
  }
  if (isPhoto && !hasSym('γ')) {
    const pNode = buildNuclideCanvasNode(0, 0, 0, 0, `cat-photon-${stamp}`, 'photon');
    pNode.node_role = 'ephemeral_catalyst';
    if (typeof cond.wavelengthNm === 'number' && cond.wavelengthNm > 0) {
      pNode.notes = `光化学激发 ${cond.wavelengthNm} nm (${(1239.84 / cond.wavelengthNm).toFixed(2)} eV)`;
    }
    out.push(pNode);
  }
  return out;
}
