use serde::{Deserialize, Serialize};
use crate::coordination::CoordinationLayer;
use crate::elements::element_by_num;
use crate::stereo::StereoLayer;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BondStereo {
    None,
    Wedge,
    Dash,
    Either,
    HollowWedge,
    Bold,
    Down,
    Wavy,
    DoubleEither,
}

impl Default for BondStereo {
    fn default() -> Self {
        Self::None
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ComputeSource {
    GasteigerL1,
    XtbL3,
}

impl Default for ComputeSource {
    fn default() -> Self {
        Self::GasteigerL1
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DiagSeverity {
    Info,
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValenceDiag {
    pub atom_id: u32,
    pub severity: DiagSeverity,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AtomNode {
    pub id: u32,
    pub atomic_num: u8,
    #[serde(default)]
    pub formal_charge: i8,
    #[serde(default)]
    pub lone_pairs: u8,
    #[serde(default)]
    pub radical_electrons: u8,
    #[serde(default)]
    pub implicit_h: u8,
    #[serde(default)]
    pub pos_2d: [f64; 2],
    #[serde(default)]
    pub pos_3d: Option<[f64; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isotope: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r_group_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub superatom_label: Option<String>,
    /// 显式零氢标记（对应 V2000 原子行 valence=15 或 SMILES 方括号零氢单原子如 [S]/[C]/[P]/[Si]）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub explicit_zero_h: Option<bool>,
}

impl AtomNode {
    pub fn new(id: u32, atomic_num: u8, x: f64, y: f64) -> Self {
        Self {
            id,
            atomic_num,
            formal_charge: 0,
            lone_pairs: 0,
            radical_electrons: 0,
            implicit_h: 0,
            pos_2d: [x, y],
            pos_3d: None,
            isotope: None,
            r_group_label: None,
            superatom_label: None,
            explicit_zero_h: None,
        }
    }

    /// Polymer SRU crossing-bond anchor (`*`, `*:1`, etc.) stored as `atomic_num == 0`
    /// with `r_group_label` starting with `*`. Distinct from unbonded subatomic particles.
    pub fn is_polymer_anchor(&self) -> bool {
        self.atomic_num == 0
            && self
                .r_group_label
                .as_deref()
                .map(|s| s.trim_start().starts_with('*'))
                .unwrap_or(false)
    }

    /// Subatomic particle pseudo-atom (`e⁻`, `p⁺`, `n`, `γ`, `νₑ`, etc.).
    pub fn is_subatomic_particle(&self) -> bool {
        self.atomic_num == 0 && !self.is_polymer_anchor()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BondEdge {
    #[serde(default)]
    pub id: u32,
    pub from: u32,
    pub to: u32,
    #[serde(default = "default_bond_order")]
    pub order: u8, // 1, 2, 3（芳香环在弯箭头推演前均保持凯库勒化单双键）
    #[serde(default)]
    pub stereo: BondStereo,
}

fn default_bond_order() -> u8 {
    1
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AtomOverlayCache {
    pub partial_charges: Vec<f64>,
    pub charge_source: ComputeSource,
    pub fukui_nucleophilic: Option<Vec<f64>>,
    pub fukui_electrophilic: Option<Vec<f64>>,
    pub hbd_atoms: Vec<u32>,
    pub hba_atoms: Vec<u32>,
    pub diagnostics: Vec<ValenceDiag>,
}

/// 分子的单一真相源（L1 chem-core 独占修改权）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ChemGraph {
    pub id: String,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub atoms: Vec<AtomNode>,
    #[serde(default)]
    pub bonds: Vec<BondEdge>,
    #[serde(default)]
    pub overlays: AtomOverlayCache,
    /// 独立立体化学层（四面体手性奇偶性 / 双键顺反 / 轴手性），与 BE-matrix 解耦
    #[serde(default)]
    pub stereo: StereoLayer,
    /// 扩展配位与非经典多中心键层（零级配位键 / η^n 哈普托配位 / 3c-2e 桥键），不污染 BE-matrix
    #[serde(default)]
    pub coordination: CoordinationLayer,
}

impl ChemGraph {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            revision: 1,
            atoms: Vec::new(),
            bonds: Vec::new(),
            overlays: AtomOverlayCache::default(),
            stereo: StereoLayer::default(),
            coordination: CoordinationLayer::default(),
        }
    }

    /// True when the graph represents a polymer SRU containing at least 2 `*` crossing anchors.
    pub fn is_polymer(&self) -> bool {
        self.atoms.iter().filter(|a| a.is_polymer_anchor()).count() >= 2
    }

    /// 构建扁平 CSR 拓扑视图（单次 O(V + E) 扫描，供下游环感知/描述符/CIP/指纹复用）
    pub fn topology(&self) -> MolTopology {
        MolTopology::from_graph(self)
    }

    /// 统计某原子的显式成键键级之和
    pub fn explicit_bond_order_sum(&self, atom_id: u32) -> u8 {
        self.bonds
            .iter()
            .filter(|b| b.from == atom_id || b.to == atom_id)
            .map(|b| b.order)
            .sum()
    }

    /// 获取某原子相邻原子列表 (neighbor_atom_id, bond_order)
    pub fn neighbors(&self, atom_id: u32) -> Vec<(u32, u8)> {
        self.bonds
            .iter()
            .filter_map(|b| {
                if b.from == atom_id {
                    Some((b.to, b.order))
                } else if b.to == atom_id {
                    Some((b.from, b.order))
                } else {
                    None
                }
            })
            .collect()
    }

    /// 按当前连接关系与形式电荷自动补全隐式氢与孤对电子（O(V + E) 扁平 CSR 优化版）
    pub fn perceive_implicit_h_and_lone_pairs(&mut self) {
        let topo = MolTopology::from_graph(self);

        for (idx, atom) in self.atoms.iter_mut().enumerate() {
            if atom.atomic_num == 0 {
                atom.implicit_h = 0;
                atom.lone_pairs = 0;
                continue;
            }
            let explicit_sum = topo.bond_order_sum[idx];
            let elem = element_by_num(atom.atomic_num);
            // 显式零氢原子（V2000 valence=15 / 单质 [S]、[C]、[P]、[Si]、[B]、[Se]、[Te]、[As]）：
            // 严格保留 implicit_h = 0，绝不误补为 H₂S / CH₄ / PH₃
            if atom.explicit_zero_h == Some(true) && explicit_sum == 0 {
                atom.implicit_h = 0;
                let nb = (elem.valence_electrons as i16)
                    - (atom.formal_charge as i16)
                    - (atom.radical_electrons as i16);
                atom.lone_pairs = if nb >= 2 { (nb / 2) as u8 } else { 0 };
                continue;
            }
            let is_main_group_metal = matches!(
                atom.atomic_num,
                3 | 4 | 11 | 12 | 13 | 19 | 20 | 31 | 37 | 38 | 49 | 50 | 55 | 56 | 81 | 82 | 83
            );
            // 复合铝/镓氢负离子（如 [AlH4-]、[GaH4-]）保留 4 价隐式氢，不可被主族金属零氢规则清零
            let is_complex_hydride_anion =
                matches!(atom.atomic_num, 13 | 31) && atom.formal_charge < 0;
            if elem.is_transition_metal
                || (is_main_group_metal
                    && (atom.formal_charge > 0
                        || (explicit_sum == 0 && !is_complex_hydride_anion)))
            {
                atom.implicit_h = 0;
                // 金属单质、过渡金属中心及金属阳离子的 d/s 价电子不属于主族路易斯八隅体孤对电子；
                // 置 0 以避免单质 Fe/Cu/Zn/Mg 等在 2D 渲染中画出整圈孤对电子点，并防止被误判为 HBA 或路易斯碱亲核位点。
                atom.lone_pairs = 0;
                continue;
            }

            let target_valence: i16 = match atom.atomic_num {
                1 => 1 - atom.formal_charge.abs() as i16,
                5 | 13 | 31 => 3 - atom.formal_charge as i16,
                6 => 4 - atom.formal_charge.abs() as i16 - atom.radical_electrons as i16,
                7 => (3 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                8 => (2 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                9 | 17 | 35 | 53 => (1 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                15 | 33 => {
                    let base: i16 = if atom.formal_charge > 0 {
                        4
                    } else if atom.formal_charge < 0 {
                        if explicit_sum > 4 { 6 } else if explicit_sum > 2 { 4 } else { 2 }
                    } else if explicit_sum > 3 {
                        5
                    } else {
                        3
                    };
                    base - atom.radical_electrons as i16
                }
                16 | 34 => {
                    let base: i16 = if atom.formal_charge > 0 {
                        if explicit_sum > 3 { 5 } else { 3 }
                    } else if atom.formal_charge < 0 {
                        if explicit_sum > 3 { 5 } else if explicit_sum > 1 { 3 } else { 1 }
                    } else if explicit_sum > 4 {
                        6
                    } else if explicit_sum > 2 {
                        4
                    } else {
                        2
                    };
                    base - atom.radical_electrons as i16
                }
                _ => elem.default_valence as i16,
            };

            let imp_h = (target_valence - explicit_sum as i16).max(0) as u8;
            atom.implicit_h = imp_h;

            let total_bonds = explicit_sum as i16 + imp_h as i16;
            let non_bonding = (elem.valence_electrons as i16)
                - (atom.formal_charge as i16)
                - total_bonds
                - (atom.radical_electrons as i16);
            atom.lone_pairs = if non_bonding >= 2 {
                (non_bonding / 2) as u8
            } else {
                0
            };
        }
    }

    /// 分级化合价与电子守恒诊断（O(V + E) 扁平 CSR 优化版）
    pub fn run_valence_diagnostics(&self) -> Vec<ValenceDiag> {
        let topo = MolTopology::from_graph(self);
        self.run_valence_diagnostics_with_topo(&topo)
    }

    pub fn run_valence_diagnostics_with_topo(&self, topo: &MolTopology) -> Vec<ValenceDiag> {
        let mut diags = Vec::new();

        for (idx, atom) in self.atoms.iter().enumerate() {
            if atom.atomic_num == 0 {
                continue;
            }
            let elem = element_by_num(atom.atomic_num);
            let explicit_sum = topo.bond_order_sum[idx];
            let total_bonds = explicit_sum + atom.implicit_h;
            let valence_shell_e =
                total_bonds * 2 + atom.lone_pairs * 2 + atom.radical_electrons;

            if elem.is_transition_metal {
                let coord_num = topo.degree[idx] as usize;
                let d_electrons =
                    (elem.valence_electrons as i16) - (atom.formal_charge as i16);
                // 中性原子法/共价计电子：每条共价键金属与配体各出 1e，故配体贡献 = 共价键级总和（非 *2）；
                // 仅当为显式配位键 (order == 9) 时，配体提供 2e 孤对电子。
                let mut ligand_e: i16 = 0;
                for b in &self.bonds {
                    if b.from == atom.id || b.to == atom.id {
                        if b.order == 9 {
                            ligand_e += 2;
                        } else {
                            ligand_e += b.order as i16;
                        }
                    }
                }
                let total_18e = d_electrons + ligand_e;
                if total_18e > 18 {
                    diags.push(ValenceDiag {
                        atom_id: atom.id,
                        severity: DiagSeverity::Warning,
                        message: format!(
                            "{} 配合物参考价电子 {}e（配位数 {}，超过 18 电子规则）",
                            elem.symbol, total_18e, coord_num
                        ),
                    });
                }
                continue;
            }

            if elem.period <= 2 && valence_shell_e > elem.max_octet_electrons {
                diags.push(ValenceDiag {
                    atom_id: atom.id,
                    severity: DiagSeverity::Error,
                    message: format!(
                        "{}#{} 超出八隅体限制（当前价层 {} 电子，上限 {}）",
                        elem.symbol, atom.id, valence_shell_e, elem.max_octet_electrons
                    ),
                });
            } else if elem.period >= 3 {
                // 按主族最大合理扩壳价层电子判定超价告警（卤素 Cl/Br/I 支持七价如 IF₇/IO₄⁻；稀有气体支持 XeF₆/[XeF₈]²⁻）
                let max_hyper_valence_e: u8 = match atom.atomic_num {
                    17 | 35 | 53 => 14,
                    36 | 54 | 86 => {
                        if atom.formal_charge <= -2 {
                            18
                        } else {
                            16
                        }
                    }
                    _ => 12,
                };
                if valence_shell_e > max_hyper_valence_e {
                    diags.push(ValenceDiag {
                        atom_id: atom.id,
                        severity: DiagSeverity::Warning,
                        message: format!(
                            "{}#{} 超价态提示（当前价层 {} 电子）",
                            elem.symbol, atom.id, valence_shell_e
                        ),
                    });
                }
            }
        }

        diags
    }

    /// 保留 implicit_h / formal_charge / radical_electrons，仅按价电子守恒重算孤对电子数。
    /// 与 TS localKernel::recomputeLonePairsPreservingH 保持同一口径，供图反应产物与图重写后刷新 L1 overlay。
    pub fn recompute_lone_pairs_preserving_h(&mut self) {
        let topo = MolTopology::from_graph(self);
        for (idx, atom) in self.atoms.iter_mut().enumerate() {
            if atom.atomic_num == 0 {
                atom.lone_pairs = 0;
                continue;
            }
            let elem = element_by_num(atom.atomic_num);
            if elem.is_transition_metal {
                continue;
            }
            let explicit_sum = topo.bond_order_sum[idx] as i16;
            let total_bonds = explicit_sum + atom.implicit_h as i16;
            let non_bonding = elem.valence_electrons as i16
                - atom.formal_charge as i16
                - total_bonds
                - atom.radical_electrons as i16;
            atom.lone_pairs = if non_bonding >= 2 {
                (non_bonding / 2) as u8
            } else {
                0
            };
        }
    }

    /// 识别氢键供体（HBD）与氢键受体（HBA）原子 ID（O(V + E) 扁平 CSR 优化版）
    pub fn detect_hbd_hba(&self) -> (Vec<u32>, Vec<u32>) {
        let topo = MolTopology::from_graph(self);
        self.detect_hbd_hba_with_topo(&topo)
    }

    pub fn detect_hbd_hba_with_topo(&self, topo: &MolTopology) -> (Vec<u32>, Vec<u32>) {
        let mut hbd = Vec::new();
        let mut hba = Vec::new();

        for (idx, atom) in self.atoms.iter().enumerate() {
            let is_n_o_f = matches!(atom.atomic_num, 7 | 8 | 9);
            if !is_n_o_f {
                continue;
            }
            // 中性自由基氮（如 NO₂ 的 N：显式单电子、无孤对电子、缺电子）不是氢键受体。
            // 与 TS localKernel::detectHbdHba 保持同一判定口径。
            let is_neutral_radical_n = atom.atomic_num == 7
                && atom.formal_charge == 0
                && atom.radical_electrons > 0;
            let is_conjugated_n = if atom.atomic_num == 7 && atom.formal_charge == 0 && topo.max_bond_order[idx] == 1 {
                let nbs = topo.neighbors(idx);
                let sp2_ring_nbs = nbs.iter().filter(|e| {
                    let z = self.atoms[e.to].atomic_num;
                    (z == 6 || z == 7) && topo.neighbors(e.to).iter().any(|ne| ne.to != idx && ne.order >= 2)
                }).count();
                let is_amide_or_sulf = nbs.iter().any(|e| {
                    let z = self.atoms[e.to].atomic_num;
                    (z == 6 || z == 16) && topo.neighbors(e.to).iter().any(|ne| ne.order == 2 && matches!(self.atoms[ne.to].atomic_num, 8 | 16))
                });
                sp2_ring_nbs >= 2 || is_amide_or_sulf
            } else {
                false
            };
            if atom.lone_pairs > 0 && atom.formal_charge <= 0 && !is_neutral_radical_n && !is_conjugated_n {
                hba.push(atom.id);
            }
            if matches!(atom.atomic_num, 7 | 8) {
                let has_explicit_h = topo
                    .neighbors(idx)
                    .iter()
                    .any(|e| self.atoms[e.to].atomic_num == 1);
                if atom.implicit_h > 0 || has_explicit_h {
                    hbd.push(atom.id);
                }
            }
        }

        (hbd, hba)
    }
}

#[cfg(test)]
mod tests {
    use crate::smiles::parse_smiles;

    #[test]
    fn test_phosphonium_and_sulfonium_charge_aware_valence() {
        // R4P+: 4 bonds, +1 charge -> 0 implicit H, 0 lone pairs (8e octet!)
        let mut r4p = parse_smiles("[P+](C)(C)(C)C", "r4p").expect("r4p");
        r4p.perceive_implicit_h_and_lone_pairs();
        let p = r4p.atoms.iter().find(|a| a.atomic_num == 15).expect("P atom");
        assert_eq!(p.implicit_h, 0, "R4P+ must not receive fake implicit H");
        assert_eq!(p.lone_pairs, 0, "R4P+ must have 0 lone pairs");

        // R3PH+: 3 bonds, +1 charge -> 1 implicit H, 0 lone pairs
        let mut r3ph = parse_smiles("[P+](C)(C)C", "r3ph").expect("r3ph");
        r3ph.perceive_implicit_h_and_lone_pairs();
        let p2 = r3ph.atoms.iter().find(|a| a.atomic_num == 15).expect("P atom");
        assert_eq!(p2.implicit_h, 1);
        assert_eq!(p2.lone_pairs, 0);

        // PF6-: 6 bonds, -1 charge -> 0 implicit H, 0 lone pairs
        let mut pf6 = parse_smiles("F[P-](F)(F)(F)(F)F", "pf6").expect("pf6");
        pf6.perceive_implicit_h_and_lone_pairs();
        let p3 = pf6.atoms.iter().find(|a| a.atomic_num == 15).expect("P atom");
        assert_eq!(p3.implicit_h, 0);
        assert_eq!(p3.lone_pairs, 0);

        // PCl5: 5 bonds, 0 charge -> 0 implicit H, 0 lone pairs
        let mut pcl5 = parse_smiles("ClP(Cl)(Cl)(Cl)Cl", "pcl5").expect("pcl5");
        pcl5.perceive_implicit_h_and_lone_pairs();
        let p4 = pcl5.atoms.iter().find(|a| a.atomic_num == 15).expect("P atom");
        assert_eq!(p4.implicit_h, 0);
        assert_eq!(p4.lone_pairs, 0);

        // R3S+: 3 bonds, +1 charge -> 0 implicit H, 1 lone pair
        let mut r3s = parse_smiles("[S+](C)(C)C", "r3s").expect("r3s");
        r3s.perceive_implicit_h_and_lone_pairs();
        let s = r3s.atoms.iter().find(|a| a.atomic_num == 16).expect("S atom");
        assert_eq!(s.implicit_h, 0, "R3S+ must not receive fake implicit H");
        assert_eq!(s.lone_pairs, 1, "R3S+ must have 1 lone pair");

        // R2S+-O-: 3 bonds, +1 charge -> 0 implicit H, 1 lone pair
        let mut dmso = parse_smiles("C[S+](C)[O-]", "dmso").expect("dmso");
        dmso.perceive_implicit_h_and_lone_pairs();
        let s2 = dmso.atoms.iter().find(|a| a.atomic_num == 16).expect("S atom");
        assert_eq!(s2.implicit_h, 0);
        assert_eq!(s2.lone_pairs, 1);
    }
}
