import { findSuperatomSpec } from '../editor2d/superatoms';
import { analyzeGraphLocal, computeSummary } from '../kernel/localKernel';
import type { AtomNode, BondEdge, BondStereo, CanvasDocument, CanvasNode, ChemGraph } from '../kernel/types';

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * 将 Carbene 画布文档无损导出为工业标准 ChemDraw XML (.cdxml) 格式，
 * 兼容 ChemDraw Desktop、KingDraw、EPAM Ketcher、MarvinSketch。
 */
export function exportCanvasToCdxml(doc: CanvasDocument): string {
  let nextId = 10;
  const allocId = () => nextId++;

  const fragmentLines: string[] = [];
  const nodeIdToFragId = new Map<string, number>();

  for (const node of doc.nodes) {
    const fragId = allocId();
    nodeIdToFragId.set(node.id, fragId);

    // 将画布卡片坐标与内部 2D 原子坐标合并为 ChemDraw 点坐标 (pt，约 0.52x 缩放)
    const scale = 0.52;
    const baseX = Math.round((node.x + 40) * 0.65);
    const baseY = Math.round((node.y + 40) * 0.65);
    const atomIdMap = new Map<number, number>();
    const atomXml: string[] = [];
    const bondXml: string[] = [];

    for (const a of node.graph.atoms) {
      const cdId = allocId();
      atomIdMap.set(a.id, cdId);
      const px = (baseX + a.pos_2d[0] * scale).toFixed(2);
      const py = (baseY + a.pos_2d[1] * scale).toFixed(2);
      const attrs: string[] = [`id="${cdId}"`, `p="${px} ${py}"`];
      if (a.atomic_num !== 6) attrs.push(`Element="${a.atomic_num}"`);
      if (a.formal_charge !== 0) attrs.push(`Charge="${a.formal_charge}"`);
      if (a.radical_electrons > 0) {
        attrs.push(`Radical="${a.radical_electrons >= 2 ? 'Triplet' : 'Doublet'}"`);
      }
      if (a.implicit_h >= 0) attrs.push(`NumHydrogens="${a.implicit_h}"`);
      if (a.atom_map_num) attrs.push(`AtomMap="${a.atom_map_num}"`);
      if (a.r_group_label) {
        attrs.push(`NodeType="GenericNickname"`);
      }
      if (a.superatom_label) {
        attrs.push(`NodeType="Nickname"`);
      }
      if (a.enhanced_stereo) {
        attrs.push(`EnhancedStereoType="${a.enhanced_stereo.kind}"`);
        attrs.push(`EnhancedStereoGroupNum="${a.enhanced_stereo.group_id}"`);
      }

      const customLabel = a.r_group_label || a.superatom_label;
      if (customLabel) {
        const tId = allocId();
        atomXml.push(
          `      <n ${attrs.join(' ')}><t id="${tId}" p="${px} ${py}"><s font="3" size="10">${escapeXml(customLabel)}</s></t></n>`
        );
      } else {
        atomXml.push(`      <n ${attrs.join(' ')}/>`);
      }
    }

    const emittedDativePairs = new Set<string>();
    for (const b of node.graph.bonds) {
      const bId = allocId();
      const fromCd = atomIdMap.get(b.from);
      const toCd = atomIdMap.get(b.to);
      if (!fromCd || !toCd) continue;
      const attrs: string[] = [`id="${bId}"`, `B="${fromCd}"`, `E="${toCd}"`];

      if (b.bond_style === 'Dative') {
        attrs.push(`Order="dative"`);
        emittedDativePairs.add(`${b.from}->${b.to}`);
      } else if (b.query_type === 'SingleAromatic') {
        attrs.push(`Order="single/aromatic"`);
      } else if (b.query_type === 'DoubleAromatic') {
        attrs.push(`Order="double/aromatic"`);
      } else if (b.query_type === 'SingleDouble') {
        attrs.push(`Order="single/double"`);
      } else if (b.query_type === 'Any') {
        attrs.push(`Order="any"`);
      } else if (b.is_aromatic || b.order === 1.5) {
        attrs.push(`Order="1.5"`);
      } else if (b.order !== 1) {
        attrs.push(`Order="${Math.round(b.order)}"`);
      }

      if (b.query_type === 'Break') {
        attrs.push(`Display="Break"`);
      } else if (b.bond_style === 'Dashed') {
        attrs.push(`Display="Dash"`);
      } else if (b.stereo === 'Wedge') {
        attrs.push(`Display="WedgeBegin"`);
      } else if (b.stereo === 'Dash') {
        attrs.push(`Display="WedgedHashBegin"`);
      } else if (b.stereo === 'HollowWedge') {
        attrs.push(`Display="HollowWedgeBegin"`);
      } else if (b.stereo === 'Bold') {
        attrs.push(`Display="Bold"`);
      } else if (b.stereo === 'Down') {
        attrs.push(`Display="Hash"`);
      } else if (b.stereo === 'Wavy' || b.stereo === 'Either') {
        attrs.push(`Display="Wavy"`);
      } else if (b.stereo === 'DoubleEither') {
        attrs.push(`Display="DoubleEither"`);
      }
      bondXml.push(`      <b ${attrs.join(' ')}/>`);
    }
    for (const db of node.graph.coordination?.dative_bonds ?? []) {
      if (emittedDativePairs.has(`${db.donor_atom_id}->${db.acceptor_atom_id}`)) continue;
      const fromCd = atomIdMap.get(db.donor_atom_id);
      const toCd = atomIdMap.get(db.acceptor_atom_id);
      if (!fromCd || !toCd) continue;
      const bId = allocId();
      bondXml.push(`      <b id="${bId}" B="${fromCd}" E="${toCd}" Order="dative"/>`);
    }

    // 标题文本标签
    const titleId = allocId();
    const titleX = (baseX + 20).toFixed(2);
    const titleY = Math.max(18, baseY - 12).toFixed(2);

    fragmentLines.push(
      `    <fragment id="${fragId}" CarbeneTitle="${escapeXml(node.title)}">`,
      ...atomXml,
      ...bondXml,
      `    </fragment>`,
      `    <t id="${titleId}" p="${titleX} ${titleY}"><s font="3" size="9">${escapeXml(node.title)}</s></t>`
    );
  }

  // 反应步骤与箭头编码 (<scheme><step .../></scheme>)
  const stepLines: string[] = [];
  if (doc.edges.length > 0) {
    const schemeId = allocId();
    const innerSteps: string[] = [];
    for (const edge of doc.edges) {
      const stepId = allocId();
      const arrowId = allocId();
      const rFrags = edge.reactants.map((r) => nodeIdToFragId.get(r.node_id)).filter(Boolean);
      const pFrags = edge.products.map((p) => nodeIdToFragId.get(p.node_id)).filter(Boolean);
      if (rFrags.length === 0 || pFrags.length === 0) continue;

      const rNode = doc.nodes.find((n) => n.id === edge.reactants[0]?.node_id);
      const pNode = doc.nodes.find((n) => n.id === edge.products[0]?.node_id);
      const x1 = Math.round(((rNode?.x ?? 100) + 250) * 0.65);
      const y1 = Math.round(((rNode?.y ?? 100) + 120) * 0.65);
      const x2 = Math.round(((pNode?.x ?? 420) + 20) * 0.65);
      const y2 = Math.round(((pNode?.y ?? 100) + 120) * 0.65);

      fragmentLines.push(
        `    <arrow id="${arrowId}" BoundingBox="${x1} ${y1} ${x2} ${y2}" HeadSize="1000" ArrowheadType="Solid" ArrowheadHead="Full"/>`
      );
      innerSteps.push(
        `      <step id="${stepId}" ReactionStepReactants="${rFrags.join(' ')}" ReactionStepProducts="${pFrags.join(' ')}" ReactionStepArrows="${arrowId}" ReactionStepYield="${edge.yield_percent}" ReactionStepReagents="${escapeXml(edge.reagents_text || '')}"/>`
      );
    }
    if (innerSteps.length > 0) {
      stepLines.push(`    <scheme id="${schemeId}">`, ...innerSteps, `    </scheme>`);
    }
  }

  const pageId = allocId();
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd">`,
    `<CDXML CreationProgram="Carbene Workbench" BondLength="14.4" Name="${escapeXml(doc.title)}">`,
    `  <fonttable>`,
    `    <font id="3" charset="iso-8859-1" name="Arial"/>`,
    `  </fonttable>`,
    `  <page id="${pageId}" WidthPages="1" HeightPages="1">`,
    ...fragmentLines,
    ...stepLines,
    `  </page>`,
    `</CDXML>`,
  ].join('\n');
}

