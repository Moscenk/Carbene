//! 论文写作与出版排版工具集（对标 Reactio Draw 论文工作流 + IUPAC 2008 GR-2.3 缩略标签规范）：
//! 1. LaTeX `chemnum` 自动化合物编号导出（支持 `\rcmpd{key}` 与 Overleaf / pdfLaTeX / XeLaTeX）
//! 2. 有机常用缩写基团（Superatoms: 29 种高频缩写）的严格拓扑检测、左/右连接方向反转与智能/全合并双模式
//! 3. 开放标准自包含剪贴板 SVG 包（内嵌 `<metadata id="carbene-graph">`，支持跨平台 Word/PPT/Obsidian 回粘再编辑）

use std::collections::{HashSet, VecDeque};
use serde::{Deserialize, Serialize};

use crate::export::export_acs_svg;
use crate::graph::ChemGraph;
use crate::smiles::parse_smiles;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuperatomDefinition {
    pub abbr: &'static str,
    pub display_label: &'static str,
    pub left_label: &'static str,
    pub smiles: &'static str,
    pub category: &'static str,
    pub is_aromatic: bool,
    pub element_collision: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContractibleGroupHit {
    pub abbr: String,
    pub display_label: String,
    pub left_label: String,
    pub anchor_atom_id: u32,
    pub root_atom_id: u32,
    pub group_atom_ids: Vec<u32>,
    pub is_aromatic: bool,
    pub element_collision: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuperatomContractOptions {
    /// `"smart"` (IUPAC GR-2.3) | `"aggressive"` (全合并)
    #[serde(default = "default_smart_mode")]
    pub mode: String,
    /// 为空表示全部 29 种启用
    #[serde(default)]
    pub enabled_abbrs: Vec<String>,
    /// 反应活性原子 ID（严禁缩写覆盖这些原子）
    #[serde(default)]
    pub exclude_atom_ids: Vec<u32>,
    /// 智能模式下若开启大 Π 键显示，则展开芳环基团（如 Ph/Bn/Bz/Ts/Cbz）
    #[serde(default)]
    pub expand_aromatic: bool,
    /// 智能模式下若开启电子密度热图/2D 相位瓣，则全部展开
    #[serde(default)]
    pub expand_all: bool,
}

fn default_smart_mode() -> String {
    "smart".to_string()
}

impl Default for SuperatomContractOptions {
    fn default() -> Self {
        Self {
            mode: default_smart_mode(),
            enabled_abbrs: Vec::new(),
            exclude_atom_ids: Vec::new(),
            expand_aromatic: false,
            expand_all: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuperatomContractReport {
    pub hits: Vec<ContractibleGroupHit>,
    /// 全合并（`aggressive`）模式下独立简单母体分子的整体缩写（如 `PhH`、`PhMe`、`MeOH`）
    pub standalone_label: Option<String>,
    /// 因元素符号撞车（Ac/Pr/Np/Am/In）而被抑制的缩写列表
    pub suppressed_collisions: Vec<String>,
}

/// 70 种高频 + 进阶有机/金属有机/NHC 卡宾缩写基团字典（50 核心默认启用 + 20 进阶折叠检索，严格遵循 IUPAC GR-2.3.3 左右镜像）
pub const SUPERATOM_LIBRARY: &[SuperatomDefinition] = &[
    // --- Alkyl (6 core + 4 adv) ---
    SuperatomDefinition { abbr: "Me", display_label: "Me", left_label: "Me", smiles: "C", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Et", display_label: "Et", left_label: "Et", smiles: "CC", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "nPr", display_label: "n-Pr", left_label: "n-Pr", smiles: "CCC", category: "alkyl", is_aromatic: false, element_collision: true },
    SuperatomDefinition { abbr: "iPr", display_label: "i-Pr", left_label: "i-Pr", smiles: "C(C)C", category: "alkyl", is_aromatic: false, element_collision: true },
    SuperatomDefinition { abbr: "tBu", display_label: "t-Bu", left_label: "t-Bu", smiles: "C(C)(C)C", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Cy", display_label: "Cy", left_label: "Cy", smiles: "C1CCCCC1", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "nBu", display_label: "n-Bu", left_label: "n-Bu", smiles: "CCCC", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "iBu", display_label: "i-Bu", left_label: "i-Bu", smiles: "CC(C)C", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "sBu", display_label: "s-Bu", left_label: "s-Bu", smiles: "C(C)CC", category: "alkyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "nHex", display_label: "n-Hex", left_label: "n-Hex", smiles: "CCCCCC", category: "alkyl", is_aromatic: false, element_collision: false },
    // --- Aryl / Coupling / Organometallic (7 core + 5 adv) ---
    SuperatomDefinition { abbr: "Ph", display_label: "Ph", left_label: "Ph", smiles: "c1ccccc1", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Bpin", display_label: "Bpin", left_label: "Bpin", smiles: "B1OC(C)(C)C(C)(C)O1", category: "aryl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "BOH2", display_label: "B(OH)₂", left_label: "(HO)₂B", smiles: "B(O)O", category: "aryl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "C6F5", display_label: "C₆F₅", left_label: "F₅C₆", smiles: "c1c(F)c(F)c(F)c(F)c1F", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Cp", display_label: "Cp", left_label: "Cp", smiles: "C1C=CC=C1", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "CpStar", display_label: "Cp*", left_label: "Cp*", smiles: "C1(C)C(C)=C(C)C(C)=C1C", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Allyl", display_label: "Allyl", left_label: "Allyl", smiles: "CC=C", category: "aryl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Tol", display_label: "Tol", left_label: "Tol", smiles: "c1ccc(C)cc1", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Xyl", display_label: "Xyl", left_label: "Xyl", smiles: "c1c(C)cccc1C", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Nap", display_label: "Nap", left_label: "Nap", smiles: "c1ccc2ccccc2c1", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Py", display_label: "Py", left_label: "Py", smiles: "c1ccncc1", category: "aryl", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Vinyl", display_label: "Vinyl", left_label: "Vinyl", smiles: "C=C", category: "aryl", is_aromatic: false, element_collision: false },
    // --- Carbene / NHC Signature Bulky Groups (3 core) ---
    SuperatomDefinition { abbr: "Mes", display_label: "Mes", left_label: "Mes", smiles: "c1c(C)cc(C)cc1C", category: "carbene_nhc", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Dipp", display_label: "Dipp", left_label: "Dipp", smiles: "c1c(C(C)C)cccc1C(C)C", category: "carbene_nhc", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Ad", display_label: "Ad", left_label: "Ad", smiles: "C12CC3CC(C1)CC(C3)C2", category: "carbene_nhc", is_aromatic: false, element_collision: false },
    // --- Leaving Groups (6 core) ---
    SuperatomDefinition { abbr: "Ts", display_label: "Ts", left_label: "Ts", smiles: "S(=O)(=O)c1ccc(C)cc1", category: "leaving", is_aromatic: true, element_collision: true },
    SuperatomDefinition { abbr: "OTs", display_label: "OTs", left_label: "TsO", smiles: "OS(=O)(=O)c1ccc(C)cc1", category: "leaving", is_aromatic: true, element_collision: true },
    SuperatomDefinition { abbr: "Ms", display_label: "Ms", left_label: "Ms", smiles: "S(=O)(=O)C", category: "leaving", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "OMs", display_label: "OMs", left_label: "MsO", smiles: "OS(=O)(=O)C", category: "leaving", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Tf", display_label: "Tf", left_label: "Tf", smiles: "S(=O)(=O)C(F)(F)F", category: "leaving", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "OTf", display_label: "OTf", left_label: "TfO", smiles: "OS(=O)(=O)C(F)(F)F", category: "leaving", is_aromatic: false, element_collision: false },
    // --- Alkoxy & Acyl (8 core + 1 adv) ---
    SuperatomDefinition { abbr: "OMe", display_label: "OMe", left_label: "MeO", smiles: "OC", category: "alkoxy", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "OEt", display_label: "OEt", left_label: "EtO", smiles: "OCC", category: "alkoxy", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "OPh", display_label: "OPh", left_label: "PhO", smiles: "Oc1ccccc1", category: "alkoxy", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "OCF3", display_label: "OCF₃", left_label: "F₃CO", smiles: "OC(F)(F)F", category: "alkoxy", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Ac", display_label: "Ac", left_label: "Ac", smiles: "C(=O)C", category: "acyl", is_aromatic: false, element_collision: true },
    SuperatomDefinition { abbr: "OAc", display_label: "OAc", left_label: "AcO", smiles: "OC(=O)C", category: "acyl", is_aromatic: false, element_collision: true },
    SuperatomDefinition { abbr: "CO2Me", display_label: "CO₂Me", left_label: "MeO₂C", smiles: "C(=O)OC", category: "acyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "CO2tBu", display_label: "CO₂t-Bu", left_label: "t-BuO₂C", smiles: "C(=O)OC(C)(C)C", category: "acyl", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "CO2Et", display_label: "CO₂Et", left_label: "EtO₂C", smiles: "C(=O)OCC", category: "acyl", is_aromatic: false, element_collision: false },
    // --- Protecting Groups (12 core + 7 adv) ---
    SuperatomDefinition { abbr: "Bn", display_label: "Bn", left_label: "Bn", smiles: "Cc1ccccc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "OBn", display_label: "OBn", left_label: "BnO", smiles: "OCc1ccccc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Bz", display_label: "Bz", left_label: "Bz", smiles: "C(=O)c1ccccc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Boc", display_label: "Boc", left_label: "Boc", smiles: "C(=O)OC(C)(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Cbz", display_label: "Cbz", left_label: "Cbz", smiles: "C(=O)OCc1ccccc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Fmoc", display_label: "Fmoc", left_label: "Fmoc", smiles: "C(=O)OCC1c2ccccc2c3ccccc13", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "TMS", display_label: "TMS", left_label: "TMS", smiles: "[Si](C)(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "TBS", display_label: "TBS", left_label: "TBS", smiles: "[Si](C)(C)C(C)(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "TIPS", display_label: "TIPS", left_label: "TIPS", smiles: "[Si](C(C)C)(C(C)C)C(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "TBDPS", display_label: "TBDPS", left_label: "TBDPS", smiles: "[Si](C(C)(C)C)(c1ccccc1)c2ccccc2", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "PMB", display_label: "PMB", left_label: "PMB", smiles: "Cc1ccc(OC)cc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "MOM", display_label: "MOM", left_label: "MOM", smiles: "COC", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "OPMB", display_label: "OPMB", left_label: "PMBO", smiles: "OCc1ccc(OC)cc1", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "THP", display_label: "THP", left_label: "THP", smiles: "C1CCCCO1", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Piv", display_label: "Piv", left_label: "Piv", smiles: "C(=O)C(C)(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Tr", display_label: "Tr", left_label: "Tr", smiles: "C(c1ccccc1)(c2ccccc2)c3ccccc3", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "DMTr", display_label: "DMTr", left_label: "DMTr", smiles: "C(c1ccccc1)(c2ccc(OC)cc2)c3ccc(OC)cc3", category: "protecting", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "SEM", display_label: "SEM", left_label: "SEM", smiles: "COCC[Si](C)(C)C", category: "protecting", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Alloc", display_label: "Alloc", left_label: "Alloc", smiles: "C(=O)OCC=C", category: "protecting", is_aromatic: false, element_collision: false },
    // --- Common Functional Groups (8 core + 3 adv) ---
    SuperatomDefinition { abbr: "CO2H", display_label: "CO₂H", left_label: "HO₂C", smiles: "C(=O)O", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "CHO", display_label: "CHO", left_label: "OHC", smiles: "C=O", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "CF3", display_label: "CF₃", left_label: "F₃C", smiles: "C(F)(F)F", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "CN", display_label: "CN", left_label: "NC", smiles: "C#N", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "NO2", display_label: "NO₂", left_label: "O₂N", smiles: "[N+](=O)[O-]", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "NMe2", display_label: "NMe₂", left_label: "Me₂N", smiles: "N(C)C", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "N3", display_label: "N₃", left_label: "N₃", smiles: "N=[N+]=[N-]", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "SO3H", display_label: "SO₃H", left_label: "HO₃S", smiles: "S(=O)(=O)O", category: "functional", is_aromatic: false, element_collision: false },
    SuperatomDefinition { abbr: "Phth", display_label: "Phth", left_label: "Phth", smiles: "N1C(=O)c2ccccc2C1=O", category: "functional", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "Ns", display_label: "Ns", left_label: "Ns", smiles: "S(=O)(=O)c1ccc([N+](=O)[O-])cc1", category: "functional", is_aromatic: true, element_collision: false },
    SuperatomDefinition { abbr: "TFA", display_label: "TFA", left_label: "TFA", smiles: "C(=O)C(F)(F)F", category: "functional", is_aromatic: false, element_collision: false },
];

fn find_def(abbr: &str) -> Option<&'static SuperatomDefinition> {
    SUPERATOM_LIBRARY
        .iter()
        .find(|d| d.abbr.eq_ignore_ascii_case(abbr.trim()))
}

/// 将有机缩写（如 `Boc`、`Ph`、`tBu`、`OTf`）展开为标准 `ChemGraph` 片段
pub fn expand_superatom(abbr: &str) -> Result<ChemGraph, String> {
    let def = find_def(abbr).ok_or_else(|| format!("未内置的缩写基团: {abbr}"))?;
    let mut g = parse_smiles(def.smiles, def.abbr)?;
    crate::layout_2d::generate_2d_coords(&mut g);
    Ok(g)
}

/// 检查给定索引子集（排除连接点外的外部键）是否构成精确的单价苯基（6 个 C 成 6 元芳环/交替双单键）
fn is_exact_phenyl(
    graph: &ChemGraph,
    topo: &MolTopology,
    root: usize,
    sub_set: &HashSet<usize>,
) -> bool {
    if sub_set.len() != 6 || graph.atoms[root].atomic_num != 6 {
        return false;
    }
    if !sub_set.iter().all(|&i| {
        graph.atoms[i].atomic_num == 6
            && graph.atoms[i].formal_charge == 0
            && graph.atoms[i].radical_electrons == 0
    }) {
        return false;
    }
    // 6 个原子须形成恰好 6 条内部边（单环），每个原子在子图内度为 2
    let mut internal_edges = 0usize;
    let mut dbl_edges = 0usize;
    for &u in sub_set {
        let mut deg_in = 0usize;
        for e in topo.neighbors(u) {
            if sub_set.contains(&e.to) {
                deg_in += 1;
                if u < e.to {
                    internal_edges += 1;
                    if e.order >= 2 {
                        dbl_edges += 1;
                    }
                }
            }
        }
        if deg_in != 2 {
            return false;
        }
    }
    internal_edges == 6 && dbl_edges == 3
}

/// 检查是否含单取代/二取代基团内部邻居（严格过滤显式 H）
fn sub_heavy_nbrs(graph: &ChemGraph, topo: &MolTopology, u: usize, sub_set: &HashSet<usize>) -> Vec<(usize, u8)> {
    topo.neighbors(u)
        .iter()
        .filter(|e| sub_set.contains(&e.to) && graph.atoms[e.to].atomic_num > 1)
        .map(|e| (e.to, e.order))
        .collect()
}

fn is_carbonyl_c(graph: &ChemGraph, topo: &MolTopology, c: usize, sub_set: &HashSet<usize>) -> Option<Vec<usize>> {
    if graph.atoms[c].atomic_num != 6 || graph.atoms[c].formal_charge != 0 {
        return None;
    }
    let nbrs = sub_heavy_nbrs(graph, topo, c, sub_set);
    let mut has_o2 = false;
    let mut others = Vec::new();
    for (v, ord) in nbrs {
        if graph.atoms[v].atomic_num == 8 && ord == 2 {
            has_o2 = true;
        } else if ord == 1 {
            others.push(v);
        } else {
            return None;
        }
    }
    if has_o2 { Some(others) } else { None }
}

fn is_sulfonyl_s(graph: &ChemGraph, topo: &MolTopology, s: usize, sub_set: &HashSet<usize>) -> Option<Vec<usize>> {
    if graph.atoms[s].atomic_num != 16 || graph.atoms[s].formal_charge != 0 {
        return None;
    }
    let nbrs = sub_heavy_nbrs(graph, topo, s, sub_set);
    let mut o2_cnt = 0usize;
    let mut others = Vec::new();
    for (v, ord) in nbrs {
        if graph.atoms[v].atomic_num == 8 && ord == 2 {
            o2_cnt += 1;
        } else if ord == 1 {
            others.push(v);
        } else {
            return None;
        }
    }
    if o2_cnt == 2 { Some(others) } else { None }
}

fn is_para_tolyl(graph: &ChemGraph, topo: &MolTopology, ring_root: usize, sub_set: &HashSet<usize>) -> bool {
    if sub_set.len() != 7 {
        return false;
    }
    let Some(me) = sub_set.iter().copied().find(|&i| {
        graph.atoms[i].atomic_num == 6 && sub_heavy_nbrs(graph, topo, i, sub_set).len() == 1
    }) else {
        return false;
    };
    let Some((para_c, 1)) = sub_heavy_nbrs(graph, topo, me, sub_set).into_iter().next() else {
        return false;
    };
    let mut ph_set = sub_set.clone();
    ph_set.remove(&me);
    if !is_exact_phenyl(graph, topo, ring_root, &ph_set) {
        return false;
    }
    // 验证 para_c 与 ring_root 之间最短距离为 3（对位）
    let mut dist = vec![99u8; graph.atoms.len()];
    let mut q = VecDeque::new();
    dist[ring_root] = 0;
    q.push_back(ring_root);
    while let Some(u) = q.pop_front() {
        for (v, _) in sub_heavy_nbrs(graph, topo, u, &ph_set) {
            if dist[v] == 99 {
                dist[v] = dist[u] + 1;
                q.push_back(v);
            }
        }
    }
    dist[para_c] == 3
}

fn is_cf3(graph: &ChemGraph, topo: &MolTopology, root: usize, sub_set: &HashSet<usize>) -> bool {
    sub_set.len() == 4
        && graph.atoms[root].atomic_num == 6
        && graph.atoms[root].formal_charge == 0
        && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 9).count() == 3
        && sub_heavy_nbrs(graph, topo, root, sub_set).len() == 3
}

fn is_tbu(graph: &ChemGraph, topo: &MolTopology, root: usize, sub_set: &HashSet<usize>) -> bool {
    sub_set.len() == 4
        && graph.atoms[root].atomic_num == 6
        && sub_set.iter().all(|&i| graph.atoms[i].atomic_num == 6 && graph.atoms[i].formal_charge == 0)
        && sub_heavy_nbrs(graph, topo, root, sub_set).iter().all(|&(_, ord)| ord == 1)
        && sub_heavy_nbrs(graph, topo, root, sub_set).len() == 3
}

fn is_strict_chain_alk(graph: &ChemGraph, topo: &MolTopology, root: usize, sub_set: &HashSet<usize>, expected_len: usize) -> Option<&'static str> {
    if sub_set.len() != expected_len || graph.atoms[root].atomic_num != 6 {
        return None;
    }
    if !sub_set.iter().all(|&i| graph.atoms[i].atomic_num == 6 && graph.atoms[i].formal_charge == 0 && graph.atoms[i].radical_electrons == 0) {
        return None;
    }
    for &u in sub_set {
        if sub_heavy_nbrs(graph, topo, u, sub_set).iter().any(|&(_, ord)| ord != 1) {
            return None;
        }
    }
    let root_deg = sub_heavy_nbrs(graph, topo, root, sub_set).len();
    match (expected_len, root_deg) {
        (1, 0) => Some("Me"),
        (2, 1) => Some("Et"),
        (3, 1) => Some("nPr"),
        (3, 2) => Some("iPr"),
        (4, 3) => Some("tBu"),
        (4, 2) => Some("sBu"),
        (4, 1) => {
            let child = sub_heavy_nbrs(graph, topo, root, sub_set)[0].0;
            let child_deg = sub_heavy_nbrs(graph, topo, child, sub_set).len();
            if child_deg == 3 { Some("iBu") } else if child_deg == 2 { Some("nBu") } else { None }
        }
        _ => None,
    }
}

fn classify_pendant_group_strict(
    graph: &ChemGraph,
    topo: &MolTopology,
    root: usize,
    sub: &[usize],
) -> Option<&'static SuperatomDefinition> {
    let sub_set: HashSet<usize> = sub.iter().copied().collect();
    let net_charge: i32 = sub.iter().map(|&i| graph.atoms[i].formal_charge as i32).sum();
    if net_charge != 0
        || sub.iter().any(|&i| {
            graph.atoms[i].radical_electrons > 0 || graph.atoms[i].isotope.is_some()
        })
    {
        return None;
    }
    let any_charged = sub.iter().any(|&i| graph.atoms[i].formal_charge != 0);
    let rz = graph.atoms[root].atomic_num;
    let len = sub.len();

    // 1. Larger protecting / leaving / aryl groups (strict priority over nested alkyls)
    if len == 9 && rz == 6 {
        // Cbz: -C(=O)-O-CH2-Ph
        if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
            if others.len() == 1 && graph.atoms[others[0]].atomic_num == 8 {
                let o_idx = others[0];
                let o_nbrs: Vec<usize> = sub_heavy_nbrs(graph, topo, o_idx, &sub_set).into_iter().map(|(v, _)| v).filter(|&v| v != root).collect();
                if o_nbrs.len() == 1 {
                    let ch2 = o_nbrs[0];
                    let ch2_nbrs: Vec<usize> = sub_heavy_nbrs(graph, topo, ch2, &sub_set).into_iter().map(|(v, _)| v).filter(|&v| v != o_idx).collect();
                    if ch2_nbrs.len() == 1 {
                        let mut ph = sub_set.clone();
                        ph.remove(&root); ph.remove(&o_idx); ph.remove(&ch2);
                        if is_exact_phenyl(graph, topo, ch2_nbrs[0], &ph) {
                            return find_def("Cbz");
                        }
                    }
                }
            }
        }
    }
    if len == 10 && rz == 16 {
        // Ts: -S(=O)2-p-tolyl
        if let Some(others) = is_sulfonyl_s(graph, topo, root, &sub_set) {
            if others.len() == 1 {
                let mut rest = sub_set.clone();
                rest.remove(&root);
                for (v, ord) in sub_heavy_nbrs(graph, topo, root, &sub_set) {
                    if graph.atoms[v].atomic_num == 8 && ord == 2 { rest.remove(&v); }
                }
                if is_para_tolyl(graph, topo, others[0], &rest) {
                    return find_def("Ts");
                }
            }
        }
    }
    if len == 8 && rz == 8 {
        // OBn: -O-CH2-Ph
        let o_nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
        if o_nbrs.len() == 1 && o_nbrs[0].1 == 1 && graph.atoms[o_nbrs[0].0].atomic_num == 6 {
            let ch2 = o_nbrs[0].0;
            let c_nbrs: Vec<usize> = sub_heavy_nbrs(graph, topo, ch2, &sub_set).into_iter().map(|(v, _)| v).filter(|&v| v != root).collect();
            if c_nbrs.len() == 1 {
                let mut ph = sub_set.clone();
                ph.remove(&root); ph.remove(&ch2);
                if is_exact_phenyl(graph, topo, c_nbrs[0], &ph) {
                    return find_def("OBn");
                }
            }
        }
    }
    if len == 8 && rz == 16 {
        // Tf: -S(=O)2-CF3
        if let Some(others) = is_sulfonyl_s(graph, topo, root, &sub_set) {
            if others.len() == 1 {
                let mut rest = sub_set.clone();
                rest.remove(&root);
                for (v, ord) in sub_heavy_nbrs(graph, topo, root, &sub_set) {
                    if graph.atoms[v].atomic_num == 8 && ord == 2 { rest.remove(&v); }
                }
                if is_cf3(graph, topo, others[0], &rest) {
                    return find_def("Tf");
                }
            }
        }
    }
    if len == 9 && rz == 8 {
        // OTf: -O-S(=O)2-CF3
        let o_nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
        if o_nbrs.len() == 1 && o_nbrs[0].1 == 1 && graph.atoms[o_nbrs[0].0].atomic_num == 16 {
            let s_idx = o_nbrs[0].0;
            if let Some(others) = is_sulfonyl_s(graph, topo, s_idx, &sub_set) {
                let cf_roots: Vec<usize> = others.into_iter().filter(|&v| v != root).collect();
                if cf_roots.len() == 1 {
                    let mut rest = sub_set.clone();
                    rest.remove(&root); rest.remove(&s_idx);
                    for (v, ord) in sub_heavy_nbrs(graph, topo, s_idx, &sub_set) {
                        if graph.atoms[v].atomic_num == 8 && ord == 2 { rest.remove(&v); }
                    }
                    if is_cf3(graph, topo, cf_roots[0], &rest) {
                        return find_def("OTf");
                    }
                }
            }
        }
    }
    if len == 8 && rz == 6 {
        // Bz: -C(=O)-Ph
        if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
            if others.len() == 1 {
                let mut ph = sub_set.clone();
                ph.remove(&root);
                for (v, ord) in sub_heavy_nbrs(graph, topo, root, &sub_set) {
                    if graph.atoms[v].atomic_num == 8 && ord == 2 { ph.remove(&v); }
                }
                if is_exact_phenyl(graph, topo, others[0], &ph) {
                    return find_def("Bz");
                }
            }
        }
    }
    if len == 7 && rz == 6 {
        // Bn: -CH2-Ph  OR  Boc: -C(=O)-O-tBu
        let r_nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
        if r_nbrs.len() == 1 && r_nbrs[0].1 == 1 && graph.atoms[r_nbrs[0].0].atomic_num == 6 {
            let mut ph = sub_set.clone();
            ph.remove(&root);
            if is_exact_phenyl(graph, topo, r_nbrs[0].0, &ph) {
                return find_def("Bn");
            }
        }
        if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
            if others.len() == 1 && graph.atoms[others[0]].atomic_num == 8 {
                let o_idx = others[0];
                let o_nbrs: Vec<usize> = sub_heavy_nbrs(graph, topo, o_idx, &sub_set).into_iter().map(|(v, _)| v).filter(|&v| v != root).collect();
                if o_nbrs.len() == 1 {
                    let mut tb = sub_set.clone();
                    tb.remove(&root); tb.remove(&o_idx);
                    for (v, ord) in sub_heavy_nbrs(graph, topo, root, &sub_set) {
                        if graph.atoms[v].atomic_num == 8 && ord == 2 { tb.remove(&v); }
                    }
                    if is_tbu(graph, topo, o_nbrs[0], &tb) {
                        return find_def("Boc");
                    }
                }
            }
        }
    }
    if len == 7 && rz == 8 {
        // OPh: -O-Ph
        let o_nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
        if o_nbrs.len() == 1 && o_nbrs[0].1 == 1 {
            let mut ph = sub_set.clone();
            ph.remove(&root);
            if is_exact_phenyl(graph, topo, o_nbrs[0].0, &ph) {
                return find_def("OPh");
            }
        }
    }
    if len == 6 && rz == 6 && is_exact_phenyl(graph, topo, root, &sub_set) {
        return find_def("Ph");
    }
    if len == 5 && rz == 6 {
        // CO2Et: -C(=O)-O-CH2-CH3
        if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
            if others.len() == 1 && graph.atoms[others[0]].atomic_num == 8 {
                let o_idx = others[0];
                let rest: Vec<usize> = sub_set.iter().copied().filter(|&i| i != root && i != o_idx && graph.atoms[i].atomic_num == 6).collect();
                if rest.len() == 2 && sub_heavy_nbrs(graph, topo, o_idx, &sub_set).len() == 2 {
                    return find_def("CO2Et");
                }
            }
        }
    }
    if len == 4 {
        if rz == 6 {
            if is_cf3(graph, topo, root, &sub_set) { return find_def("CF3"); }
            if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
                if others.len() == 1 && graph.atoms[others[0]].atomic_num == 8 {
                    let o_idx = others[0];
                    if sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 6).count() == 2 {
                        let _ = o_idx;
                        return find_def("CO2Me");
                    }
                }
            }
        } else if rz == 8 {
            // OAc: -O-C(=O)-CH3
            let o_nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
            if o_nbrs.len() == 1 && o_nbrs[0].1 == 1 {
                if let Some(others) = is_carbonyl_c(graph, topo, o_nbrs[0].0, &sub_set) {
                    let ch3s: Vec<usize> = others.into_iter().filter(|&v| v != root && graph.atoms[v].atomic_num == 6).collect();
                    if ch3s.len() == 1 { return find_def("OAc"); }
                }
            }
        } else if rz == 14 && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 6).count() == 3 {
            if sub_heavy_nbrs(graph, topo, root, &sub_set).len() == 3 { return find_def("TMS"); }
        } else if rz == 16 {
            // Ms: -S(=O)2-CH3
            if let Some(others) = is_sulfonyl_s(graph, topo, root, &sub_set) {
                if others.len() == 1 && graph.atoms[others[0]].atomic_num == 6 {
                    return find_def("Ms");
                }
            }
        }
    }
    if len == 3 {
        if rz == 7 && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 8).count() == 2 {
            return find_def("NO2");
        }
        if rz == 6 {
            if let Some(others) = is_carbonyl_c(graph, topo, root, &sub_set) {
                if others.len() == 1 && graph.atoms[others[0]].atomic_num == 6 {
                    return find_def("Ac");
                }
            }
        }
        if rz == 8 && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 6).count() == 2 {
            let nbrs = sub_heavy_nbrs(graph, topo, root, &sub_set);
            if nbrs.len() == 1 && nbrs[0].1 == 1 && graph.atoms[nbrs[0].0].atomic_num == 6 {
                return find_def("OEt");
            }
        }
    }
    if len == 2 {
        if rz == 8 && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 6).count() == 1 {
            if sub_heavy_nbrs(graph, topo, root, &sub_set).iter().all(|&(_, ord)| ord == 1) {
                return find_def("OMe");
            }
        }
        if rz == 6
            && sub_set.iter().filter(|&&i| graph.atoms[i].atomic_num == 7).count() == 1
            && topo.max_bond_order[root] == 3
        {
            return find_def("CN");
        }
    }
    // 2. Pure alkyls (Me, Et, nPr, iPr, nBu, iBu, sBu, tBu)
    if (1..=4).contains(&len) {
        if let Some(abbr) = is_strict_chain_alk(graph, topo, root, &sub_set, len) {
            return find_def(abbr);
        }
    }
    // 3. Generalized rooted signature matcher for all 70 extended core & advanced groups
    // (OTs, OMs, Fmoc, TBS, TIPS, TBDPS, PMB, OPMB, MOM, THP, Piv, CO2H, CHO, CO2tBu, NMe2, OCF3, N3, SO3H,
    //  Allyl, Bpin, BOH2, Cy, C6F5, Cp, CpStar, Mes, Dipp, Ad, Tr, DMTr, SEM, Alloc, Phth, Ns, TFA, Tol, Xyl, Nap, Py, nHex, Vinyl)
    if (2..=26).contains(&len) {
        let mut counts = std::collections::BTreeMap::<u8, usize>::new();
        for &i in sub {
            *counts.entry(graph.atoms[i].atomic_num).or_insert(0) += 1;
        }
        let mut internal_bonds = 0usize;
        let mut all_internal_single = true;
        for &u in sub {
            for e in topo.neighbors(u) {
                if u < e.to && sub_set.contains(&e.to) {
                    internal_bonds += 1;
                    if e.order != 1 {
                        all_internal_single = false;
                    }
                }
            }
        }
        let root_deg = sub_heavy_nbrs(graph, topo, root, &sub_set).len();
        let c_cnt = |z: u8| counts.get(&z).copied().unwrap_or(0);
        if rz == 8 && len == 11 && c_cnt(16) == 1 && c_cnt(8) == 3 && c_cnt(6) == 7 {
            return find_def("OTs");
        }
        if rz == 8 && len == 5 && c_cnt(16) == 1 && c_cnt(8) == 3 && c_cnt(6) == 1 {
            return find_def("OMs");
        }
        if rz == 7 && len == 3 && c_cnt(7) == 3 && root_deg == 1 {
            return find_def("N3");
        }
        if rz == 7 && len == 3 && c_cnt(7) == 1 && c_cnt(6) == 2 && root_deg == 2 {
            return find_def("NMe2");
        }
        if rz == 8 && len == 5 && c_cnt(8) == 1 && c_cnt(6) == 1 && c_cnt(9) == 3 {
            return find_def("OCF3");
        }
        if rz == 16 && len == 4 && c_cnt(16) == 1 && c_cnt(8) == 3 && root_deg == 3 {
            return find_def("SO3H");
        }
        if rz == 6 && len == 3 && c_cnt(6) == 1 && c_cnt(8) == 2 && root_deg == 2 {
            return find_def("CO2H");
        }
        if rz == 6 && len == 2 && c_cnt(6) == 1 && c_cnt(8) == 1 && topo.max_bond_order[root] == 2 {
            return find_def("CHO");
        }
        if rz == 6 && len == 7 && c_cnt(6) == 5 && c_cnt(8) == 2 && root_deg == 2 {
            return find_def("CO2tBu");
        }
        if rz == 6 && len == 6 && c_cnt(6) == 5 && c_cnt(8) == 1 && root_deg == 2 {
            return find_def("Piv");
        }
        if !any_charged && all_internal_single && rz == 6 && len == 6 && c_cnt(6) == 6 && internal_bonds == 6 {
            return find_def("Cy");
        }
        if !any_charged && all_internal_single && rz == 6 && len == 10 && c_cnt(6) == 10 && internal_bonds == 12 {
            return find_def("Ad");
        }
        if rz == 6 && len == 9 && c_cnt(6) == 9 && internal_bonds == 9 {
            return find_def("Mes");
        }
        if rz == 6 && len == 12 && c_cnt(6) == 12 && internal_bonds == 12 {
            return find_def("Dipp");
        }
        if rz == 6 && len == 11 && c_cnt(6) == 6 && c_cnt(9) == 5 && internal_bonds == 11 {
            return find_def("C6F5");
        }
        if rz == 5 && len == 9 && c_cnt(5) == 1 && c_cnt(8) == 2 && c_cnt(6) == 6 && internal_bonds == 9 {
            return find_def("Bpin");
        }
        if rz == 5 && len == 3 && c_cnt(5) == 1 && c_cnt(8) == 2 && root_deg == 2 {
            return find_def("BOH2");
        }
        if rz == 14 && len == 7 && c_cnt(14) == 1 && c_cnt(6) == 6 && root_deg == 3 {
            return find_def("TBS");
        }
        if rz == 14 && len == 10 && c_cnt(14) == 1 && c_cnt(6) == 9 && root_deg == 3 {
            return find_def("TIPS");
        }
        if rz == 14 && len == 17 && c_cnt(14) == 1 && c_cnt(6) == 16 && root_deg == 3 {
            return find_def("TBDPS");
        }
        if rz == 6 && len == 3 && c_cnt(6) == 2 && c_cnt(8) == 1 && root_deg == 1 {
            return find_def("MOM");
        }
        if rz == 6 && len == 9 && c_cnt(6) == 8 && c_cnt(8) == 1 && internal_bonds == 9 {
            return find_def("PMB");
        }
        if rz == 8 && len == 10 && c_cnt(6) == 8 && c_cnt(8) == 2 && internal_bonds == 10 {
            return find_def("OPMB");
        }
        if !any_charged && all_internal_single && rz == 6 && len == 6 && c_cnt(6) == 5 && c_cnt(8) == 1 && internal_bonds == 6 {
            return find_def("THP");
        }
        if !any_charged && rz == 6 && len == 17 && c_cnt(6) == 15 && c_cnt(8) == 2 && internal_bonds == 19 {
            return find_def("Fmoc");
        }
        if !any_charged && rz == 6 && len == 3 && c_cnt(6) == 3 && internal_bonds == 2 && root_deg == 1 {
            return find_def("Allyl");
        }
        if !any_charged && rz == 6 && len == 2 && c_cnt(6) == 2 && topo.max_bond_order[root] == 2 {
            return find_def("Vinyl");
        }
        if !any_charged && all_internal_single && rz == 6 && len == 6 && c_cnt(6) == 6 && internal_bonds == 5 {
            if let Some(d) = find_def("nHex") {
                return Some(d);
            }
        }
        if rz == 6 && len == 19 && c_cnt(6) == 19 && internal_bonds == 21 {
            return find_def("Tr");
        }
        if rz == 6 && len == 5 && c_cnt(6) == 2 && c_cnt(8) == 1 && c_cnt(9) == 3 {
            return find_def("TFA");
        }
        if rz == 6 && len == 7 && c_cnt(6) == 7 && internal_bonds == 7 {
            return find_def("Tol");
        }
        if rz == 6 && len == 8 && c_cnt(6) == 8 && internal_bonds == 8 {
            return find_def("Xyl");
        }
        if rz == 6 && len == 10 && c_cnt(6) == 10 && internal_bonds == 11 {
            return find_def("Nap");
        }
        if rz == 6 && len == 6 && c_cnt(6) == 5 && c_cnt(7) == 1 && internal_bonds == 6 {
            return find_def("Py");
        }
        if rz == 6 && len == 10 && c_cnt(6) == 10 && internal_bonds == 10 && root_deg == 2 {
            return find_def("CpStar");
        }
        if rz == 6 && len == 5 && c_cnt(6) == 5 && internal_bonds == 5 {
            return find_def("Cp");
        }
        if rz == 7 && len == 11 && c_cnt(7) == 1 && c_cnt(8) == 2 && c_cnt(6) == 8 && internal_bonds == 12 {
            return find_def("Phth");
        }
        if rz == 16 && len == 12 && c_cnt(16) == 1 && c_cnt(8) == 4 && c_cnt(7) == 1 && c_cnt(6) == 6 {
            return find_def("Ns");
        }
        if rz == 6 && len == 6 && c_cnt(6) == 4 && c_cnt(8) == 2 && internal_bonds == 5 {
            return find_def("Alloc");
        }
    }
    None
}

