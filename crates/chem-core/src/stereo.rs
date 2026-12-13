use serde::{Deserialize, Serialize};
use crate::graph::{BondStereo, ChemGraph};

/// 四面体手性中心奇偶性（独立于 BE 矩阵电子层）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TetrahedralParity {
    Clockwise,
    CounterClockwise,
    Racemic,
    Unspecified,
}

impl Default for TetrahedralParity {
    fn default() -> Self {
        Self::Unspecified
    }
}

impl TetrahedralParity {
    pub fn invert(self) -> Self {
        match self {
            Self::Clockwise => Self::CounterClockwise,
            Self::CounterClockwise => Self::Clockwise,
            other => other,
        }
    }
}

/// 双键顺反构型约束
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DoubleBondConfig {
    Cis,
    Trans,
    Either,
    Unspecified,
}

impl Default for DoubleBondConfig {
    fn default() -> Self {
        Self::Unspecified
    }
}

/// 轴手性（联苯阻转异构 / 累积二烯）构型约束
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AxialConfig {
    Ra,
    Sa,
    Unspecified,
}

impl Default for AxialConfig {
    fn default() -> Self {
        Self::Unspecified
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChiralCenterConstraint {
    pub atom_id: u32,
    #[serde(default)]
    pub parity: TetrahedralParity,
    /// 按参考顺序记录的邻接原子 ID（通常 3–4 个，含隐式氢时可为 3 个）
    #[serde(default)]
    pub neighbor_ids: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DoubleBondStereoConstraint {
    pub bond_id: u32,
    #[serde(default)]
    pub config: DoubleBondConfig,
    pub ref_from: u32,
    pub ref_to: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AxialStereoConstraint {
    pub axis_atoms: [u32; 2],
    #[serde(default)]
    pub config: AxialConfig,
}

/// 独立立体化学层：与 BE-matrix 电子守恒层完全解耦
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StereoLayer {
    #[serde(default)]
    pub chiral_centers: Vec<ChiralCenterConstraint>,
    #[serde(default)]
    pub double_bonds: Vec<DoubleBondStereoConstraint>,
    #[serde(default)]
    pub axial_centers: Vec<AxialStereoConstraint>,
}

impl StereoLayer {
    pub fn is_empty(&self) -> bool {
        self.chiral_centers.is_empty()
            && self.double_bonds.is_empty()
            && self.axial_centers.is_empty()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum StereoTransitionKind {
    Retained,
    Inverted,
    Racemized,
    DoubleBondCleared,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StereoTransitionEvent {
    pub target_id: u32,
    pub kind: StereoTransitionKind,
    pub detail: String,
}

fn flip_bond_stereo(s: BondStereo) -> BondStereo {
    match s {
        BondStereo::Wedge => BondStereo::Dash,
        BondStereo::Dash => BondStereo::Wedge,
        other => other,
    }
}

/// 在 BE-matrix 弯箭头电子结算完成后，显式执行立体化学继承、Walden 翻转或外消旋化校验
pub fn reconcile_stereo_after_reaction(
    product: &mut ChemGraph,
    broken_pairs: &[(u32, u32)],
    formed_pairs: &[(u32, u32)],
) -> Vec<StereoTransitionEvent> {
    let mut events = Vec::new();

    // 1. 校验四面体手性中心
    for center in &mut product.stereo.chiral_centers {
        let cid = center.atom_id;

        let broken_neighbors: Vec<u32> = broken_pairs
            .iter()
            .filter_map(|&(u, v)| {
                if u == cid {
                    Some(v)
                } else if v == cid {
                    Some(u)
                } else {
                    None
                }
            })
            .collect();

        let formed_neighbors: Vec<u32> = formed_pairs
            .iter()
            .filter_map(|&(u, v)| {
                if u == cid {
                    Some(v)
                } else if v == cid {
                    Some(u)
                } else {
                    None
                }
            })
            .collect();

        if broken_neighbors.is_empty() && formed_neighbors.is_empty() {
            events.push(StereoTransitionEvent {
                target_id: cid,
                kind: StereoTransitionKind::Retained,
                detail: format!("手性中心 #{} 未参与断键/成键，构型保持 ({:?})", cid, center.parity),
            });
            continue;
        }

        if broken_neighbors.len() == 1 && formed_neighbors.len() == 1 {
            // 协同单步背面取代（SN2）：执行 Walden 构型翻转
            let old_parity = center.parity;
            center.parity = old_parity.invert();
            let leaving = broken_neighbors[0];
            let incoming = formed_neighbors[0];
            if let Some(slot) = center.neighbor_ids.iter_mut().find(|id| **id == leaving) {
                *slot = incoming;
            }
            for bond in &mut product.bonds {
                if (bond.from == cid || bond.to == cid)
                    && matches!(bond.stereo, BondStereo::Wedge | BondStereo::Dash)
                {
                    bond.stereo = flip_bond_stereo(bond.stereo);
                }
            }
            events.push(StereoTransitionEvent {
                target_id: cid,
                kind: StereoTransitionKind::Inverted,
                detail: format!(
                    "手性中心 #{} 发生协同取代（断 #{} / 成 #{}），Walden 构型翻转：{:?} → {:?}",
                    cid, leaving, incoming, old_parity, center.parity
                ),
            });
        } else if !broken_neighbors.is_empty() && formed_neighbors.is_empty() {
            // 仅断键未协同成键（如 SN1 碳正离子 / 自由基平面化）：外消旋化并清除无效楔形键
            center.parity = TetrahedralParity::Racemic;
            center
                .neighbor_ids
                .retain(|id| !broken_neighbors.contains(id));
            for bond in &mut product.bonds {
                if bond.from == cid || bond.to == cid {
                    bond.stereo = BondStereo::None;
                }
            }
            events.push(StereoTransitionEvent {
                target_id: cid,
                kind: StereoTransitionKind::Racemized,
                detail: format!("手性中心 #{} 离去后平面化，立体构型外消旋化 (Racemic)", cid),
            });
        }
    }

    // 2. 校验双键顺反约束：若双键已断裂或降为单键，则移除对应约束
    let mut kept_db = Vec::with_capacity(product.stereo.double_bonds.len());
    for db in product.stereo.double_bonds.drain(..) {
        let still_double = product
            .bonds
            .iter()
            .any(|b| b.id == db.bond_id && b.order == 2);
        if still_double {
            kept_db.push(db);
        } else {
            events.push(StereoTransitionEvent {
                target_id: db.bond_id,
                kind: StereoTransitionKind::DoubleBondCleared,
                detail: format!("双键 #{} 已加成或断裂，清除 E/Z 立体约束", db.bond_id),
            });
        }
    }
    product.stereo.double_bonds = kept_db;

    events
}