interface XmlElementNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlElementNode[];
  text: string;
}

function parseXmlAttrs(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = unescapeXml(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/**
 * 零依赖栈式递归 XML 树解析器：
 * 彻底替代非递归正则，正确处理 ChemDraw 真实导出的嵌套 `<n NodeType="Fragment|Nickname"><fragment>...</fragment></n>` 结构。
 */
function parseXmlTree(xmlText: string): XmlElementNode {
  const cleaned = xmlText
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  const root: XmlElementNode = { tag: '__root__', attrs: {}, children: [], text: '' };
  const stack: XmlElementNode[] = [root];

  const tokenRe = /<(\/?)([A-Za-z_][\w:-]*)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    const [, closingSlash, tagName, attrRaw, selfClosingSlash, textChunk] = match;
    if (textChunk !== undefined) {
      stack[stack.length - 1].text += unescapeXml(textChunk);
      continue;
    }

    const tag = tagName.toLowerCase();
    if (closingSlash === '/') {
      // 向上弹栈至匹配的同名标签，容错处理非严格闭合片段
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const elem: XmlElementNode = {
      tag,
      attrs: parseXmlAttrs(attrRaw || ''),
      children: [],
      text: '',
    };
    stack[stack.length - 1].children.push(elem);
    if (selfClosingSlash !== '/') {
      stack.push(elem);
    }
  }

  return root;
}

function collectTextFromT(node: XmlElementNode): string {
  const tChild = node.children.find((c) => c.tag === 't');
  if (!tChild) return '';
  const spans = tChild.children.filter((c) => c.tag === 's').map((s) => s.text);
  const joined = spans.length > 0 ? spans.join('') : tChild.text;
  return joined.trim();
}

function inferAtomicNumFromNestedFragment(nestedFrag: XmlElementNode): number | null {
  const innerNodes = nestedFrag.children.filter((c) => c.tag === 'n');
  const innerBonds = nestedFrag.children.filter((c) => c.tag === 'b');
  const extPt = innerNodes.find((n) => n.attrs.NodeType === 'ExternalConnectionPoint');
  if (extPt?.attrs.id) {
    const connBond = innerBonds.find(
      (b) => b.attrs.B === extPt.attrs.id || b.attrs.E === extPt.attrs.id
    );
    if (connBond) {
      const targetId = connBond.attrs.B === extPt.attrs.id ? connBond.attrs.E : connBond.attrs.B;
      const targetNode = innerNodes.find((n) => n.attrs.id === targetId);
      if (targetNode) {
        const z = targetNode.attrs.Element ? Number(targetNode.attrs.Element) : 6;
        if (Number.isFinite(z) && z > 0) return z;
      }
    }
  }
  const firstNormal = innerNodes.find((n) => n.attrs.NodeType !== 'ExternalConnectionPoint');
  if (firstNormal) {
    const z = firstNormal.attrs.Element ? Number(firstNormal.attrs.Element) : 6;
    if (Number.isFinite(z) && z > 0) return z;
  }
  return null;
}

function collectTopLevelFragments(node: XmlElementNode, out: XmlElementNode[]): void {
  for (const child of node.children) {
    if (child.tag === 'fragment') {
      out.push(child);
      // 不向下递归进 <fragment> 内部，避免将 <n NodeType="Fragment"> 内的嵌套超原子 <fragment> 误拆成独立画布卡片
      continue;
    }
    collectTopLevelFragments(child, out);
  }
}

function collectSteps(node: XmlElementNode, out: XmlElementNode[]): void {
  if (node.tag === 'step') out.push(node);
  for (const child of node.children) collectSteps(child, out);
}

export interface CdxmlImportResult {
  nodes: CanvasNode[];
  reactions: Array<{
    reactantIndices: number[];
    productIndices: number[];
    reagentsText: string;
    yieldPercent: number;
  }>;
}

/**
 * 纯 TypeScript 零依赖栈式解析 ChemDraw .cdxml 文件（支持 Node 测试环境与浏览器环境），
 * 兼容 ChemDraw 真实导出的嵌套 `<fragment>` 超原子缩写、`WedgeEnd`/`WedgedHashEnd` 反向楔形键、
 * `DoubleEither`/`Wavy`、`Order="1.5"`/`dative`、增强立体、AAM 与反应步骤。
 */
export function importCdxmlToCanvasNodes(xmlText: string): CdxmlImportResult {
  const tree = parseXmlTree(xmlText);
  const topFragments: XmlElementNode[] = [];
  collectTopLevelFragments(tree, topFragments);

  const nodes: CanvasNode[] = [];
  const fragIdToNodeIdx = new Map<string, number>();
  let idx = 0;

  for (const frag of topFragments) {
    const fragAttrs = frag.attrs;
    const rawAtoms: Array<{
      cdId: string;
      z: number;
      x: number;
      y: number;
      charge: number;
      radical: number;
      implicitH?: number;
      atomMap?: number;
      rGroup?: string;
      superatom?: string;
      enhancedStereo?: AtomNode['enhanced_stereo'];
    }> = [];

    // 仅处理当前顶层 <fragment> 的直接子 <n> 节点
    for (const child of frag.children) {
      if (child.tag !== 'n') continue;
      const na = child.attrs;
      if (na.NodeType === 'ExternalConnectionPoint') continue;

      const cdId = na.id || `a_${rawAtoms.length + 1}`;
      const [px, py] = (na.p || '0 0').trim().split(/\s+/).map(Number);
      const charge = na.Charge ? Number(na.Charge) : 0;
      const radical =
        na.Radical === 'Doublet' ? 1 : na.Radical === 'Triplet' || na.Radical === 'Singlet' ? 2 : 0;
      const implicitH = na.NumHydrogens !== undefined ? Number(na.NumHydrogens) : undefined;
      const atomMap = na.AtomMap ? Number(na.AtomMap) : undefined;

      const labelText = collectTextFromT(child);
      const nestedFrag = child.children.find((c) => c.tag === 'fragment');

      let rGroup: string | undefined;
      let superatom: string | undefined;
      if (na.NodeType === 'GenericNickname' || /^R\d*$/i.test(labelText)) {
        rGroup = labelText || 'R';
      } else if (
        (na.NodeType === 'Nickname' || na.NodeType === 'Fragment' || nestedFrag) &&
        labelText
      ) {
        const spec = findSuperatomSpec(labelText);
        superatom = spec ? spec.label : labelText;
      }

      let z = na.Element ? Number(na.Element) : 6;
      if (!na.Element && superatom) {
        const spec = findSuperatomSpec(superatom);
        if (spec) {
          z = spec.atoms[0].z;
        } else if (nestedFrag) {
          z = inferAtomicNumFromNestedFragment(nestedFrag) ?? 6;
        }
      }

      let enhancedStereo: AtomNode['enhanced_stereo'];
      if (
        na.EnhancedStereoType &&
        (na.EnhancedStereoType === 'ABS' ||
          na.EnhancedStereoType === 'OR' ||
          na.EnhancedStereoType === 'AND')
      ) {
        enhancedStereo = {
          kind: na.EnhancedStereoType,
          group_id: Number(na.EnhancedStereoGroupNum || 1),
        };
      }

      rawAtoms.push({
        cdId,
        z: Number.isFinite(z) && z > 0 ? z : 6,
        x: Number.isFinite(px) ? px : 0,
        y: Number.isFinite(py) ? py : 0,
        charge: Number.isFinite(charge) ? charge : 0,
        radical,
        implicitH: implicitH !== undefined && Number.isFinite(implicitH) ? implicitH : undefined,
        atomMap,
        rGroup,
        superatom,
        enhancedStereo,
      });
    }

    if (rawAtoms.length === 0) continue;

    // 归一化局部坐标到画布卡片坐标系（键长 ~46px，居中于 260x190）
    const minX = Math.min(...rawAtoms.map((a) => a.x));
    const maxX = Math.max(...rawAtoms.map((a) => a.x));
    const minY = Math.min(...rawAtoms.map((a) => a.y));
    const maxY = Math.max(...rawAtoms.map((a) => a.y));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const cdIdToLocalId = new Map<string, number>();
    const atoms: AtomNode[] = rawAtoms.map((a, i) => {
      const localId = i + 1;
      cdIdToLocalId.set(a.cdId, localId);
      return {
        id: localId,
        atomic_num: a.z,
        formal_charge: a.charge,
        lone_pairs: 0,
        radical_electrons: a.radical,
        implicit_h: a.implicitH ?? 0,
        pos_2d: [
          Math.round((260 + (a.x - cx) * 1.9) * 10) / 10,
          Math.round((190 + (a.y - cy) * 1.9) * 10) / 10,
        ],
        pos_3d: null,
        atom_map_num: a.atomMap,
        r_group_label: a.rGroup,
        superatom_label: a.superatom,
        enhanced_stereo: a.enhancedStereo,
      };
    });

    const bonds: BondEdge[] = [];
    const dativeBonds: Array<{ id: number; donor_atom_id: number; acceptor_atom_id: number; donated_electrons: number }> = [];
    for (const child of frag.children) {
      if (child.tag !== 'b') continue;
      const ba = child.attrs;
      let from = cdIdToLocalId.get(ba.B || '');
      let to = cdIdToLocalId.get(ba.E || '');
      if (!from || !to) continue;

      const rawOrder = (ba.Order || '1').trim().toLowerCase();
      let order = 1;
      let is_aromatic: boolean | undefined;
      let bond_style: 'Dashed' | 'Dative' | undefined;
      let query_type: 'Any' | 'SingleAromatic' | 'DoubleAromatic' | 'SingleDouble' | 'Break' | undefined;

      if (rawOrder === '1.5' || rawOrder === 'aromatic') {
        order = 1.5;
        is_aromatic = true;
      } else if (rawOrder === 'dative') {
        order = 1;
        bond_style = 'Dative';
      } else if (rawOrder === 'hydrogen' || rawOrder === 'ionic') {
        order = 1;
        bond_style = 'Dashed';
      } else if (rawOrder === 'single/aromatic' || rawOrder === 'singleoraromatic') {
        order = 1;
        query_type = 'SingleAromatic';
      } else if (rawOrder === 'double/aromatic' || rawOrder === 'doubleoraromatic') {
        order = 2;
        query_type = 'DoubleAromatic';
      } else if (rawOrder === 'single/double' || rawOrder === 'singleordouble') {
        order = 1;
        query_type = 'SingleDouble';
      } else if (rawOrder === 'any') {
        order = 1;
        query_type = 'Any';
      } else {
        const orderNum = Number(rawOrder);
        order = Number.isFinite(orderNum) ? Math.max(1, Math.min(3, Math.round(orderNum))) : 1;
      }

      let stereo: BondStereo = 'None';
      const disp = (ba.Display || '').trim();
      if (disp === 'WedgeBegin') {
        stereo = 'Wedge';
      } else if (disp === 'WedgeEnd') {
        // ChemDraw WedgeEnd 窄端在 E、宽端在 B，翻转方向与 Carbene 约定（窄端 from -> 宽端 to）一致
        stereo = 'Wedge';
        [from, to] = [to, from];
      } else if (disp === 'WedgedHashBegin') {
        stereo = 'Dash';
      } else if (disp === 'WedgedHashEnd') {
        stereo = 'Dash';
        [from, to] = [to, from];
      } else if (disp === 'HollowWedgeBegin' || disp === 'Hollow') {
        stereo = 'HollowWedge';
      } else if (disp === 'HollowWedgeEnd') {
        stereo = 'HollowWedge';
        [from, to] = [to, from];
      } else if (disp === 'Bold') {
        stereo = 'Bold';
      } else if (disp === 'Hash') {
        stereo = 'Down';
      } else if (disp === 'Wavy') {
        stereo = 'Wavy';
      } else if (disp === 'DoubleEither') {
        stereo = 'DoubleEither';
      } else if (disp === 'Dash' || disp === 'Dashed') {
        bond_style = 'Dashed';
      } else if (disp === 'Break') {
        query_type = 'Break';
      }

      if (bond_style === 'Dative') {
        dativeBonds.push({
          id: dativeBonds.length + 1,
          donor_atom_id: from,
          acceptor_atom_id: to,
          donated_electrons: 2,
        });
      }

      bonds.push({
        id: bonds.length + 1,
        from,
        to,
        order,
        stereo,
        ...(is_aromatic ? { is_aromatic } : {}),
        ...(bond_style ? { bond_style } : {}),
        ...(query_type ? { query_type } : {}),
      });
    }

    const rawGraph: ChemGraph = {
      id: `cdxml-node-${Date.now()}-${idx}`,
      revision: 1,
      atoms,
      bonds,
      overlays: {
        partial_charges: [],
        charge_source: 'GasteigerL1',
        fukui_nucleophilic: null,
        fukui_electrophilic: null,
        hbd_atoms: [],
        hba_atoms: [],
        diagnostics: [],
      },
      ...(dativeBonds.length > 0
        ? {
            coordination: {
              dative_bonds: dativeBonds,
              multicenter_groups: [],
            },
          }
        : {}),
    };
    const analyzed = analyzeGraphLocal(rawGraph, rawAtoms.every((a) => a.implicitH === undefined)).graph;
    const formula = computeSummary(analyzed).formula;
    const title = fragAttrs.CarbeneTitle || `CDXML 分子 #${idx + 1} (${formula})`;

    if (fragAttrs.id) fragIdToNodeIdx.set(fragAttrs.id, nodes.length);
    nodes.push({
      id: analyzed.id,
      title,
      x: 80 + (idx % 4) * 340,
      y: 80 + Math.floor(idx / 4) * 280,
      notes: '从 ChemDraw .cdxml 导入',
      graph: analyzed,
    });
    idx++;
  }

  // 解析 <step .../> 反应关联
  const stepElems: XmlElementNode[] = [];
  collectSteps(tree, stepElems);
  const reactions: CdxmlImportResult['reactions'] = [];
  for (const step of stepElems) {
    const sa = step.attrs;
    const rIndices = (sa.ReactionStepReactants || '')
      .trim()
      .split(/\s+/)
      .map((fid) => fragIdToNodeIdx.get(fid))
      .filter((n): n is number => n !== undefined);
    const pIndices = (sa.ReactionStepProducts || '')
      .trim()
      .split(/\s+/)
      .map((fid) => fragIdToNodeIdx.get(fid))
      .filter((n): n is number => n !== undefined);
    if (rIndices.length > 0 && pIndices.length > 0) {
      reactions.push({
        reactantIndices: rIndices,
        productIndices: pIndices,
        reagentsText: sa.ReactionStepReagents || '',
        yieldPercent: Number(sa.ReactionStepYield) || 85,
      });
    }
  }

  return { nodes, reactions };
}