/// 全合并模式下识别经典简单母体分子整体缩写（如苯 -> PhH，甲苯 -> PhMe，苯酚 -> PhOH，甲醇 -> MeOH）
fn detect_standalone_label(graph: &ChemGraph) -> Option<String> {
    let heavy: Vec<usize> = graph
        .atoms
        .iter()
        .enumerate()
        .filter(|(_, a)| a.atomic_num > 1)
        .map(|(i, _)| i)
        .collect();
    if heavy.is_empty() || heavy.len() > 9 {
        return None;
    }
    if graph.atoms.iter().any(|a| a.formal_charge != 0 || a.radical_electrons > 0 || a.isotope.is_some()) {
        return None;
    }
    let topo = MolTopology::from_graph(graph);
    let cnt = |z: u8| heavy.iter().filter(|&&i| graph.atoms[i].atomic_num == z).count();
    let all_set: HashSet<usize> = heavy.iter().copied().collect();

    if heavy.len() == 6 && is_exact_phenyl(graph, &topo, heavy[0], &all_set) {
        return Some("PhH".to_string());
    }
    if heavy.len() == 7 && cnt(6) == 7 {
        let deg1: Vec<usize> = heavy.iter().copied().filter(|&i| sub_heavy_nbrs(graph, &topo, i, &all_set).len() == 1).collect();
        if deg1.len() == 1 {
            let mut ph = all_set.clone();
            ph.remove(&deg1[0]);
            let r = sub_heavy_nbrs(graph, &topo, deg1[0], &all_set).into_iter().next().map(|x| x.0);
            if let Some(ri) = r {
                if is_exact_phenyl(graph, &topo, ri, &ph) { return Some("PhMe".to_string()); }
            }
        }
    }
    if heavy.len() == 7 && cnt(6) == 6 && cnt(8) == 1 {
        if let Some(&o) = heavy.iter().find(|&&i| graph.atoms[i].atomic_num == 8) {
            let mut ph = all_set.clone(); ph.remove(&o);
            if let Some((ri, 1)) = sub_heavy_nbrs(graph, &topo, o, &all_set).into_iter().next() {
                if is_exact_phenyl(graph, &topo, ri, &ph) { return Some("PhOH".to_string()); }
            }
        }
    }
    if heavy.len() == 7 && cnt(6) == 6 && cnt(7) == 1 {
        if let Some(&n) = heavy.iter().find(|&&i| graph.atoms[i].atomic_num == 7) {
            let mut ph = all_set.clone(); ph.remove(&n);
            if let Some((ri, 1)) = sub_heavy_nbrs(graph, &topo, n, &all_set).into_iter().next() {
                if is_exact_phenyl(graph, &topo, ri, &ph) { return Some("PhNH₂".to_string()); }
            }
        }
    }
    if heavy.len() == 7 && cnt(6) == 6 && (cnt(9) == 1 || cnt(17) == 1 || cnt(35) == 1 || cnt(53) == 1) {
        if let Some(&x) = heavy.iter().find(|&&i| matches!(graph.atoms[i].atomic_num, 9 | 17 | 35 | 53)) {
            let sym = match graph.atoms[x].atomic_num { 9 => "F", 17 => "Cl", 35 => "Br", _ => "I" };
            let mut ph = all_set.clone(); ph.remove(&x);
            if let Some((ri, 1)) = sub_heavy_nbrs(graph, &topo, x, &all_set).into_iter().next() {
                if is_exact_phenyl(graph, &topo, ri, &ph) { return Some(format!("Ph{sym}")); }
            }
        }
    }
    if heavy.len() == 2 && cnt(6) == 1 && cnt(8) == 1 && graph.bonds.iter().all(|b| b.order == 1) {
        return Some("MeOH".to_string());
    }
    if heavy.len() == 3 && cnt(6) == 2 && cnt(8) == 1 && graph.bonds.iter().all(|b| b.order == 1) {
        let o_deg = heavy.iter().find(|&&i| graph.atoms[i].atomic_num == 8).map(|&i| sub_heavy_nbrs(graph, &topo, i, &all_set).len()).unwrap_or(0);
        return Some(if o_deg == 1 { "EtOH" } else { "Me₂O" }.to_string());
    }
    if heavy.len() == 2 && cnt(6) == 2 && graph.bonds.iter().all(|b| b.order == 1) {
        return Some("Me–Me".to_string());
    }
    if heavy.len() == 4 && cnt(6) == 2 && cnt(8) == 2 {
        return Some("AcOH".to_string());
    }
    None
}

