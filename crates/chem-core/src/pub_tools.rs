//! 论文写作与出版排版工具集（对标 Reactio Draw 论文工作流）：
//! 1. LaTeX `chemnum` 自动化合物编号导出（支持 `\rcmpd{key}` 与 Overleaf / pdfLaTeX / XeLaTeX）
//! 2. 有机常用缩写基团（Superatoms: Ph/Boc/Ts/tBu/iPr/Ac/OMe/OTf/CF3 等 24 种）检测与展开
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
    pub smiles: &'static str,
    pub category: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContractibleGroupHit {
    pub abbr: String,
    pub display_label: String,
    pub anchor_atom_id: u32,
    pub group_atom_ids: Vec<u32>,
}

/// 24 种高频有机合成缩写基团字典（供缩写展开、自动折叠与排版渲染）
pub const SUPERATOM_LIBRARY: &[SuperatomDefinition] = &[
    SuperatomDefinition { abbr: "Me", display_label: "Me", smiles: "C", category: "alkyl" },
    SuperatomDefinition { abbr: "Et", display_label: "Et", smiles: "CC", category: "alkyl" },
    SuperatomDefinition { abbr: "nPr", display_label: "n-Pr", smiles: "CCC", category: "alkyl" },
    SuperatomDefinition { abbr: "iPr", display_label: "i-Pr", smiles: "C(C)C", category: "alkyl" },
    SuperatomDefinition { abbr: "nBu", display_label: "n-Bu", smiles: "CCCC", category: "alkyl" },
    SuperatomDefinition { abbr: "iBu", display_label: "i-Bu", smiles: "CC(C)C", category: "alkyl" },
    SuperatomDefinition { abbr: "sBu", display_label: "s-Bu", smiles: "C(C)CC", category: "alkyl" },
    SuperatomDefinition { abbr: "tBu", display_label: "t-Bu", smiles: "C(C)(C)C", category: "alkyl" },
    SuperatomDefinition { abbr: "Ph", display_label: "Ph", smiles: "c1ccccc1", category: "aryl" },
    SuperatomDefinition { abbr: "Bn", display_label: "Bn", smiles: "Cc1ccccc1", category: "protecting" },
    SuperatomDefinition { abbr: "Bz", display_label: "Bz", smiles: "C(=O)c1ccccc1", category: "protecting" },
    SuperatomDefinition { abbr: "Ac", display_label: "Ac", smiles: "C(=O)C", category: "acyl" },
    SuperatomDefinition { abbr: "Boc", display_label: "Boc", smiles: "C(=O)OC(C)(C)C", category: "protecting" },
    SuperatomDefinition { abbr: "Cbz", display_label: "Cbz", smiles: "C(=O)OCc1ccccc1", category: "protecting" },
    SuperatomDefinition { abbr: "Ts", display_label: "Ts", smiles: "S(=O)(=O)c1ccc(C)cc1", category: "leaving" },
    SuperatomDefinition { abbr: "Ms", display_label: "Ms", smiles: "S(=O)(=O)C", category: "leaving" },
    SuperatomDefinition { abbr: "Tf", display_label: "Tf", smiles: "S(=O)(=O)C(F)(F)F", category: "leaving" },
    SuperatomDefinition { abbr: "OTf", display_label: "OTf", smiles: "OS(=O)(=O)C(F)(F)F", category: "leaving" },
    SuperatomDefinition { abbr: "OMe", display_label: "OMe", smiles: "OC", category: "alkoxy" },
    SuperatomDefinition { abbr: "OEt", display_label: "OEt", smiles: "OCC", category: "alkoxy" },
    SuperatomDefinition { abbr: "TMS", display_label: "TMS", smiles: "[Si](C)(C)C", category: "protecting" },
    SuperatomDefinition { abbr: "CF3", display_label: "CF₃", smiles: "C(F)(F)F", category: "haloalkyl" },
    SuperatomDefinition { abbr: "CN", display_label: "CN", smiles: "C#N", category: "functional" },
    SuperatomDefinition { abbr: "NO2", display_label: "NO₂", smiles: "[N+](=O)[O-]", category: "functional" },
];

