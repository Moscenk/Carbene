use serde::{Deserialize, Serialize};
use crate::coordination::CoordinationLayer;
use crate::elements::element_by_num;
use crate::stereo::StereoLayer;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BondStereo {
    None,
    Wedge,
    Dash,
    Either,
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
    pub formal_charge: i8,
    pub lone_pairs: u8,
    pub radical_electrons: u8,
    pub implicit_h: u8,
    pub pos_2d: [f64; 2],
    pub pos_3d: Option<[f64; 3]>,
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
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BondEdge {
    pub id: u32,
    pub from: u32,
    pub to: u32,
    pub order: u8, // 1, 2, 3（芳香环在弯箭头推演前均保持凯库勒化单双键）
    pub stereo: BondStereo,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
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
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChemGraph {
    pub id: String,
    pub revision: u64,
    pub atoms: Vec<AtomNode>,
    pub bonds: Vec<BondEdge>,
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

    /// 按当前连接关系与形式电荷自动补全隐式氢与孤对电子（用于常规 2D 编辑）
    pub fn perceive_implicit_h_and_lone_pairs(&mut self) {
        let bond_sums: Vec<u8> = self
            .atoms
            .iter()
            .map(|a| self.explicit_bond_order_sum(a.id))
            .collect();

        for (atom, explicit_sum) in self.atoms.iter_mut().zip(bond_sums.into_iter()) {
            let elem = element_by_num(atom.atomic_num);
            if elem.is_transition_metal {
                // 过渡金属不自动补隐式氢，孤对电子由配位/价电子推算
                atom.implicit_h = 0;
                let non_bonding = (elem.valence_electrons as i16)
                    - (atom.formal_charge as i16)
                    - (explicit_sum as i16);
                atom.lone_pairs = if non_bonding > 0 {
                    (non_bonding / 2) as u8
                } else {
                    0
                };
                continue;
            }

            // 目标共价键数（考虑形式电荷与自由基电子）
            let target_valence: i16 = match atom.atomic_num {
                1 => 1 - atom.formal_charge.abs() as i16,
                5 => 3 - atom.formal_charge as i16, // BH4- -> 4
                6 => 4 - atom.formal_charge.abs() as i16 - atom.radical_electrons as i16,
                7 => (3 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                8 => (2 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                9 | 17 | 35 | 53 => (1 + atom.formal_charge as i16) - atom.radical_electrons as i16,
                15 => {
                    if explicit_sum > 3 {
                        5
                    } else {
                        3 + atom.formal_charge as i16
                    }
                }
                16 => {
                    if explicit_sum > 4 {
                        6
                    } else if explicit_sum > 2 {
                        4
                    } else {
                        2 + atom.formal_charge as i16
                    }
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

    /// 分级化合价与电子守恒诊断：
    /// - 第二周期主族严格检查八隅体（超八隅体报 Error）
    /// - 第三周期及以上允许扩展八隅体（仅 Info/Warning）
    /// - d 区过渡金属自动切换配位数与 18 电子参考模式，绝不阻断配位化合物绘制
    pub fn run_valence_diagnostics(&self) -> Vec<ValenceDiag> {
        let mut diags = Vec::new();

        for atom in &self.atoms {
            let elem = element_by_num(atom.atomic_num);
            let explicit_sum = self.explicit_bond_order_sum(atom.id);
            let total_bonds = explicit_sum + atom.implicit_h;
            let valence_shell_e =
                total_bonds * 2 + atom.lone_pairs * 2 + atom.radical_electrons;

            if elem.is_transition_metal {
                let coord_num = self.neighbors(atom.id).len();
                let d_electrons =
                    (elem.valence_electrons as i16) - (atom.formal_charge as i16);
                let total_18e = d_electrons + (explicit_sum as i16) * 2;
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
            } else if elem.period >= 3 && valence_shell_e > 12 {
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

        diags
    }

    /// 识别氢键供体（HBD）与氢键受体（HBA）原子 ID
    pub fn detect_hbd_hba(&self) -> (Vec<u32>, Vec<u32>) {
        let mut hbd = Vec::new();
        let mut hba = Vec::new();

        for atom in &self.atoms {
            let is_n_o_f = matches!(atom.atomic_num, 7 | 8 | 9);
            if !is_n_o_f {
                continue;
            }
            if atom.lone_pairs > 0 && atom.formal_charge <= 0 {
                hba.push(atom.id);
            }
            if matches!(atom.atomic_num, 7 | 8) {
                let has_explicit_h = self
                    .neighbors(atom.id)
                    .iter()
                    .any(|(nid, _)| {
                        self.atoms
                            .iter()
                            .find(|a| a.id == *nid)
                            .map(|a| a.atomic_num == 1)
                            .unwrap_or(false)
                    });
                if atom.implicit_h > 0 || has_explicit_h {
                    hbd.push(atom.id);
                }
            }
        }

        (hbd, hba)
    }
}