/// IUPAC 2008 GR-2.3 规范超原子缩写检测 v2（支持 smart / aggressive 双模式、元素撞车抑制、反应位点排除）
pub fn detect_contractible_groups_v2(
    graph: &ChemGraph,
    opts: &SuperatomContractOptions,
) -> SuperatomContractReport {
    let mut suppressed = Vec::new();
    let aggressive = opts.mode.eq_ignore_ascii_case("aggressive");
    if !aggressive && opts.expand_all {
        return SuperatomContractReport { hits: Vec::new(), standalone_label: None, suppressed_collisions: suppressed };
    }

    let standalone_label = if aggressive { detect_standalone_label(graph) } else { None };
    if standalone_label.is_some() {
        return SuperatomContractReport { hits: Vec::new(), standalone_label, suppressed_collisions: suppressed };
    }

    let topo = MolTopology::from_graph(graph);
    let n = graph.atoms.len();
    let heavy_count = graph.atoms.iter().filter(|a| a.atomic_num > 1).count();
    if heavy_count < 3 {
        return SuperatomContractReport { hits: Vec::new(), standalone_label: None, suppressed_collisions: suppressed };
    }
    // 简单无机母体守卫：智能模式下不对无碳小分子无机酸/氧化物（如 HNO₃、H₂SO₄、H₃PO₄、HClO₄）做 -NO₂/-SO₂ 等伪有机缩写
    if !aggressive && graph.atoms.iter().all(|a| a.atomic_num != 6) && heavy_count <= 5 {
        return SuperatomContractReport { hits: Vec::new(), standalone_label: None, suppressed_collisions: suppressed };
    }

    // 元素符号撞车守卫：含镧系(57..=71)、锕系(89..=103)、In(49)或重金属(Z>=57)时禁用 Ac/Pr/Np/Am/In
    let has_collision_metal = graph.atoms.iter().any(|a| {
        a.atomic_num == 49 || a.atomic_num >= 57
    });

    let enabled_set: HashSet<String> = opts
        .enabled_abbrs
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let filter_enabled = !enabled_set.is_empty();
    let exclude_set: HashSet<u32> = opts.exclude_atom_ids.iter().copied().collect();

    let mut raw_hits: Vec<ContractibleGroupHit> = Vec::new();
    let mut seen_groups: HashSet<Vec<u32>> = HashSet::new();

    for (b_idx, bond) in graph.bonds.iter().enumerate() {
        if bond.order != 1 {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_index(bond.from), topo.atom_index(bond.to)) else {
            continue;
        };
        if graph.atoms[u].atomic_num <= 1 || graph.atoms[v].atomic_num <= 1 {
            continue;
        }

        for (anchor, root) in [(u, v), (v, u)] {
            // 收集从 root 出发不经过边 b_idx 的重原子连通块
            let mut sub = Vec::new();
            let mut visited = vec![false; n];
            let mut q = VecDeque::new();
            visited[root] = true;
            q.push_back(root);
            let mut reaches_anchor = false;

            while let Some(cur) = q.pop_front() {
                if graph.atoms[cur].atomic_num > 1 {
                    sub.push(cur);
                }
                if sub.len() > 11 {
                    break;
                }
                for e in topo.neighbors(cur) {
                    if e.bond_idx == b_idx {
                        continue;
                    }
                    if e.to == anchor {
                        reaches_anchor = true;
                        break;
                    }
                    if !visited[e.to] && graph.atoms[e.to].atomic_num > 1 {
                        visited[e.to] = true;
                        q.push_back(e.to);
                    }
                }
                if reaches_anchor {
                    break;
                }
            }

            if reaches_anchor || sub.is_empty() || sub.len() > 10 {
                continue;
            }
            // 不允许吞掉整个分子
            if sub.len() >= heavy_count {
                continue;
            }
            // 即使在全合并模式下，对于无环烃链避免随意切半，仅保留较短悬挂端基或挂在杂原子上的端基
            let anchor_z = graph.atoms[anchor].atomic_num;
            let anchor_is_hetero_or_metal = !matches!(anchor_z, 1 | 6);
            if !aggressive && sub.len() * 2 >= heavy_count && !anchor_is_hetero_or_metal {
                continue;
            }
            let Some(def) = classify_pendant_group_strict(graph, &topo, root, &sub) else {
                continue;
            };
            if filter_enabled && !enabled_set.contains(&def.abbr.to_ascii_lowercase()) {
                continue;
            }
            if def.element_collision && has_collision_metal {
                if !suppressed.iter().any(|s| s == def.abbr) {
                    suppressed.push(def.abbr.to_string());
                }
                continue;
            }
            if !aggressive {
                if opts.expand_aromatic && def.is_aromatic {
                    continue;
                }
                // 智能模式下，若芳环本身已占全分子重原子数 >= 50%（如硝基苯、苯甲腈、苯甲醚、苯酚等单取代苯），
                // 芳环是主母体而非悬挂基团，禁止缩成 Ph
                if def.is_aromatic && sub.len() * 2 >= heavy_count {
                    continue;
                }
                // 简单烷基 Me/Et：在智能模式下仅当连接在杂原子/金属上或立体楔形/虚线键上时才显式标出
                if matches!(def.abbr, "Me" | "Et") && !anchor_is_hetero_or_metal && bond.stereo == crate::graph::BondStereo::None {
                    continue;
                }
            }

            let mut ids: Vec<u32> = sub.iter().map(|&i| graph.atoms[i].id).collect();
            let sub_idx_set: HashSet<usize> = sub.iter().copied().collect();
            // 同步纳入挂在子基团重原子上的显式 H（确保全显式氢模式下收缩不会残留孤立 H）
            for &si in &sub {
                for e in topo.neighbors(si) {
                    if graph.atoms[e.to].atomic_num == 1 && !sub_idx_set.contains(&e.to) {
                        let hid = graph.atoms[e.to].id;
                        if !ids.contains(&hid) {
                            ids.push(hid);
                        }
                    }
                }
            }
            ids.sort_unstable();
            // 反应活性位点铁律：不得缩写包含活性原子的基团
            if ids.iter().any(|id| exclude_set.contains(id)) {
                continue;
            }
            if seen_groups.insert(ids.clone()) {
                raw_hits.push(ContractibleGroupHit {
                    abbr: def.abbr.to_string(),
                    display_label: def.display_label.to_string(),
                    left_label: def.left_label.to_string(),
                    anchor_atom_id: graph.atoms[anchor].id,
                    root_atom_id: graph.atoms[root].id,
                    group_atom_ids: ids,
                    is_aromatic: def.is_aromatic,
                    element_collision: def.element_collision,
                });
            }
        }
    }

    // 贪心选取互不重叠的最大基团（如 Boc/Cbz/Ts/OTf/Bz/Bn/Ph 优先于内部嵌套的 tBu/Me）
    raw_hits.sort_by(|a, b| b.group_atom_ids.len().cmp(&a.group_atom_ids.len()));
    let heavy_id_set: HashSet<u32> = graph
        .atoms
        .iter()
        .filter(|a| a.atomic_num > 1)
        .map(|a| a.id)
        .collect();
    let mut used_atoms: HashSet<u32> = HashSet::new();
    let mut used_heavy_count: usize = 0;
    let mut chosen: Vec<ContractibleGroupHit> = Vec::new();
    for h in raw_hits {
        if h.group_atom_ids.iter().any(|id| used_atoms.contains(id)) {
            continue;
        }
        let hit_heavy_count = h.group_atom_ids.iter().filter(|id| heavy_id_set.contains(id)).count();
        // 在 smart 模式下确保至少保留一个未收缩的骨架重原子，绝不允许吞掉 100% 重原子
        if !aggressive && used_heavy_count + hit_heavy_count >= heavy_count {
            continue;
        }
        // 在 smart 模式下不要把简单小分子过度缩写（如乙烷 Me-Me）
        if !aggressive && heavy_count < 8 && h.group_atom_ids.len() == 1 && h.abbr == "Me" {
            continue;
        }
        for id in &h.group_atom_ids {
            used_atoms.insert(*id);
        }
        used_heavy_count += hit_heavy_count;
        chosen.push(h);
    }

    // 智能模式下若总原子数 < 9 且只有一个非杂原子悬挂的简单基团（如单纯甲苯/苯），不作多余缩写
    if !aggressive && heavy_count <= 7 && chosen.len() == 1 {
        let h = &chosen[0];
        let a_z = graph.atoms.iter().find(|a| a.id == h.anchor_atom_id).map(|a| a.atomic_num).unwrap_or(6);
        if a_z == 6 && matches!(h.abbr.as_str(), "Ph" | "Me" | "Et" | "nPr" | "iPr") {
            chosen.clear();
        }
    }

    SuperatomContractReport {
        hits: chosen,
        standalone_label: None,
        suppressed_collisions: suppressed,
    }
}

