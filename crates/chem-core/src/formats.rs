use serde::{Deserialize, Serialize};
use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::elements::{element_by_num, element_by_symbol};
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SdfBatchRow {
    pub index: usize,
    pub name: String,
    pub formula: String,
    pub mol_weight: f64,
    pub exact_mass: f64,
    pub hbd_count: usize,
    pub hba_count: usize,
    pub heavy_atoms: usize,
    pub lipinski_violations: usize,
    pub graph: ChemGraph,
}

/// 纯 Rust 解析标准 V2000 Molfile 为 ChemGraph（零 GPL/外部依赖）
pub fn parse_v2000_molfile(content: &str, id: &str) -> Result<(String, ChemGraph), String> {
    let lines: Vec<&str> = content.lines().collect();
    let counts_idx = lines
        .iter()
        .enumerate()
        .position(|(i, l)| i >= 3 && l.contains("V2000"))
        .ok_or_else(|| "未检测到标准 V2000 计数行".to_string())?;

    let title = lines
        .first()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported_Molecule")
        .to_string();

    let counts_line = lines[counts_idx];
    let n_atoms: usize = counts_line
        .get(0..3)
        .unwrap_or("0")
        .trim()
        .parse()
        .unwrap_or(0);
    let n_bonds: usize = counts_line
        .get(3..6)
        .unwrap_or("0")
        .trim()
        .parse()
        .unwrap_or(0);

    if n_atoms == 0 {
        return Err("Molfile 原子数为 0".to_string());
    }

    let mut graph = ChemGraph::new(id);
    for i in 0..n_atoms {
        let line = lines
            .get(counts_idx + 1 + i)
            .ok_or_else(|| "Molfile 原子块提前截断".to_string())?;
        let x: f64 = line.get(0..10).unwrap_or("0").trim().parse().unwrap_or(0.0);
        let y: f64 = line.get(10..20).unwrap_or("0").trim().parse().unwrap_or(0.0);
        let z: f64 = line.get(20..30).unwrap_or("0").trim().parse().unwrap_or(0.0);
        let sym = line.get(31..34).unwrap_or("C").trim();
        let mass_diff: i32 = line.get(34..36).unwrap_or("0").trim().parse().unwrap_or(0);
        let valence_code: u8 = line.get(48..51).unwrap_or("0").trim().parse().unwrap_or(0);
        let is_wildcard = matches!(sym, "*" | "A" | "R#");
        let atomic_num = if is_wildcard {
            0
        } else {
            element_by_symbol(sym).map(|e| e.atomic_num).unwrap_or(6)
        };

        let mut atom = AtomNode::new((i + 1) as u32, atomic_num, 300.0 + x * 46.0, 240.0 - y * 46.0);
        if is_wildcard {
            atom.r_group_label = Some("*".to_string());
            atom.explicit_zero_h = Some(true);
        }
        if mass_diff != 0 && !is_wildcard {
            if let Some(el) = element_by_symbol(sym) {
                let m = el.exact_mass.round() as i32 + mass_diff;
                if m > 0 {
                    atom.isotope = Some(m as u16);
                }
            }
        }
        if z.abs() > 1e-4 {
            atom.pos_3d = Some([x, y, z]);
        }
        if valence_code == 15 {
            atom.explicit_zero_h = Some(true);
        }
        graph.atoms.push(atom);
    }

    for j in 0..n_bonds {
        let line = lines
            .get(counts_idx + 1 + n_atoms + j)
            .ok_or_else(|| "Molfile 化学键块提前截断".to_string())?;
        let from: u32 = line.get(0..3).unwrap_or("0").trim().parse().unwrap_or(0);
        let to: u32 = line.get(3..6).unwrap_or("0").trim().parse().unwrap_or(0);
        let raw_order: u8 = line.get(6..9).unwrap_or("1").trim().parse().unwrap_or(1);
        let order = if raw_order == 4 { 2 } else { raw_order.clamp(1, 3) };
        let stereo_code: u8 = line.get(9..12).unwrap_or("0").trim().parse().unwrap_or(0);
        let stereo = match stereo_code {
            1 => BondStereo::Wedge,
            6 => BondStereo::Dash,
            4 => BondStereo::Wavy,
            3 => BondStereo::DoubleEither,
            _ => BondStereo::None,
        };
        if from > 0 && to > 0 {
            graph.bonds.push(BondEdge {
                id: (j + 1) as u32,
                from,
                to,
                order,
                stereo,
            });
        }
    }

    // 解析 M  CHG 形式电荷行与 M  RAD 自由基属性行（MDL V2000 规范：1=单线态卡宾2e, 2=双线态单自由基1e, 3=三线态双自由基2e）
    for line in &lines[counts_idx + 1 + n_atoms + n_bonds..] {
        if line.starts_with("M  CHG") {
            let tokens: Vec<&str> = line[6..].split_whitespace().collect();
            if let Some(cnt_str) = tokens.first() {
                let cnt: usize = cnt_str.parse().unwrap_or(0);
                for k in 0..cnt {
                    if let (Some(idx_s), Some(chg_s)) = (tokens.get(1 + k * 2), tokens.get(2 + k * 2))
                    {
                        if let (Ok(aid), Ok(chg)) = (idx_s.parse::<u32>(), chg_s.parse::<i8>()) {
                            if let Some(a) = graph.atoms.iter_mut().find(|a| a.id == aid) {
                                a.formal_charge = chg;
                            }
                        }
                    }
                }
            }
        } else if line.starts_with("M  ISO") {
            let tokens: Vec<&str> = line[6..].split_whitespace().collect();
            if let Some(cnt_str) = tokens.first() {
                let cnt: usize = cnt_str.parse().unwrap_or(0);
                for k in 0..cnt {
                    if let (Some(idx_s), Some(mass_s)) = (tokens.get(1 + k * 2), tokens.get(2 + k * 2))
                    {
                        if let (Ok(aid), Ok(mass)) = (idx_s.parse::<u32>(), mass_s.parse::<u16>()) {
                            if mass > 0 {
                                if let Some(a) = graph.atoms.iter_mut().find(|a| a.id == aid) {
                                    a.isotope = Some(mass);
                                }
                            }
                        }
                    }
                }
            }
        } else if line.starts_with("M  RAD") {
            let tokens: Vec<&str> = line[6..].split_whitespace().collect();
            if let Some(cnt_str) = tokens.first() {
                let cnt: usize = cnt_str.parse().unwrap_or(0);
                for k in 0..cnt {
                    if let (Some(idx_s), Some(rad_s)) = (tokens.get(1 + k * 2), tokens.get(2 + k * 2))
                    {
                        if let (Ok(aid), Ok(rad_code)) = (idx_s.parse::<u32>(), rad_s.parse::<u8>()) {
                            let rad_e = match rad_code {
                                2 => 1,
                                1 | 3 => 2,
                                _ => 0,
                            };
                            if let Some(a) = graph.atoms.iter_mut().find(|a| a.id == aid) {
                                a.radical_electrons = rad_e;
                            }
                        }
                    }
                }
            }
        }
    }

    // Normalize 2D covalent bond lengths to canonical editor BOND_LEN (64.0) around centroid,
    // eliminating upstream MolfileCreator scale drift (e.g. OpenChemLib 1-ULP d < 1 boundary emitting 1.0 vs 1.5).
    const TARGET_BOND_LEN: f64 = 64.0;
    if !graph.bonds.is_empty() && graph.atoms.len() >= 2 {
        let mut lens: Vec<f64> = Vec::with_capacity(graph.bonds.len());
        for b in &graph.bonds {
            if let (Some(u), Some(v)) = (
                graph.atoms.iter().find(|a| a.id == b.from),
                graph.atoms.iter().find(|a| a.id == b.to),
            ) {
                let d = (v.pos_2d[0] - u.pos_2d[0]).hypot(v.pos_2d[1] - u.pos_2d[1]);
                if d > 1e-3 {
                    lens.push(d);
                }
            }
        }
        if !lens.is_empty() {
            lens.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let median = lens[lens.len() / 2];
            if median > 1e-3 && (median - TARGET_BOND_LEN).abs() > 0.5 {
                let scale = TARGET_BOND_LEN / median;
                let cx = graph.atoms.iter().map(|a| a.pos_2d[0]).sum::<f64>() / (graph.atoms.len() as f64);
                let cy = graph.atoms.iter().map(|a| a.pos_2d[1]).sum::<f64>() / (graph.atoms.len() as f64);
                for a in &mut graph.atoms {
                    a.pos_2d[0] = ((cx + (a.pos_2d[0] - cx) * scale) * 10.0).round() / 10.0;
                    a.pos_2d[1] = ((cy + (a.pos_2d[1] - cy) * scale) * 10.0).round() / 10.0;
                }
            }
        }
    }

    graph.perceive_implicit_h_and_lone_pairs();
    refresh_l1_overlays(&mut graph);
    Ok((title, graph))
}

