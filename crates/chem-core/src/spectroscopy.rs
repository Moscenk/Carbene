//! 纯 Rust 三球壳 HOSE 拓扑码生成与实时 ¹³C NMR / ¹H NMR / IR 波谱预测引擎

use serde::{Deserialize, Serialize};

use crate::elements::element_by_num;
use crate::graph::ChemGraph;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct C13Peak {
    pub atom_id: u32,
    pub shift_ppm: f64,
    pub environment: String,
    pub hose_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct H1Peak {
    pub parent_atom_id: u32,
    pub shift_ppm: f64,
    pub n_protons: u8,
    pub multiplicity: String,
    pub environment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IrBand {
    pub wavenumber_cm1: String,
    pub intensity: String,
    pub assignment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpectroscopyPrediction {
    pub c13_peaks: Vec<C13Peak>,
    pub h1_peaks: Vec<H1Peak>,
    pub ir_bands: Vec<IrBand>,
}

/// 生成单个原子的 3 球壳 HOSE 风格拓扑环境编码（供波谱归属与外部 NMRShiftDB2 查表）
pub fn compute_hose_code(
    graph: &ChemGraph,
    topo: &MolTopology,
    atom_idx: usize,
    spheres: usize,
) -> String {
    let mut visited = vec![false; topo.n_atoms];
    visited[atom_idx] = true;
    let mut frontier = vec![atom_idx];
    let mut parts: Vec<String> = Vec::with_capacity(spheres + 1);
    parts.push(element_by_num(graph.atoms[atom_idx].atomic_num).symbol.to_string());

    for _s in 0..spheres {
        let mut next_frontier = Vec::new();
        let mut tokens: Vec<String> = Vec::new();
        for &u in &frontier {
            for e in topo.neighbors(u) {
                if !visited[e.to] {
                    visited[e.to] = true;
                    next_frontier.push(e.to);
                    let prefix = match e.order {
                        2 => "=",
                        3 => "#",
                        _ => "",
                    };
                    let sym = element_by_num(graph.atoms[e.to].atomic_num).symbol;
                    tokens.push(format!("{prefix}{sym}"));
                }
            }
        }
        tokens.sort();
        parts.push(tokens.join(","));
        frontier = next_frontier;
        if frontier.is_empty() {
            break;
        }
    }
    parts.join("/")
}

/// 实时预测分子的 ¹³C NMR、¹H NMR（含邻位偶合裂分）与特征 IR 吸收带
pub fn predict_spectroscopy(graph: &ChemGraph) -> SpectroscopyPrediction {
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);

    let mut c13_peaks = Vec::new();
    let mut h1_peaks = Vec::new();

    for (idx, atom) in graph.atoms.iter().enumerate() {
        let is_arom = rings.atom_is_aromatic[idx];
        let max_ord = topo.max_bond_order[idx];

        let mut has_double_o = false;
        let mut has_single_o = false;
        let mut has_n = false;
        let mut has_halogen = false;
        let mut has_triple_n = false;

        for e in topo.neighbors(idx) {
            let nz = graph.atoms[e.to].atomic_num;
            if nz == 8 && e.order == 2 {
                has_double_o = true;
            } else if nz == 8 && e.order == 1 {
                has_single_o = true;
            } else if nz == 7 && e.order == 3 {
                has_triple_n = true;
            } else if nz == 7 {
                has_n = true;
            } else if matches!(nz, 9 | 17 | 35 | 53) {
                has_halogen = true;
            }
        }

        // 1. ¹³C NMR 估算
        if atom.atomic_num == 6 {
            let (shift, env): (f64, &str) = if has_double_o {
                if atom.implicit_h == 1 {
                    (195.0, "醛羰基 -CHO")
                } else if has_single_o {
                    (172.0, "羧酸/酯羰基 -C(=O)O-")
                } else if has_n {
                    (169.0, "酰胺羰基 -C(=O)N-")
                } else {
                    (206.0, "酮羰基 >C=O")
                }
            } else if has_triple_n {
                (118.0, "氰基碳 -C≡N")
            } else if is_arom {
                let mut base = 128.5;
                if has_single_o {
                    base += 28.0; // 酚/苯醚 ipso 碳
                } else if has_n {
                    base += 18.0;
                } else if has_halogen {
                    base += 6.0;
                } else if topo.degree[idx] >= 3 {
                    base += 9.0;
                }
                (base, "芳香碳 Ar-C")
            } else if max_ord == 3 {
                (76.0, "炔烃碳 -C≡C-")
            } else if max_ord == 2 {
                let base = if has_single_o || has_n { 142.0 } else { 126.0 };
                (base, "烯烃碳 >C=C<")
            } else {
                // sp3 脂肪碳
                let mut base = match atom.implicit_h {
                    3 => 16.0,
                    2 => 28.0,
                    1 => 36.0,
                    _ => 42.0,
                };
                if has_single_o {
                    base += 38.0;
                }
                if has_n {
                    base += 24.0;
                }
                if has_halogen {
                    base += 26.0;
                }
                (base, "脂肪碳 sp³-C")
            };

            c13_peaks.push(C13Peak {
                atom_id: atom.id,
                shift_ppm: (shift * 10.0).round() / 10.0,
                environment: env.to_string(),
                hose_code: compute_hose_code(graph, &topo, idx, 3),
            });
        }

        // 2. ¹H NMR 估算（基于隐式氢 + 邻位氢偶合裂分 n+1 规则）
        if atom.implicit_h > 0 {
            let vicinal_h: u8 = topo
                .neighbors(idx)
                .iter()
                .filter(|e| graph.atoms[e.to].atomic_num == 6)
                .map(|e| graph.atoms[e.to].implicit_h)
                .sum();
            let mult = if atom.atomic_num != 6 {
                "br s"
            } else {
                match vicinal_h {
                    0 => "s",
                    1 => "d",
                    2 => "t",
                    3 => "q",
                    _ => "m",
                }
            };

            let (shift, env): (f64, &str) = match atom.atomic_num {
                8 => {
                    let on_carboxyl = topo.neighbors(idx).iter().any(|e| {
                        graph.atoms[e.to].atomic_num == 6
                            && topo
                                .neighbors(e.to)
                                .iter()
                                .any(|e2| e2.order == 2 && graph.atoms[e2.to].atomic_num == 8)
                    });
                    let on_arom = topo
                        .neighbors(idx)
                        .iter()
                        .any(|e| rings.atom_is_aromatic[e.to]);
                    if on_carboxyl {
                        (11.5, "羧酸活泼氢 -COOH")
                    } else if on_arom {
                        (6.5, "酚羟基 Ar-OH")
                    } else {
                        (2.8, "醇羟基 R-OH")
                    }
                }
                7 => {
                    if is_arom {
                        (9.5, "杂芳环 NH")
                    } else {
                        (4.2, "胺/酰胺 N-H")
                    }
                }
                6 => {
                    if has_double_o {
                        (9.8, "醛基氢 -CHO")
                    } else if is_arom {
                        (7.35, "芳环氢 Ar-H")
                    } else if max_ord == 2 {
                        (5.6, "烯烃氢 =CH")
                    } else if max_ord == 3 {
                        (2.6, "端炔氢 ≡CH")
                    } else {
                        let mut base = match atom.implicit_h {
                            3 => 0.95,
                            2 => 1.35,
                            _ => 1.75,
                        };
                        if has_single_o {
                            base += 2.4;
                        } else if has_n {
                            base += 1.6;
                        } else if has_halogen {
                            base += 2.2;
                        }
                        // α-羰基或苄基去屏蔽效应
                        let alpha_carbonyl_or_ar = topo.neighbors(idx).iter().any(|e| {
                            rings.atom_is_aromatic[e.to]
                                || (graph.atoms[e.to].atomic_num == 6
                                    && topo
                                        .neighbors(e.to)
                                        .iter()
                                        .any(|e2| e2.order == 2 && graph.atoms[e2.to].atomic_num == 8))
                        });
                        if alpha_carbonyl_or_ar {
                            base += 1.25;
                        }
                        (base, "脂肪氢 C-H")
                    }
                }
                _ => (2.0, "杂原子氢"),
            };

            h1_peaks.push(H1Peak {
                parent_atom_id: atom.id,
                shift_ppm: (shift * 100.0).round() / 100.0,
                n_protons: atom.implicit_h,
                multiplicity: mult.to_string(),
                environment: env.to_string(),
            });
        }
    }

    // 3. 特征 IR 吸收带推导
    let mut ir_bands = Vec::new();
    let mut has_oh = false;
    let mut has_nh = false;
    let mut has_co = false;
    let mut has_cn = false;
    let has_arom = rings.aromatic_ring_count() > 0;

    for (idx, atom) in graph.atoms.iter().enumerate() {
        if atom.atomic_num == 8 && atom.implicit_h > 0 {
            has_oh = true;
        }
        if atom.atomic_num == 7 && atom.implicit_h > 0 {
            has_nh = true;
        }
        if atom.atomic_num == 6 {
            for e in topo.neighbors(idx) {
                if e.order == 2 && graph.atoms[e.to].atomic_num == 8 {
                    has_co = true;
                }
                if e.order == 3 && graph.atoms[e.to].atomic_num == 7 {
                    has_cn = true;
                }
            }
        }
    }

    if has_oh {
        ir_bands.push(IrBand {
            wavenumber_cm1: "3200–3600".to_string(),
            intensity: "强、宽".to_string(),
            assignment: "O–H 伸缩振动".to_string(),
        });
    }
    if has_nh {
        ir_bands.push(IrBand {
            wavenumber_cm1: "3300–3500".to_string(),
            intensity: "中".to_string(),
            assignment: "N–H 伸缩振动".to_string(),
        });
    }
    if has_cn {
        ir_bands.push(IrBand {
            wavenumber_cm1: "2210–2260".to_string(),
            intensity: "中、锐".to_string(),
            assignment: "C≡N 伸缩振动".to_string(),
        });
    }
    if has_co {
        ir_bands.push(IrBand {
            wavenumber_cm1: "1680–1750".to_string(),
            intensity: "极强".to_string(),
            assignment: "C=O 羰基伸缩振动".to_string(),
        });
    }
    if has_arom {
        ir_bands.push(IrBand {
            wavenumber_cm1: "1450–1600".to_string(),
            intensity: "中–强".to_string(),
            assignment: "芳环 C=C 骨架振动".to_string(),
        });
    }

    c13_peaks.sort_by(|a, b| b.shift_ppm.partial_cmp(&a.shift_ppm).unwrap_or(std::cmp::Ordering::Equal));
    h1_peaks.sort_by(|a, b| b.shift_ppm.partial_cmp(&a.shift_ppm).unwrap_or(std::cmp::Ordering::Equal));

    SpectroscopyPrediction {
        c13_peaks,
        h1_peaks,
        ir_bands,
    }
}