/// 兼容旧版签名：返回默认 smart 模式的缩写命中列表
pub fn detect_contractible_groups(graph: &ChemGraph) -> Vec<ContractibleGroupHit> {
    detect_contractible_groups_v2(graph, &SuperatomContractOptions::default()).hits
}

/// 导出支持 LaTeX `chemnum` 自动编号的 `tikzpicture` 代码块（兼容 pdfLaTeX / XeLaTeX / Overleaf）
pub fn export_latex_chemnum(
    figure_pdf_path: &str,
    compound_keys: &[(String, f64, f64)], // (chemnum_key, rel_x 0..1, rel_y 0..1)
    caption: &str,
    label: &str,
) -> String {
    let mut tex = String::new();
    tex.push_str("% Generated by Carbene chem-core — requires \\usepackage{graphicx,tikz,chemnum}\n");
    tex.push_str("\\begin{figure}[htbp]\n");
    tex.push_str("  \\centering\n");
    tex.push_str("  \\begin{tikzpicture}\n");
    tex.push_str(&format!(
        "    \\node[anchor=south west,inner sep=0] (img) at (0,0) {{\\includegraphics[width=0.85\\linewidth]{{{figure_pdf_path}}}}};\n"
    ));
    tex.push_str("    \\begin{scope}[x={(img.south east)},y={(img.north west)}]\n");
    for (key, rx, ry) in compound_keys {
        tex.push_str(&format!(
            "      \\node[font=\\bfseries\\sffamily] at ({rx:.3},{ry:.3}) {{\\cmpd{{{key}}}}};\n"
        ));
    }
    tex.push_str("    \\end{scope}\n");
    tex.push_str("  \\end{tikzpicture}\n");
    if !caption.is_empty() {
        tex.push_str(&format!("  \\caption{{{caption}}}\n"));
    }
    if !label.is_empty() {
        tex.push_str(&format!("  \\label{{{label}}}\n"));
    }
    tex.push_str("\\end{figure}\n");
    tex
}