/// 纯 Rust 批量解析多分子 .sdf 并计算 Lipinski 基础筛选项
pub fn parse_multi_sdf(content: &str) -> Vec<SdfBatchRow> {
    let mut rows = Vec::new();
    for (idx, chunk) in content.split("$$$$").enumerate() {
        let trimmed = chunk.trim();
        if trimmed.is_empty() || !trimmed.contains("V2000") {
            continue;
        }
        if let Ok((name, graph)) = parse_v2000_molfile(trimmed, &format!("sdf-{}", idx + 1)) {
            let summary = compute_summary(&graph);
            let mut violations = 0usize;
            if summary.mol_weight > 500.0 {
                violations += 1;
            }
            if summary.hbd_count > 5 {
                violations += 1;
            }
            if summary.hba_count > 10 {
                violations += 1;
            }
            rows.push(SdfBatchRow {
                index: rows.len() + 1,
                name,
                formula: summary.formula,
                mol_weight: summary.mol_weight,
                exact_mass: summary.exact_mass,
                hbd_count: summary.hbd_count,
                hba_count: summary.hba_count,
                heavy_atoms: summary.heavy_atoms,
                lipinski_violations: violations,
                graph,
            });
        }
    }
    rows
}

/// 将 ChemGraph（含 3D 坐标或 2D 坐标）导出为标准 XYZ（供 xTB Sidecar 使用）
pub fn export_xyz(graph: &ChemGraph, comment: &str) -> String {
    let mut lines = Vec::with_capacity(graph.atoms.len() + 2);
    lines.push(graph.atoms.len().to_string());
    lines.push(comment.to_string());

    for a in &graph.atoms {
        let sym = if a.is_polymer_anchor() {
            "*"
        } else {
            element_by_num(a.atomic_num).symbol
        };
        let [x, y, z] = a
            .pos_3d
            .unwrap_or([(a.pos_2d[0] - 300.0) / 42.0, -(a.pos_2d[1] - 240.0) / 42.0, 0.0]);
        lines.push(format!("{sym:<2}  {x:12.6}  {y:12.6}  {z:12.6}"));
    }

    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_v2000_molfile_m_iso() {
        let mol = [
            "35Cl-",
            "  Carbene",
            "",
            "  1  0  0  0  0  0  0  0  0  0999 V2000",
            "    0.0000    0.0000    0.0000 Cl  0  0  0  0  0  0  0  0  0  0  0  0",
            "M  CHG  1   1  -1",
            "M  ISO  1   1  35",
            "M  END",
        ]
        .join("\n");
        let (_, g) = parse_v2000_molfile(&mol, "cl35").expect("valid molfile");
        assert_eq!(g.atoms.len(), 1);
        assert_eq!(g.atoms[0].formal_charge, -1);
        assert_eq!(g.atoms[0].isotope, Some(35));
    }
}