/// 将有机缩写（如 `Boc`、`Ph`、`tBu`、`OTf`）展开为标准 `ChemGraph` 片段
pub fn expand_superatom(abbr: &str) -> Result<ChemGraph, String> {
    let def = SUPERATOM_LIBRARY
        .iter()
        .find(|d| d.abbr.eq_ignore_ascii_case(abbr.trim()))
        .ok_or_else(|| format!("未内置的缩写基团: {abbr}"))?;
    let mut g = parse_smiles(def.smiles, def.abbr)?;
    crate::layout_2d::generate_2d_coords(&mut g);
    Ok(g)
}

/// 在分子中自动识别可折叠为标准有机缩写（如 `tBu`、`Ph`、`Boc`、`Ac`、`OMe`、`CF3`、`NO2`）的单键悬挂侧基
pub fn detect_contractible_groups(graph: &ChemGraph) -> Vec<ContractibleGroupHit> {
    let topo = MolTopology::from_graph(graph);
    let n = graph.atoms.len();
    if n < 3 {
        return Vec::new();
    }

    let mut hits = Vec::new();
    let mut seen_groups: HashSet<Vec<u32>> = HashSet::new();

    // 遍历每条桥边（切掉该单键后若将图分成两部分，则较小侧为悬挂侧基）
    for (b_idx, bond) in graph.bonds.iter().enumerate() {
        if bond.order != 1 {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_index(bond.from), topo.atom_index(bond.to)) else {
            continue;
        };

        for (anchor, root) in [(u, v), (v, u)] {
            // 收集从 root 出发不经过边 b_idx 的连通块
            let mut sub = Vec::new();
            let mut visited = vec![false; n];
            let mut q = VecDeque::new();
            visited[root] = true;
            q.push_back(root);
            let mut reaches_anchor = false;

            while let Some(cur) = q.pop_front() {
                sub.push(cur);
                if sub.len() > 12 {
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
                    if !visited[e.to] {
                        visited[e.to] = true;
                        q.push_back(e.to);
                    }
                }
                if reaches_anchor {
                    break;
                }
            }

            if reaches_anchor || sub.len() < 2 || sub.len() > 11 || sub.len() * 2 >= n {
                continue;
            }

            if let Some((abbr, label)) = classify_pendant_group(graph, &topo, root, &sub) {
                let mut ids: Vec<u32> = sub.iter().map(|&i| graph.atoms[i].id).collect();
                ids.sort_unstable();
                if seen_groups.insert(ids.clone()) {
                    hits.push(ContractibleGroupHit {
                        abbr: abbr.to_string(),
                        display_label: label.to_string(),
                        anchor_atom_id: graph.atoms[anchor].id,
                        group_atom_ids: ids,
                    });
                }
            }
        }
    }

    hits
}

fn classify_pendant_group(
    graph: &ChemGraph,
    topo: &MolTopology,
    root: usize,
    sub: &[usize],
) -> Option<(&'static str, &'static str)> {
    let rz = graph.atoms[root].atomic_num;
    let len = sub.len();
    let count_z = |z: u8| sub.iter().filter(|&&i| graph.atoms[i].atomic_num == z).count();

    match (len, rz) {
        (2, 8) if count_z(6) == 1 && count_z(8) == 1 => Some(("OMe", "OMe")),
        (2, 6) if count_z(6) == 1 && count_z(7) == 1 && topo.max_bond_order[root] == 3 => {
            Some(("CN", "CN"))
        }
        (3, 6) if count_z(6) == 2 && count_z(8) == 1 && topo.max_bond_order[root] == 2 => {
            Some(("Ac", "Ac"))
        }
        (3, 7) if count_z(7) == 1 && count_z(8) == 2 => Some(("NO2", "NO₂")),
        (3, 6) if count_z(6) == 3 && topo.max_bond_order[root] == 1 => Some(("iPr", "i-Pr")),
        (4, 6) if count_z(6) == 1 && count_z(9) == 3 => Some(("CF3", "CF₃")),
        (4, 6) if count_z(6) == 4 && topo.degree[root] == 4 => Some(("tBu", "t-Bu")),
        (4, 14) if count_z(14) == 1 && count_z(6) == 3 => Some(("TMS", "TMS")),
        (6, 6) if count_z(6) == 6 && topo.max_bond_order[root] == 2 => Some(("Ph", "Ph")),
        (7, 6) if count_z(6) == 7 && topo.max_bond_order[root] == 1 => Some(("Bn", "Bn")),
        (7, 6) if count_z(6) == 5 && count_z(8) == 2 && topo.max_bond_order[root] == 2 => {
            Some(("Boc", "Boc"))
        }
        _ => None,
    }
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