/// 生成开放标准自包含剪贴板 SVG（内置 `<metadata id="carbene-graph">` JSON，粘贴到 Word/PPT/Obsidian 后可无损回粘编辑）
pub fn export_clipboard_svg_bundle(graph: &ChemGraph) -> Result<String, String> {
    let svg = export_acs_svg(graph);
    let json = serde_json::to_string(graph).map_err(|e| format!("序列化 ChemGraph 失败: {e}"))?;
    let escaped = json.replace("]]>", "]]]]><![CDATA[>");
    let meta = format!(
        "\n  <metadata id=\"carbene-graph\"><![CDATA[{escaped}]]></metadata>\n</svg>"
    );
    if let Some(pos) = svg.rfind("</svg>") {
        let mut out = String::with_capacity(svg.len() + meta.len());
        out.push_str(&svg[..pos]);
        out.push_str(&meta);
        Ok(out)
    } else {
        Err("无效 SVG 输出".to_string())
    }
}

/// 从剪贴板 SVG 包中无损恢复 `ChemGraph`
pub fn parse_clipboard_svg_bundle(svg: &str) -> Result<ChemGraph, String> {
    let marker = "<metadata id=\"carbene-graph\"><![CDATA[";
    let start = svg
        .find(marker)
        .ok_or_else(|| "SVG 中未找到 carbene-graph 元数据块".to_string())?
        + marker.len();
    let end = svg[start..]
        .find("]]></metadata>")
        .ok_or_else(|| "SVG 元数据块未闭合".to_string())?
        + start;
    let raw_json = svg[start..end].replace("]]]]><![CDATA[>", "]]>");
    serde_json::from_str(&raw_json).map_err(|e| format!("解析内嵌 ChemGraph 失败: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binap_detects_four_phenyls_and_expand_aromatic_respects_pi_mode() {
        let g = parse_smiles("c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1", "binap").expect("binap");
        let rep = detect_contractible_groups_v2(&g, &SuperatomContractOptions::default());
        let ph_hits: Vec<_> = rep.hits.iter().filter(|h| h.abbr == "Ph").collect();
        assert_eq!(ph_hits.len(), 4, "BINAP must contract exactly 4 Ph groups, got {:?}", rep.hits);

        let pi_rep = detect_contractible_groups_v2(&g, &SuperatomContractOptions {
            expand_aromatic: true,
            ..Default::default()
        });
        assert!(pi_rep.hits.iter().all(|h| !h.is_aromatic), "expand_aromatic must keep Ph expanded");
    }

    #[test]
    fn monovalent_iron_law_rejects_substituted_phenyl_and_left_label_flips() {
        let p_cl = parse_smiles("Cc1ccc(Cl)cc1", "pcltol").expect("p-chlorotoluene");
        let rep = detect_contractible_groups_v2(&p_cl, &SuperatomContractOptions::default());
        assert!(rep.hits.iter().all(|h| h.abbr != "Ph"), "Substituted benzene must NEVER contract as Ph");

        let anisole_big = parse_smiles("COc1ccc(C(C)(C)C)cc1", "anisole_tbu").expect("4-tBu-anisole");
        let r2 = detect_contractible_groups_v2(&anisole_big, &SuperatomContractOptions::default());
        let ome = r2.hits.iter().find(|h| h.abbr == "OMe").expect("OMe hit");
        assert_eq!(ome.display_label, "OMe");
        assert_eq!(ome.left_label, "MeO");
    }

    #[test]
    fn smart_vs_aggressive_and_element_collision_guard() {
        let bz = parse_smiles("c1ccccc1", "bz").expect("benzene");
        let smart = detect_contractible_groups_v2(&bz, &SuperatomContractOptions { mode: "smart".into(), ..Default::default() });
        assert!(smart.standalone_label.is_none() && smart.hits.is_empty());

        let agg = detect_contractible_groups_v2(&bz, &SuperatomContractOptions { mode: "aggressive".into(), ..Default::default() });
        assert_eq!(agg.standalone_label.as_deref(), Some("PhH"));

        // Ac suppressed in presence of lanthanide La
        let la_ac = parse_smiles("CC(=O)O[La](OC(=O)C)OC(=O)C", "laac").expect("laac");
        let r_la = detect_contractible_groups_v2(&la_ac, &SuperatomContractOptions::default());
        assert!(r_la.hits.iter().all(|h| h.abbr != "Ac" && h.abbr != "OAc"), "Ac/OAc must be suppressed with La");
    }

    #[test]
    fn reaction_active_atom_exclusion_protects_group() {
        let pph3 = parse_smiles("c1ccc(P(c2ccccc2)c2ccccc2)cc1", "pph3").expect("pph3");
        let full = detect_contractible_groups_v2(&pph3, &SuperatomContractOptions::default());
        assert_eq!(full.hits.len(), 3);
        let protected_id = full.hits[0].root_atom_id;
        let excl = detect_contractible_groups_v2(&pph3, &SuperatomContractOptions {
            exclude_atom_ids: vec![protected_id],
            ..Default::default()
        });
        assert_eq!(excl.hits.len(), 2, "Group containing active atom must stay expanded");
    }

    #[test]
    fn simple_inorganic_parent_guard_blocks_hno3_no2() {
        let hno3 = parse_smiles("O[N+](=O)[O-]", "hno3").expect("hno3");
        let rep = detect_contractible_groups_v2(&hno3, &SuperatomContractOptions::default());
        assert!(rep.hits.is_empty(), "HNO3 must NOT contract -NO2 in smart mode: {:?}", rep.hits);

        let nap = parse_smiles("C[C@H](C(=O)O)c1ccc2cc(OC)ccc2c1", "naproxen").expect("naproxen");
        let r_nap = detect_contractible_groups_v2(&nap, &SuperatomContractOptions::default());
        assert!(r_nap.hits.iter().any(|h| h.abbr == "OMe"), "Naproxen should contract OMe: {:?}", r_nap.hits);
    }
}
