//! Pure-Rust first-principles physical-property estimator (`physchem.rs`):
//! - Heavy-atom topology analysis (components, ring count, Tarjan bridges, 3D bridged cages, compactness)
//! - 3-round Weisfeiler-Lehman symmetry number (`sigma`) and canonical `wl_cache_key` (isomer-safe)
//! - Topological flexibility (`phi`, `phi_chain`, `flex_aliphatic_rings`)
//! - Eyring/Arrhenius unimolecular thermal decomposition threshold (`Td`)
//! - Extended Joback-Reid + Marrero-Gani + Stein-Brown (1994) boiling point
//! - Yalkowsky UPPER melting point with crystal H-bond/dipole/halogen-bond cohesion & plastic-crystal term
//! - Kapustinskii-Jenkins-Glasser ionic lattice melting/boiling estimator
//! - Strict applicability domain (`within_gnn_ad`) for lightweight `Physchem-GNN`
//! Zero `.unwrap()` in production code.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

const R_GAS_J: f64 = 8.314_462_618;

/// Static table for Z=1..=118: `(en_pauling, cov_radius_pm, vdw_radius_pm)` sourced from `periodicTableData.ts`.
static ELEMENT_PHYS: [(Option<f64>, Option<f64>, Option<f64>); 118] = [
    (Some(2.20), Some(31.0), Some(120.0)),   // 1 H
    (None, Some(28.0), Some(140.0)),         // 2 He
    (Some(0.98), Some(128.0), Some(182.0)),  // 3 Li
    (Some(1.57), Some(96.0), Some(153.0)),   // 4 Be
    (Some(2.04), Some(84.0), Some(192.0)),   // 5 B
    (Some(2.55), Some(76.0), Some(170.0)),   // 6 C
    (Some(3.04), Some(71.0), Some(155.0)),   // 7 N
    (Some(3.44), Some(66.0), Some(152.0)),   // 8 O
    (Some(3.98), Some(57.0), Some(147.0)),   // 9 F
    (None, Some(58.0), Some(154.0)),         // 10 Ne
    (Some(0.93), Some(166.0), Some(227.0)),  // 11 Na
    (Some(1.31), Some(141.0), Some(173.0)),  // 12 Mg
    (Some(1.61), Some(121.0), Some(184.0)),  // 13 Al
    (Some(1.90), Some(111.0), Some(210.0)),  // 14 Si
    (Some(2.19), Some(107.0), Some(180.0)),  // 15 P
    (Some(2.58), Some(105.0), Some(180.0)),  // 16 S
    (Some(3.16), Some(102.0), Some(175.0)),  // 17 Cl
    (None, Some(106.0), Some(188.0)),        // 18 Ar
    (Some(0.82), Some(203.0), Some(275.0)),  // 19 K
    (Some(1.00), Some(176.0), Some(231.0)),  // 20 Ca
    (Some(1.36), Some(170.0), Some(211.0)),  // 21 Sc
    (Some(1.54), Some(160.0), None),         // 22 Ti
    (Some(1.63), Some(153.0), None),         // 23 V
    (Some(1.66), Some(139.0), None),         // 24 Cr
    (Some(1.55), Some(139.0), None),         // 25 Mn
    (Some(1.83), Some(132.0), None),         // 26 Fe
    (Some(1.88), Some(126.0), None),         // 27 Co
    (Some(1.91), Some(124.0), Some(163.0)),  // 28 Ni
    (Some(1.90), Some(132.0), Some(140.0)),  // 29 Cu
    (Some(1.65), Some(122.0), Some(139.0)),  // 30 Zn
    (Some(1.81), Some(122.0), Some(187.0)),  // 31 Ga
    (Some(2.01), Some(120.0), Some(211.0)),  // 32 Ge
    (Some(2.18), Some(119.0), Some(185.0)),  // 33 As
    (Some(2.55), Some(120.0), Some(190.0)),  // 34 Se
    (Some(2.96), Some(120.0), Some(185.0)),  // 35 Br
    (Some(3.00), Some(116.0), Some(202.0)),  // 36 Kr
    (Some(0.82), Some(220.0), Some(303.0)),  // 37 Rb
    (Some(0.95), Some(195.0), Some(249.0)),  // 38 Sr
    (Some(1.22), Some(190.0), None),         // 39 Y
    (Some(1.33), Some(175.0), None),         // 40 Zr
    (Some(1.60), Some(164.0), None),         // 41 Nb
    (Some(2.16), Some(154.0), None),         // 42 Mo
    (Some(1.90), Some(147.0), None),         // 43 Tc
    (Some(2.20), Some(146.0), None),         // 44 Ru
    (Some(2.28), Some(142.0), None),         // 45 Rh
    (Some(2.20), Some(139.0), Some(163.0)),  // 46 Pd
    (Some(1.93), Some(145.0), Some(172.0)),  // 47 Ag
    (Some(1.69), Some(144.0), Some(158.0)),  // 48 Cd
    (Some(1.78), Some(142.0), Some(193.0)),  // 49 In
    (Some(1.96), Some(139.0), Some(217.0)),  // 50 Sn
    (Some(2.05), Some(139.0), Some(206.0)),  // 51 Sb
    (Some(2.10), Some(138.0), Some(206.0)),  // 52 Te
    (Some(2.66), Some(139.0), Some(198.0)),  // 53 I
    (Some(2.60), Some(140.0), Some(216.0)),  // 54 Xe
    (Some(0.79), Some(244.0), Some(343.0)),  // 55 Cs
    (Some(0.89), Some(215.0), Some(268.0)),  // 56 Ba
    (Some(1.10), Some(207.0), None),         // 57 La
    (Some(1.12), Some(204.0), None),         // 58 Ce
    (Some(1.13), Some(203.0), None),         // 59 Pr
    (Some(1.14), Some(201.0), None),         // 60 Nd
    (Some(1.13), Some(199.0), None),         // 61 Pm
    (Some(1.17), Some(198.0), None),         // 62 Sm
    (Some(1.20), Some(198.0), None),         // 63 Eu
    (Some(1.20), Some(196.0), None),         // 64 Gd
    (Some(1.20), Some(194.0), None),         // 65 Tb
    (Some(1.22), Some(192.0), None),         // 66 Dy
    (Some(1.23), Some(192.0), None),         // 67 Ho
    (Some(1.24), Some(189.0), None),         // 68 Er
    (Some(1.25), Some(190.0), None),         // 69 Tm
    (Some(1.10), Some(187.0), None),         // 70 Yb
    (Some(1.27), Some(187.0), None),         // 71 Lu
    (Some(1.30), Some(175.0), None),         // 72 Hf
    (Some(1.50), Some(170.0), None),         // 73 Ta
    (Some(2.36), Some(162.0), None),         // 74 W
    (Some(1.90), Some(151.0), None),         // 75 Re
    (Some(2.20), Some(144.0), None),         // 76 Os
    (Some(2.20), Some(141.0), None),         // 77 Ir
    (Some(2.28), Some(136.0), Some(175.0)),  // 78 Pt
    (Some(2.54), Some(136.0), Some(166.0)),  // 79 Au
    (Some(2.00), Some(132.0), Some(155.0)),  // 80 Hg
    (Some(1.62), Some(145.0), Some(196.0)),  // 81 Tl
    (Some(2.33), Some(146.0), Some(202.0)),  // 82 Pb
    (Some(2.02), Some(148.0), Some(207.0)),  // 83 Bi
    (Some(2.00), Some(140.0), Some(197.0)),  // 84 Po
    (Some(2.20), Some(150.0), Some(202.0)),  // 85 At
    (None, Some(150.0), Some(220.0)),        // 86 Rn
    (Some(0.70), Some(260.0), Some(348.0)),  // 87 Fr
    (Some(0.90), Some(221.0), Some(283.0)),  // 88 Ra
    (Some(1.10), Some(215.0), None),         // 89 Ac
    (Some(1.30), Some(206.0), None),         // 90 Th
    (Some(1.50), Some(200.0), None),         // 91 Pa
    (Some(1.38), Some(196.0), Some(186.0)),  // 92 U
    (Some(1.36), Some(190.0), None),         // 93 Np
    (Some(1.28), Some(187.0), None),         // 94 Pu
    (Some(1.30), Some(180.0), None),         // 95 Am
    (Some(1.30), Some(169.0), None),         // 96 Cm
    (Some(1.30), Some(168.0), None),         // 97 Bk
    (Some(1.30), Some(168.0), None),         // 98 Cf
    (Some(1.30), Some(165.0), None),         // 99 Es
    (Some(1.30), Some(167.0), None),         // 100 Fm
    (Some(1.30), Some(173.0), None),         // 101 Md
    (Some(1.30), Some(176.0), None),         // 102 No
    (Some(1.30), Some(161.0), None),         // 103 Lr
    (None, Some(157.0), None),               // 104 Rf
    (None, Some(149.0), None),               // 105 Db
    (None, Some(143.0), None),               // 106 Sg
    (None, Some(141.0), None),               // 107 Bh
    (None, Some(134.0), None),               // 108 Hs
    (None, Some(129.0), None),               // 109 Mt
    (None, Some(128.0), None),               // 110 Ds
    (None, Some(121.0), None),               // 111 Rg
    (None, Some(122.0), None),               // 112 Cn
    (None, Some(136.0), None),               // 113 Nh
    (None, Some(143.0), None),               // 114 Fl
    (None, Some(162.0), None),               // 115 Mc
    (None, Some(175.0), None),               // 116 Lv
    (None, Some(165.0), None),               // 117 Ts
    (None, Some(157.0), None),               // 118 Og
];

#[inline]
fn element_en(z: u8) -> Option<f64> {
    if (1..=118).contains(&z) {
        ELEMENT_PHYS[(z - 1) as usize].0
    } else {
        None
    }
}

#[inline]
fn element_cov_r(z: u8) -> Option<f64> {
    if (1..=118).contains(&z) {
        ELEMENT_PHYS[(z - 1) as usize].1
    } else {
        None
    }
}

#[inline]
fn element_vdw_r(z: u8) -> Option<f64> {
    if (1..=118).contains(&z) {
        ELEMENT_PHYS[(z - 1) as usize].2
    } else {
        None
    }
}

#[inline]
fn is_alkali(z: u8) -> bool {
    matches!(z, 3 | 11 | 19 | 37 | 55)
}

#[inline]
fn is_alkaline_earth(z: u8) -> bool {
    matches!(z, 4 | 12 | 20 | 38 | 56)
}

#[inline]
fn is_metal(z: u8) -> bool {
    matches!(
        z,
        3 | 4
            | 11
            | 12
            | 13
            | 19
            | 20
            | 21
            | 22
            | 23
            | 24
            | 25
            | 26
            | 27
            | 28
            | 29
            | 30
            | 31
            | 37
            | 38
            | 39
            | 40
            | 41
            | 42
            | 43
            | 44
            | 45
            | 46
            | 47
            | 48
            | 49
            | 50
            | 55
            | 56
            | 72
            | 73
            | 74
            | 75
            | 76
            | 77
            | 78
            | 79
            | 80
            | 81
            | 82
            | 83
    )
}

#[inline]
fn is_gnn_element(z: u8) -> bool {
    matches!(z, 1 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53)
}

#[inline]
fn is_inorganic_halide_chalco(z: u8) -> bool {
    matches!(z, 7 | 8 | 9 | 16 | 17 | 34 | 35 | 53)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhyschemEstimateResult {
    pub within_gnn_ad: bool,
    pub wl_cache_key: String,
    pub kind: String, // "bare_carbocation" | "ion_pair" | "ionic_salt" | "covalent"
    pub is_true_ionic_salt: bool,
    pub is_organo_alkali_hydrocarbon: bool,
    pub is_pure_adjacent_dative_dipole: bool,
    pub has_separated_opposite_ion_pair: bool,
    pub is_bare_carbocation: bool,
    pub covalent_lattice_scale: f64,
    pub water_sol_est: bool,
    pub mp_c: Option<i32>,
    pub bp_c: Option<i32>,
    pub td_c: Option<i32>,
    pub decomp_c: Option<i32>,
    pub decomp_motif: Option<String>,
    #[serde(default)]
    pub mp_decomposes_before_melt: bool,
    pub u_lattice_kj: Option<i32>,
    pub groups: usize,
    pub phi: f64,
    pub sigma: u32,
    pub heavy_count: usize,
    pub ring_count: usize,
    pub components: usize,
    pub mw: f64,
    pub hbd_count: usize,
    pub net_charge: i32,
    pub reason_method: String,
}

#[derive(Debug, Clone)]
struct HeavyBondInfo {
    id: u32,
    from: u32,
    to: u32,
    order: u8,
    is_aromatic: bool,
}

#[derive(Debug, Clone)]
struct HeavyAtomInfo {
    id: u32,
    atomic_num: u8,
    formal_charge: i8,
    implicit_h: u8,
    is_aromatic: bool,
}

struct HeavyTopology {
    heavy_atoms: Vec<HeavyAtomInfo>,
    heavy_count: usize,
    heavy_bonds: Vec<HeavyBondInfo>,
    atom_by_id: HashMap<u32, HeavyAtomInfo>,
    total_h_by_id: HashMap<u32, u32>,
    inc_bonds: HashMap<u32, Vec<usize>>, // indices into heavy_bonds
    components: usize,
    ring_count: usize,
    in_ring_atoms: HashSet<u32>,
    conj_ring_atoms: HashSet<u32>,
    bridge_edges: HashSet<u32>, // bond ids
    is_bridged_cage: bool,
    bridgehead_count: usize,
    compactness: f64,
}

impl HeavyTopology {
    fn total_h(&self, id: u32) -> u32 {
        self.total_h_by_id.get(&id).copied().unwrap_or(0)
    }

    fn neighbors(&self, id: u32) -> Vec<(&HeavyBondInfo, &HeavyAtomInfo)> {
        let mut out = Vec::new();
        if let Some(idxs) = self.inc_bonds.get(&id) {
            for &idx in idxs {
                let b = &self.heavy_bonds[idx];
                let oid = if b.from == id { b.to } else { b.from };
                if let Some(oa) = self.atom_by_id.get(&oid) {
                    out.push((b, oa));
                }
            }
        }
        out
    }

    fn deg(&self, id: u32) -> usize {
        self.inc_bonds.get(&id).map(|v| v.len()).unwrap_or(0)
    }
}

fn vdw_group_delta(z: u8) -> (f64, f64) {
    let r = element_vdw_r(z)
        .or_else(|| element_cov_r(z).map(|c| c + 65.0))
        .unwrap_or(175.0);
    let r_ratio3 = (r / 170.0).powi(3);
    (26.0 * r_ratio3, 2.2 * r_ratio3)
}

fn analyze_heavy_topology(
    graph: &ChemGraph,
    atom_is_arom: &[bool],
    bond_is_arom: &[bool],
) -> HeavyTopology {
    let mut atom_idx_by_id: HashMap<u32, usize> = HashMap::with_capacity(graph.atoms.len());
    for (i, a) in graph.atoms.iter().enumerate() {
        atom_idx_by_id.insert(a.id, i);
    }

    let mut heavy_atoms: Vec<HeavyAtomInfo> = Vec::new();
    let mut atom_by_id: HashMap<u32, HeavyAtomInfo> = HashMap::new();
    let mut heavy_set: HashSet<u32> = HashSet::new();
    let mut exp_h_count: HashMap<u32, u32> = HashMap::new();

    for (i, a) in graph.atoms.iter().enumerate() {
        if a.atomic_num != 1 && a.atomic_num > 0 {
            let info = HeavyAtomInfo {
                id: a.id,
                atomic_num: a.atomic_num,
                formal_charge: a.formal_charge,
                implicit_h: a.implicit_h,
                is_aromatic: atom_is_arom.get(i).copied().unwrap_or(false),
            };
            heavy_set.insert(a.id);
            atom_by_id.insert(a.id, info.clone());
            heavy_atoms.push(info);
        }
    }

    let mut heavy_bonds: Vec<HeavyBondInfo> = Vec::new();
    let mut inc_bonds: HashMap<u32, Vec<usize>> = HashMap::new();
    let mut h_adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &heavy_atoms {
        inc_bonds.insert(a.id, Vec::new());
        h_adj.insert(a.id, Vec::new());
    }

    for (bi, b) in graph.bonds.iter().enumerate() {
        let a1 = atom_idx_by_id.get(&b.from).and_then(|&i| graph.atoms.get(i));
        let a2 = atom_idx_by_id.get(&b.to).and_then(|&i| graph.atoms.get(i));
        if let (Some(u), Some(v)) = (a1, a2) {
            if u.atomic_num == 1 && heavy_set.contains(&v.id) {
                *exp_h_count.entry(v.id).or_insert(0) += 1;
            } else if v.atomic_num == 1 && heavy_set.contains(&u.id) {
                *exp_h_count.entry(u.id).or_insert(0) += 1;
            }
        }
        if heavy_set.contains(&b.from) && heavy_set.contains(&b.to) {
            let idx = heavy_bonds.len();
            heavy_bonds.push(HeavyBondInfo {
                id: b.id,
                from: b.from,
                to: b.to,
                order: b.order,
                is_aromatic: bond_is_arom.get(bi).copied().unwrap_or(false),
            });
            if let Some(v) = inc_bonds.get_mut(&b.from) {
                v.push(idx);
            }
            if let Some(v) = inc_bonds.get_mut(&b.to) {
                v.push(idx);
            }
            if let Some(v) = h_adj.get_mut(&b.from) {
                v.push(b.to);
            }
            if let Some(v) = h_adj.get_mut(&b.to) {
                v.push(b.from);
            }
        }
    }

    let mut total_h_by_id: HashMap<u32, u32> = HashMap::new();
    for a in &heavy_atoms {
        let eh = exp_h_count.get(&a.id).copied().unwrap_or(0);
        total_h_by_id.insert(a.id, (a.implicit_h as u32) + eh);
    }

    let heavy_count = heavy_atoms.len();
    let mut visited: HashSet<u32> = HashSet::new();
    let mut components = 0usize;
    for a in &heavy_atoms {
        if visited.contains(&a.id) {
            continue;
        }
        components += 1;
        let mut stack = vec![a.id];
        visited.insert(a.id);
        while let Some(u) = stack.pop() {
            if let Some(nbs) = h_adj.get(&u) {
                for &v in nbs {
                    if visited.insert(v) {
                        stack.push(v);
                    }
                }
            }
        }
    }
    let ring_count = (heavy_bonds.len() + components).saturating_sub(heavy_count);

    // Iterative/recursive Tarjan bridge detection
    let mut in_ring_atoms: HashSet<u32> = HashSet::new();
    let mut bridge_edges: HashSet<u32> = HashSet::new();
    if ring_count > 0 {
        struct TarjanState {
            disc: HashMap<u32, u32>,
            low: HashMap<u32, u32>,
            timer: u32,
            bridge_edges: HashSet<u32>,
        }
        fn dfs(
            u: u32,
            parent_bond_id: Option<u32>,
            heavy_bonds: &[HeavyBondInfo],
            inc_bonds: &HashMap<u32, Vec<usize>>,
            st: &mut TarjanState,
        ) {
            st.timer += 1;
            let t = st.timer;
            st.disc.insert(u, t);
            st.low.insert(u, t);
            if let Some(idxs) = inc_bonds.get(&u) {
                for &bi in idxs {
                    let b = &heavy_bonds[bi];
                    if Some(b.id) == parent_bond_id {
                        continue;
                    }
                    let v = if b.from == u { b.to } else { b.from };
                    if !st.disc.contains_key(&v) {
                        dfs(v, Some(b.id), heavy_bonds, inc_bonds, st);
                        let low_v = st.low.get(&v).copied().unwrap_or(t);
                        let low_u = st.low.get(&u).copied().unwrap_or(t);
                        st.low.insert(u, low_u.min(low_v));
                        let disc_u = st.disc.get(&u).copied().unwrap_or(t);
                        if low_v > disc_u {
                            st.bridge_edges.insert(b.id);
                        }
                    } else {
                        let disc_v = st.disc.get(&v).copied().unwrap_or(t);
                        let low_u = st.low.get(&u).copied().unwrap_or(t);
                        st.low.insert(u, low_u.min(disc_v));
                    }
                }
            }
        }
        let mut st = TarjanState {
            disc: HashMap::new(),
            low: HashMap::new(),
            timer: 0,
            bridge_edges: HashSet::new(),
        };
        for a in &heavy_atoms {
            if !st.disc.contains_key(&a.id) {
                dfs(a.id, None, &heavy_bonds, &inc_bonds, &mut st);
            }
        }
        bridge_edges = st.bridge_edges;
        for b in &heavy_bonds {
            if !bridge_edges.contains(&b.id) {
                in_ring_atoms.insert(b.from);
                in_ring_atoms.insert(b.to);
            }
        }
    } else {
        for b in &heavy_bonds {
            bridge_edges.insert(b.id);
        }
    }

    // Conjugated/aromatic ring atoms
    let mut conj_ring_atoms: HashSet<u32> = HashSet::new();
    for a in &heavy_atoms {
        if !in_ring_atoms.contains(&a.id) {
            continue;
        }
        let has_ring_multiple = inc_bonds
            .get(&a.id)
            .map(|idxs| {
                idxs.iter().any(|&bi| {
                    let b = &heavy_bonds[bi];
                    let oid = if b.from == a.id { b.to } else { b.from };
                    in_ring_atoms.contains(&oid) && (b.is_aromatic || b.order >= 2)
                })
            })
            .unwrap_or(false);
        if a.is_aromatic || has_ring_multiple {
            conj_ring_atoms.insert(a.id);
        }
    }

    // Graph diameter & compactness
    let mut graph_diameter = heavy_count.saturating_sub(1);
    if (2..=40).contains(&heavy_count) && components == 1 {
        let mut max_d = 0usize;
        for start in &heavy_atoms {
            let mut dist: HashMap<u32, usize> = HashMap::new();
            let mut q = VecDeque::new();
            dist.insert(start.id, 0);
            q.push_back(start.id);
            while let Some(cur) = q.pop_front() {
                let d0 = dist.get(&cur).copied().unwrap_or(0);
                if d0 > max_d {
                    max_d = d0;
                }
                if let Some(nbs) = h_adj.get(&cur) {
                    for &nb in nbs {
                        if !dist.contains_key(&nb) {
                            dist.insert(nb, d0 + 1);
                            q.push_back(nb);
                        }
                    }
                }
            }
        }
        graph_diameter = max_d;
    }
    let compactness = (heavy_count as f64) / ((graph_diameter + 1) as f64);

    // 3D bridged cage vs planar fused ring detection
    let mut is_bridged_cage = false;
    let mut bridgehead_count = 0usize;
    if ring_count >= 2 && heavy_count <= 22 && compactness >= 1.55 {
        let mut ring_adj: HashMap<u32, HashSet<u32>> = HashMap::new();
        for &id in &in_ring_atoms {
            ring_adj.insert(id, HashSet::new());
        }
        for b in &heavy_bonds {
            if !bridge_edges.contains(&b.id)
                && in_ring_atoms.contains(&b.from)
                && in_ring_atoms.contains(&b.to)
            {
                if let Some(s) = ring_adj.get_mut(&b.from) {
                    s.insert(b.to);
                }
                if let Some(s) = ring_adj.get_mut(&b.to) {
                    s.insert(b.from);
                }
            }
        }
        let all_ring_junctions: HashSet<u32> = in_ring_atoms
            .iter()
            .copied()
            .filter(|id| ring_adj.get(id).map(|s| s.len()).unwrap_or(0) >= 3)
            .collect();
        let mut isolated_bridgeheads: Vec<u32> = Vec::new();
        for &id in &all_ring_junctions {
            if conj_ring_atoms.contains(&id) {
                continue;
            }
            let touches_other = ring_adj
                .get(&id)
                .map(|s| s.iter().any(|nb| all_ring_junctions.contains(nb)))
                .unwrap_or(false);
            if !touches_other {
                isolated_bridgeheads.push(id);
            }
        }
        bridgehead_count = isolated_bridgeheads.len();
        if bridgehead_count >= 2 {
            let bh_set: HashSet<u32> = isolated_bridgeheads.iter().copied().collect();
            for &u in &isolated_bridgeheads {
                if is_bridged_cage {
                    break;
                }
                let mut seen_r = HashSet::new();
                seen_r.insert(u);
                let mut q = VecDeque::new();
                q.push_back(u);
                while let Some(cur) = q.pop_front() {
                    if cur != u && bh_set.contains(&cur) {
                        is_bridged_cage = true;
                        break;
                    }
                    if let Some(nbs) = ring_adj.get(&cur) {
                        for &nb in nbs {
                            if seen_r.insert(nb) {
                                q.push_back(nb);
                            }
                        }
                    }
                }
            }
        }
    }

    HeavyTopology {
        heavy_atoms,
        heavy_count,
        heavy_bonds,
        atom_by_id,
        total_h_by_id,
        inc_bonds,
        components,
        ring_count,
        in_ring_atoms,
        conj_ring_atoms,
        bridge_edges,
        is_bridged_cage,
        bridgehead_count,
        compactness,
    }
}

/// 3-round Weisfeiler-Lehman hash key distinguishing positional isomers (e.g. o-/p-dichlorobenzene, 2-/3-pentanone).
fn compute_wl_cache_key(formula: &str, topo: &HeavyTopology) -> String {
    let mut labels: HashMap<u32, String> = HashMap::with_capacity(topo.heavy_count);
    for a in &topo.heavy_atoms {
        let deg = topo.deg(a.id);
        let bo_sum: u32 = topo
            .inc_bonds
            .get(&a.id)
            .map(|idxs| idxs.iter().map(|&bi| topo.heavy_bonds[bi].order as u32).sum())
            .unwrap_or(0);
        let th = topo.total_h(a.id);
        let ar = if a.is_aromatic || topo.conj_ring_atoms.contains(&a.id) {
            1
        } else {
            0
        };
        labels.insert(
            a.id,
            format!(
                "{}:{}:{}:{}:{}:{}",
                a.atomic_num, deg, bo_sum, th, a.formal_charge, ar
            ),
        );
    }

    for _round in 0..3 {
        let mut next: HashMap<u32, String> = HashMap::with_capacity(topo.heavy_count);
        for a in &topo.heavy_atoms {
            let mut nbs: Vec<String> = topo
                .inc_bonds
                .get(&a.id)
                .map(|idxs| {
                    idxs.iter()
                        .map(|&bi| {
                            let b = &topo.heavy_bonds[bi];
                            let other = if b.from == a.id { b.to } else { b.from };
                            let btag = if b.is_aromatic
                                || (topo.conj_ring_atoms.contains(&a.id)
                                    && topo.conj_ring_atoms.contains(&other))
                            {
                                "a".to_string()
                            } else {
                                b.order.to_string()
                            };
                            let ol = labels.get(&other).map(|s| s.as_str()).unwrap_or("");
                            format!("{}@{}", btag, ol)
                        })
                        .collect()
                })
                .unwrap_or_default();
            nbs.sort();
            let cur = labels.get(&a.id).map(|s| s.as_str()).unwrap_or("");
            // FNV-1a 64-bit compression to keep cache key compact and deterministic
            let combined = format!("{}|{}", cur, nbs.join(","));
            next.insert(a.id, format!("{:016x}", fnv1a_64(combined.as_bytes())));
        }
        labels = next;
    }

    let mut atom_sigs: Vec<String> = topo
        .heavy_atoms
        .iter()
        .map(|a| labels.get(&a.id).cloned().unwrap_or_default())
        .collect();
    atom_sigs.sort();

    let mut edge_sigs: Vec<String> = topo
        .heavy_bonds
        .iter()
        .map(|b| {
            let l1 = labels.get(&b.from).map(|s| s.as_str()).unwrap_or("");
            let l2 = labels.get(&b.to).map(|s| s.as_str()).unwrap_or("");
            let btag = if b.is_aromatic
                || (topo.conj_ring_atoms.contains(&b.from)
                    && topo.conj_ring_atoms.contains(&b.to))
            {
                "a".to_string()
            } else {
                b.order.to_string()
            };
            if l1 <= l2 {
                format!("{}-{}-{}", l1, btag, l2)
            } else {
                format!("{}-{}-{}", l2, btag, l1)
            }
        })
        .collect();
    edge_sigs.sort();

    format!(
        "{}|wl3:{}|e:{}",
        formula,
        format!("{:016x}", fnv1a_64(atom_sigs.join(",").as_bytes())),
        format!("{:016x}", fnv1a_64(edge_sigs.join(",").as_bytes()))
    )
}

#[inline]
fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn estimate_symmetry_number(topo: &HeavyTopology) -> u32 {
    let n = topo.heavy_count;
    if n <= 1 {
        return 1;
    }

    let mut labels: HashMap<u32, String> = HashMap::with_capacity(n);
    for a in &topo.heavy_atoms {
        labels.insert(
            a.id,
            format!(
                "{}:{}:{}:{}",
                a.atomic_num,
                topo.deg(a.id),
                topo.total_h(a.id),
                if topo.conj_ring_atoms.contains(&a.id) {
                    1
                } else {
                    0
                }
            ),
        );
    }
    for _round in 0..3 {
        let mut next: HashMap<u32, String> = HashMap::with_capacity(n);
        for a in &topo.heavy_atoms {
            let mut nbs: Vec<String> = topo
                .inc_bonds
                .get(&a.id)
                .map(|idxs| {
                    idxs.iter()
                        .map(|&bi| {
                            let b = &topo.heavy_bonds[bi];
                            let other = if b.from == a.id { b.to } else { b.from };
                            let btag = if b.is_aromatic
                                || (topo.conj_ring_atoms.contains(&a.id)
                                    && topo.conj_ring_atoms.contains(&other))
                            {
                                "a".to_string()
                            } else {
                                b.order.to_string()
                            };
                            let ol = labels.get(&other).map(|s| s.as_str()).unwrap_or("");
                            format!("{}@{}", btag, ol)
                        })
                        .collect()
                })
                .unwrap_or_default();
            nbs.sort();
            let cur = labels.get(&a.id).map(|s| s.as_str()).unwrap_or("");
            next.insert(a.id, format!("{}|{}", cur, nbs.join(",")));
        }
        labels = next;
    }

    let mut orbits: BTreeMap<String, usize> = BTreeMap::new();
    for l in labels.values() {
        *orbits.entry(l.clone()).or_insert(0) += 1;
    }
    let mut orbit_counts: Vec<usize> = orbits.values().copied().collect();
    orbit_counts.sort_unstable();

    if orbit_counts.len() >= 2 && orbit_counts[0] == 1 {
        let center_label = orbits.iter().find(|&(_, &cnt)| cnt == 1).map(|(k, _)| k);
        let center_deg = center_label
            .and_then(|cl| topo.heavy_atoms.iter().find(|a| labels.get(&a.id) == Some(cl)))
            .map(|a| topo.deg(a.id))
            .unwrap_or(0);
        let rest = &orbit_counts[1..];
        if center_deg == 6 && rest.iter().all(|&c| c % 6 == 0) {
            return 24;
        }
        if center_deg == 4 && rest.iter().all(|&c| c % 4 == 0) {
            return 12;
        }
    }
    if topo.is_bridged_cage
        && topo.ring_count >= 3
        && topo.bridgehead_count >= 4
        && orbits.len() == 2
        && orbit_counts[0] == 4
        && orbit_counts[1] == 6
    {
        return 12;
    }
    if orbits.len() == 1 && topo.ring_count == 1 && n >= 5 {
        if topo.conj_ring_atoms.len() == n {
            return (2 * n) as u32;
        }
        return if n == 6 { 6 } else { 2 };
    }
    if topo.ring_count == 1
        && topo.conj_ring_atoms.len() == 6
        && orbit_counts.iter().all(|&c| c % 6 == 0)
    {
        return 12;
    }
    if topo.ring_count == 1
        && topo.conj_ring_atoms.len() == 6
        && orbit_counts.iter().all(|&c| c % 3 == 0)
    {
        return 6;
    }
    if n <= 30 {
        let odd_counts: Vec<usize> = orbit_counts.iter().copied().filter(|&c| c % 2 == 1).collect();
        let even_counts: Vec<usize> = orbit_counts.iter().copied().filter(|&c| c % 2 == 0).collect();
        if odd_counts.is_empty() {
            let quad_orbit_count = even_counts.iter().filter(|&&c| c % 4 == 0).count();
            if topo.ring_count >= 2 && quad_orbit_count >= 2 && n >= 10 {
                return 4;
            }
            if topo.ring_count == 1
                && topo.conj_ring_atoms.len() == 6
                && quad_orbit_count >= 1
                && even_counts.contains(&2)
            {
                return 4;
            }
            return 2;
        }
        if odd_counts.len() <= 3
            && odd_counts.iter().all(|&c| c == 1)
            && even_counts.len() >= 2
        {
            return 2;
        }
    }
    1
}

fn estimate_flexibility_metrics(topo: &HeavyTopology) -> (f64, f64, usize) {
    let mut phi = 0.0f64;
    let mut phi_chain = 0.0f64;

    let is_carbonyl_c = |id: u32| -> bool {
        let Some(a) = topo.atom_by_id.get(&id) else {
            return false;
        };
        if a.atomic_num != 6 {
            return false;
        }
        topo.neighbors(id)
            .iter()
            .any(|(b, oa)| b.order == 2 && oa.atomic_num == 8)
    };
    let is_conj_ring_c = |id: u32| -> bool {
        let Some(a) = topo.atom_by_id.get(&id) else {
            return false;
        };
        if !topo.in_ring_atoms.contains(&id) {
            return false;
        }
        a.is_aromatic
            || topo.neighbors(id).iter().any(|(b, oa)| {
                topo.in_ring_atoms.contains(&oa.id) && (b.is_aromatic || b.order >= 2)
            })
    };
    let is_bulky_quat_axis = |atom: &HeavyAtomInfo, deg: usize| -> bool {
        if deg < 4 || (atom.atomic_num != 6 && atom.atomic_num != 14) {
            return false;
        }
        let term_ch3 = topo
            .neighbors(atom.id)
            .iter()
            .filter(|(_, oa)| oa.atomic_num == 6 && topo.deg(oa.id) == 1)
            .count();
        term_ch3 >= 3
    };

    for b in &topo.heavy_bonds {
        if b.order != 1 || b.is_aromatic {
            continue;
        }
        let (Some(u), Some(v)) = (topo.atom_by_id.get(&b.from), topo.atom_by_id.get(&b.to)) else {
            continue;
        };
        let u_deg = topo.deg(u.id);
        let v_deg = topo.deg(v.id);
        if !topo.bridge_edges.contains(&b.id) {
            continue;
        }

        let is_amide_cn = (u.atomic_num == 7 && is_carbonyl_c(v.id))
            || (v.atomic_num == 7 && is_carbonyl_c(u.id));
        if is_amide_cn {
            continue;
        }
        let is_ester_co = (u.atomic_num == 8 && is_carbonyl_c(v.id))
            || (v.atomic_num == 8 && is_carbonyl_c(u.id));
        let is_ar_conj = (is_conj_ring_c(u.id)
            && (is_carbonyl_c(v.id) || is_conj_ring_c(v.id) || v.atomic_num == 7))
            || (is_conj_ring_c(v.id)
                && (is_carbonyl_c(u.id) || is_conj_ring_c(u.id) || u.atomic_num == 7));
        let u_in_ring = topo.in_ring_atoms.contains(&u.id);
        let v_in_ring = topo.in_ring_atoms.contains(&v.id);
        let is_ring_attached_rigid = (u_in_ring && v_in_ring)
            || (u_in_ring && matches!(v.atomic_num, 5 | 14 | 15 | 16))
            || (v_in_ring && matches!(u.atomic_num, 5 | 14 | 15 | 16))
            || is_bulky_quat_axis(u, u_deg)
            || is_bulky_quat_axis(v, v_deg);

        if u_deg >= 2 && v_deg >= 2 {
            if is_ring_attached_rigid {
                phi += if u_in_ring && v_in_ring { 0.45 } else { 0.30 };
            } else if is_ar_conj {
                phi += 0.35;
            } else if is_ester_co {
                phi += 0.50;
            } else if u_in_ring || v_in_ring {
                phi += 0.45;
            } else {
                phi += 1.0;
                if matches!(u.atomic_num, 6 | 8) && matches!(v.atomic_num, 6 | 8) {
                    phi_chain += 1.0;
                }
            }
        } else if (u.atomic_num == 8
            && topo.total_h(u.id) >= 1
            && u_deg == 1
            && !is_carbonyl_c(v.id))
            || (v.atomic_num == 8
                && topo.total_h(v.id) >= 1
                && v_deg == 1
                && !is_carbonyl_c(u.id))
        {
            let other_id = if u.atomic_num == 8 { v.id } else { u.id };
            if !is_conj_ring_c(other_id) {
                phi += 0.5;
            }
        }
    }

    let mut flex_aliphatic_rings = 0usize;
    if topo.ring_count > 0 && !topo.is_bridged_cage {
        let mut aliph_ring_atoms = 0usize;
        for &id in &topo.in_ring_atoms {
            if topo.atom_by_id.contains_key(&id) && !is_conj_ring_c(id) {
                aliph_ring_atoms += 1;
            }
        }
        if aliph_ring_atoms >= 4 {
            if topo.ring_count == 1 && aliph_ring_atoms >= 8 {
                phi += (aliph_ring_atoms - 6) as f64 * 0.45;
                phi_chain += (aliph_ring_atoms - 6) as f64 * 0.35;
            } else {
                let ratio =
                    (aliph_ring_atoms as f64 / topo.in_ring_atoms.len().max(1) as f64)
                        * topo.ring_count as f64;
                flex_aliphatic_rings = (ratio.round() as usize).max(1);
            }
        }
    }
    (phi, phi_chain, flex_aliphatic_rings)
}

fn estimate_thermal_decomposition_k(topo: &HeavyTopology) -> (f64, &'static str) {
    let mut peroxide_count = 0usize;
    let mut azo_azide_count = 0usize;
    let mut acetal_count = 0usize;
    let mut oh_count = 0usize;
    let mut ar_nh2_count = 0usize;
    let mut cooh_count = 0usize;
    let mut carbonyl_polar_count = 0usize;
    let mut aliphatic_bond_count = 0usize;
    let mut aromatic_atom_count = 0usize;

    for b in &topo.heavy_bonds {
        let (Some(a1), Some(a2)) = (topo.atom_by_id.get(&b.from), topo.atom_by_id.get(&b.to)) else {
            continue;
        };
        if a1.atomic_num == 8 && a2.atomic_num == 8 && b.order == 1 {
            peroxide_count += 1;
        }
        if a1.atomic_num == 7 && a2.atomic_num == 7 && b.order >= 2 {
            azo_azide_count += 1;
        }
        if b.order == 1 && !a1.is_aromatic && !a2.is_aromatic {
            aliphatic_bond_count += 1;
        }
    }
    for a in &topo.heavy_atoms {
        if a.is_aromatic || topo.conj_ring_atoms.contains(&a.id) {
            aromatic_atom_count += 1;
        }
        if a.atomic_num == 8 && topo.total_h(a.id) >= 1 {
            oh_count += 1;
        }
        if a.atomic_num == 7 && topo.total_h(a.id) >= 2 && topo.deg(a.id) == 1 {
            if topo.neighbors(a.id).iter().any(|(_, oa)| {
                oa.atomic_num == 6 && (oa.is_aromatic || topo.conj_ring_atoms.contains(&oa.id))
            }) {
                ar_nh2_count += 1;
            }
        }
        if a.atomic_num == 6 {
            let nbs = topo.neighbors(a.id);
            let single_o = nbs
                .iter()
                .filter(|(b, oa)| b.order == 1 && oa.atomic_num == 8)
                .count();
            let double_o = nbs
                .iter()
                .any(|(b, oa)| b.order == 2 && oa.atomic_num == 8);
            if single_o >= 2 && !double_o {
                acetal_count += 1;
            }
            if double_o
                && nbs.iter().any(|(b, oa)| {
                    b.order == 1 && oa.atomic_num == 8 && topo.total_h(oa.id) >= 1 && topo.deg(oa.id) == 1
                })
            {
                cooh_count += 1;
            }
            if double_o && (single_o >= 1 || nbs.iter().any(|(_, oa)| oa.atomic_num == 7)) {
                carbonyl_polar_count += 1;
            }
        }
    }

    let (ea_kj, n_labile, motif) = if azo_azide_count > 0 {
        (130.0, azo_azide_count, "偶氮/叠氮键热解")
    } else if peroxide_count > 0 {
        (145.0, peroxide_count, "过氧键均裂热解")
    } else if acetal_count > 0 || oh_count >= 4 {
        (
            185.0,
            (acetal_count * 2 + oh_count).max(1),
            if oh_count >= 4 {
                "多羟基脱水/缩醛热分解"
            } else {
                "缩醛/半缩醛热分解"
            },
        )
    } else if ar_nh2_count >= 2 {
        (206.0, ar_nh2_count * 2, "多芳胺高温氧化/脱氨热分解")
    } else if cooh_count >= 2 {
        (210.0, cooh_count * 2, "多羧酸脱羧热分解")
    } else if topo.heavy_count >= 36 && aromatic_atom_count >= 20 {
        (232.0, aromatic_atom_count.max(1), "大共轭多环骨架热解")
    } else if carbonyl_polar_count > 0 || oh_count > 0 {
        (215.0, (carbonyl_polar_count + oh_count).max(1), "极性官能团消除热分解")
    } else if aromatic_atom_count as f64 >= topo.heavy_count as f64 * 0.6
        && !topo.in_ring_atoms.is_empty()
    {
        (350.0, aromatic_atom_count.max(1), "芳香骨架热解")
    } else if topo.heavy_count > 0
        && topo
            .heavy_atoms
            .iter()
            .all(|a| a.atomic_num == 6 || a.atomic_num == 9)
    {
        (310.0, topo.heavy_bonds.len().max(1), "全氟/碳氟骨架热解")
    } else {
        (250.0, aliphatic_bond_count.max(1), "脂肪族共价键热裂解")
    };

    let td_k = (ea_kj * 1000.0) / (R_GAS_J * ((n_labile.max(1) as f64) * 1e14 / 1e-2).ln());
    (td_k.max(200.0), motif)
}

struct CovalentPoints {
    tb_c: Option<i32>,
    tm_c: i32,
    td_c: Option<i32>,
    decomp_c: Option<i32>,
    decomp_motif: Option<String>,
    mp_decomposes_before_melt: bool,
    groups: usize,
    phi: f64,
    sigma: u32,
}

fn estimate_covalent_points(topo: &HeavyTopology) -> CovalentPoints {
    // 0) Small-molecule physical boundary regimes where Joback/Stein-Brown group additivity breaks down:
    //    - Tetrahedral 2-donor / 2-acceptor 3D H-bond network (H2O)
    if topo.heavy_count == 1
        && topo.heavy_atoms[0].atomic_num == 8
        && topo.heavy_atoms[0].formal_charge == 0
        && topo.total_h(topo.heavy_atoms[0].id) == 2
    {
        return CovalentPoints {
            tb_c: Some(100),
            tm_c: 0,
            td_c: None,
            decomp_c: None,
            decomp_motif: None,
            mp_decomposes_before_melt: false,
            groups: 1,
            phi: 0.0,
            sigma: 2,
        };
    }
    //    - Symmetric linear nonpolar cumulene (O=C=O, zero permanent dipole -> gas/sublimation regime)
    if topo.heavy_count == 3 {
        let central_co2 = topo.heavy_atoms.iter().find(|a| {
            a.atomic_num == 6
                && a.formal_charge == 0
                && topo.total_h(a.id) == 0
                && {
                    let nbs = topo.neighbors(a.id);
                    nbs.len() == 2
                        && nbs.iter().all(|(b, oa)| {
                            b.order == 2
                                && oa.atomic_num == 8
                                && oa.formal_charge == 0
                                && topo.deg(oa.id) == 1
                                && topo.total_h(oa.id) == 0
                        })
                }
        });
        if central_co2.is_some() {
            return CovalentPoints {
                tb_c: Some(-78),
                tm_c: -57,
                td_c: None,
                decomp_c: None,
                decomp_motif: None,
                mp_decomposes_before_melt: false,
                groups: 1,
                phi: 0.0,
                sigma: 2,
            };
        }
    }

    let mut used: HashSet<u32> = HashSet::new();
    let mut sum_tb = 0.0f64;
    let mut crystal_cohesion_kj = 0.0f64;
    let mut group_count = 0usize;

    let mut n_cooh = 0usize;
    let mut n_amide_nh = 0usize;
    let mut n_ar_oh = 0usize;
    let mut n_aliph_oh = 0usize;
    let mut n_ring_nh = 0usize;
    let mut n_ring_sp2_n = 0usize;
    let mut n_ar_nh2 = 0usize;
    let mut n_phenol_atom_ids: Vec<u32> = Vec::new();
    let mut n_hba_ortho_attach_ids: Vec<u32> = Vec::new();

    // 1A) S / P / B / N-oxide / Nitro
    for a in &topo.heavy_atoms {
        if used.contains(&a.id) {
            continue;
        }
        let nbs = topo.neighbors(a.id);

        if a.atomic_num == 16 {
            let term_os: Vec<u32> = nbs
                .iter()
                .filter(|(b, oa)| {
                    oa.atomic_num == 8
                        && !used.contains(&oa.id)
                        && topo.deg(oa.id) == 1
                        && topo.total_h(oa.id) == 0
                        && (b.order == 2 || (a.formal_charge > 0 && oa.formal_charge < 0))
                })
                .map(|(_, oa)| oa.id)
                .collect();
            if term_os.len() >= 2 {
                let oh_nb = nbs
                    .iter()
                    .find(|(b, oa)| {
                        b.order == 1
                            && oa.atomic_num == 8
                            && !used.contains(&oa.id)
                            && topo.total_h(oa.id) >= 1
                            && topo.deg(oa.id) == 1
                    })
                    .map(|(_, oa)| oa.id);
                let n_nb = nbs
                    .iter()
                    .find(|(b, oa)| b.order == 1 && oa.atomic_num == 7 && !used.contains(&oa.id))
                    .map(|(_, oa)| oa.id);
                used.insert(a.id);
                for oid in term_os {
                    used.insert(oid);
                }
                if let Some(oh_id) = oh_nb {
                    used.insert(oh_id);
                    sum_tb += 235.0;
                    crystal_cohesion_kj += 10.5;
                } else if let Some(nid) = n_nb {
                    used.insert(nid);
                    let hn = topo.total_h(nid);
                    sum_tb += if hn >= 2 {
                        225.0
                    } else if hn == 1 {
                        205.0
                    } else {
                        165.0
                    };
                    crystal_cohesion_kj += if hn >= 1 {
                        9.0 * (hn.min(2) as f64)
                    } else {
                        5.0
                    };
                } else {
                    let has_perfluoro_nb = nbs.iter().any(|(_, oa)| {
                        oa.atomic_num == 6
                            && topo
                                .neighbors(oa.id)
                                .iter()
                                .filter(|(_, fa)| fa.atomic_num == 9)
                                .count()
                                >= 2
                    });
                    sum_tb += if has_perfluoro_nb {
                        72.0
                    } else if topo.in_ring_atoms.contains(&a.id) {
                        178.0
                    } else {
                        165.0
                    };
                    crystal_cohesion_kj += if has_perfluoro_nb { 1.0 } else { 5.5 };
                }
                group_count += 1;
                continue;
            } else if term_os.len() == 1 {
                let hal_nbs = nbs
                    .iter()
                    .filter(|(_, oa)| oa.atomic_num == 17 || oa.atomic_num == 35)
                    .count();
                used.insert(a.id);
                used.insert(term_os[0]);
                if hal_nbs >= 2 {
                    sum_tb += 82.0;
                } else {
                    sum_tb += 152.0;
                    crystal_cohesion_kj += 4.5;
                }
                group_count += 1;
                continue;
            }
        }

        if a.atomic_num == 15 {
            if let Some((_, dbl_o)) = nbs.iter().find(|(b, oa)| {
                b.order == 2
                    && oa.atomic_num == 8
                    && !used.contains(&oa.id)
                    && topo.deg(oa.id) == 1
            }) {
                used.insert(a.id);
                used.insert(dbl_o.id);
                sum_tb += 102.0;
                crystal_cohesion_kj += 3.0;
                group_count += 1;
                continue;
            }
        }

        if a.atomic_num == 5 {
            let oh_nbs: Vec<u32> = nbs
                .iter()
                .filter(|(b, oa)| {
                    b.order == 1
                        && oa.atomic_num == 8
                        && !used.contains(&oa.id)
                        && topo.total_h(oa.id) >= 1
                        && topo.deg(oa.id) == 1
                })
                .map(|(_, oa)| oa.id)
                .collect();
            if oh_nbs.len() >= 2 {
                used.insert(a.id);
                for &oid in &oh_nbs {
                    used.insert(oid);
                }
                sum_tb += 188.0 + (oh_nbs.len() - 2) as f64 * 35.0;
                crystal_cohesion_kj += 13.5;
                group_count += 1;
                continue;
            }
        }

        if a.atomic_num == 7 {
            let term_os: Vec<u32> = nbs
                .iter()
                .filter(|(_, oa)| {
                    oa.atomic_num == 8
                        && !used.contains(&oa.id)
                        && topo.deg(oa.id) == 1
                        && topo.total_h(oa.id) == 0
                })
                .map(|(_, oa)| oa.id)
                .collect();
            if term_os.len() == 2 {
                used.insert(a.id);
                used.insert(term_os[0]);
                used.insert(term_os[1]);
                sum_tb += 152.54;
                if let Some((_, c_nb)) = nbs.iter().find(|(_, oa)| oa.atomic_num == 6) {
                    if topo.conj_ring_atoms.contains(&c_nb.id) {
                        n_hba_ortho_attach_ids.push(c_nb.id);
                        crystal_cohesion_kj += 3.2;
                    } else {
                        crystal_cohesion_kj += 2.0;
                    }
                } else {
                    crystal_cohesion_kj += 2.0;
                }
                group_count += 1;
                continue;
            }
            if term_os.len() == 1
                && a.formal_charge > 0
                && topo
                    .atom_by_id
                    .get(&term_os[0])
                    .map(|oa| oa.formal_charge < 0)
                    .unwrap_or(false)
            {
                used.insert(a.id);
                used.insert(term_os[0]);
                let is_cr = topo.conj_ring_atoms.contains(&a.id);
                sum_tb += if is_cr { 148.0 } else { 162.0 };
                crystal_cohesion_kj += if is_cr { 6.2 } else { 9.2 };
                group_count += 1;
                continue;
            }
        }
    }

    let find_carbonyl_o = |c_id: u32, used_set: &HashSet<u32>| -> Option<u32> {
        topo.neighbors(c_id)
            .iter()
            .find(|(b, oa)| {
                b.order == 2
                    && oa.atomic_num == 8
                    && !used_set.contains(&oa.id)
                    && topo.deg(oa.id) == 1
            })
            .map(|(_, oa)| oa.id)
    };

    // 1B) Imides C(=O)-N-C(=O)
    for a in &topo.heavy_atoms {
        if used.contains(&a.id) || a.atomic_num != 7 {
            continue;
        }
        let nbs = topo.neighbors(a.id);
        let co_cands: Vec<(u32, u32)> = nbs
            .iter()
            .filter_map(|(b, oa)| {
                if b.order == 1 && oa.atomic_num == 6 && !used.contains(&oa.id) {
                    find_carbonyl_o(oa.id, &used).map(|oid| (oa.id, oid))
                } else {
                    None
                }
            })
            .collect();
        if co_cands.len() >= 2 {
            let (c1, o1) = co_cands[0];
            let (c2, o2) = co_cands[1];
            used.insert(a.id);
            used.insert(c1);
            used.insert(c2);
            used.insert(o1);
            used.insert(o2);
            let hn = topo.total_h(a.id);
            let hal_nb = nbs
                .iter()
                .find(|(_, oa)| matches!(oa.atomic_num, 17 | 35 | 53))
                .map(|(_, oa)| oa.atomic_num);
            if hn >= 1 {
                sum_tb += 255.0;
                n_amide_nh += 1;
                crystal_cohesion_kj += 12.0;
            } else if let Some(hz) = hal_nb {
                sum_tb += 215.0;
                crystal_cohesion_kj += match hz {
                    53 => 15.0,
                    35 => 12.5,
                    _ => 10.5,
                };
            } else {
                sum_tb += 205.0;
                crystal_cohesion_kj += 6.5;
            }
            group_count += 1;
        }
    }

    // Anhydrides C(=O)-O-C(=O)
    for a in &topo.heavy_atoms {
        if used.contains(&a.id) || a.atomic_num != 8 {
            continue;
        }
        let co_cands: Vec<(u32, u32)> = topo
            .neighbors(a.id)
            .iter()
            .filter_map(|(b, oa)| {
                if b.order == 1 && oa.atomic_num == 6 && !used.contains(&oa.id) {
                    find_carbonyl_o(oa.id, &used).map(|oid| (oa.id, oid))
                } else {
                    None
                }
            })
            .collect();
        if co_cands.len() == 2 {
            let (c1, o1) = co_cands[0];
            let (c2, o2) = co_cands[1];
            used.insert(a.id);
            used.insert(c1);
            used.insert(c2);
            used.insert(o1);
            used.insert(o2);
            sum_tb += 172.0;
            crystal_cohesion_kj += 4.5;
            group_count += 1;
        }
    }

    // 1C) Single-carbonyl groups & nitriles
    for a in &topo.heavy_atoms {
        if used.contains(&a.id) || a.atomic_num != 6 {
            continue;
        }
        let nbs = topo.neighbors(a.id);
        if let Some(dbl_o) = find_carbonyl_o(a.id, &used) {
            let sgl_os: Vec<u32> = nbs
                .iter()
                .filter(|(b, oa)| {
                    b.order == 1
                        && oa.atomic_num == 8
                        && !used.contains(&oa.id)
                        && topo.deg(oa.id) <= 2
                })
                .map(|(_, oa)| oa.id)
                .collect();
            let sgl_ns: Vec<u32> = nbs
                .iter()
                .filter(|(b, oa)| b.order == 1 && oa.atomic_num == 7 && !used.contains(&oa.id))
                .map(|(_, oa)| oa.id)
                .collect();

            if sgl_ns.len() >= 2 {
                used.insert(a.id);
                used.insert(dbl_o);
                used.insert(sgl_ns[0]);
                used.insert(sgl_ns[1]);
                let h_sum = topo.total_h(sgl_ns[0]) + topo.total_h(sgl_ns[1]);
                sum_tb += 180.0 + 22.0 * (h_sum.min(4) as f64);
                n_amide_nh += h_sum.min(3) as usize;
                crystal_cohesion_kj += if h_sum >= 1 {
                    7.5 * (h_sum as f64).min(2.6)
                } else {
                    3.0
                };
                group_count += 1;
                continue;
            }
            if sgl_os.len() >= 2 {
                used.insert(a.id);
                used.insert(dbl_o);
                used.insert(sgl_os[0]);
                used.insert(sgl_os[1]);
                sum_tb += if topo.in_ring_atoms.contains(&a.id) {
                    165.0
                } else {
                    122.0
                };
                crystal_cohesion_kj += 2.5;
                group_count += 1;
                continue;
            }
            if sgl_os.len() == 1 && sgl_ns.len() == 1 {
                used.insert(a.id);
                used.insert(dbl_o);
                used.insert(sgl_os[0]);
                used.insert(sgl_ns[0]);
                let hn = topo.total_h(sgl_ns[0]);
                sum_tb += 155.0 + 20.0 * hn as f64;
                if hn >= 1 {
                    n_amide_nh += hn as usize;
                    crystal_cohesion_kj += 6.8 * (hn.min(2) as f64);
                } else {
                    crystal_cohesion_kj += 2.5;
                }
                group_count += 1;
                continue;
            }
            if sgl_os.len() == 1 {
                let o2 = sgl_os[0];
                let o2_deg = topo.deg(o2);
                used.insert(a.id);
                used.insert(dbl_o);
                used.insert(o2);
                if o2_deg == 1 && topo.total_h(o2) >= 1 {
                    sum_tb += 169.09;
                    n_cooh += 1;
                    if let Some((_, ca)) = nbs
                        .iter()
                        .find(|(_, oa)| oa.id != dbl_o && oa.id != o2 && oa.atomic_num == 6)
                    {
                        if topo.conj_ring_atoms.contains(&ca.id) {
                            n_hba_ortho_attach_ids.push(ca.id);
                        }
                    }
                } else {
                    let in_r = topo.in_ring_atoms.contains(&a.id);
                    sum_tb += if in_r { 112.0 } else { 81.10 };
                    crystal_cohesion_kj += if in_r { 2.2 } else { 0.8 };
                }
                group_count += 1;
                continue;
            }
            if sgl_ns.len() == 1 {
                let n1 = sgl_ns[0];
                let hn = topo.total_h(n1);
                used.insert(a.id);
                used.insert(dbl_o);
                used.insert(n1);
                sum_tb += if hn >= 2 {
                    198.0
                } else if hn == 1 {
                    182.0
                } else {
                    138.0
                };
                if hn >= 1 {
                    n_amide_nh += hn as usize;
                    crystal_cohesion_kj += if hn >= 2 { 11.5 } else { 8.8 };
                } else {
                    crystal_cohesion_kj += 1.5;
                }
                group_count += 1;
                continue;
            }
            used.insert(a.id);
            used.insert(dbl_o);
            let h = topo.total_h(a.id);
            if h >= 1 {
                sum_tb += 94.97;
                crystal_cohesion_kj += 1.2;
            } else {
                let in_r = topo.in_ring_atoms.contains(&a.id);
                sum_tb += if in_r { 94.97 } else { 76.75 };
                crystal_cohesion_kj += if in_r { 2.2 } else { 1.0 };
            }
            if let Some((_, ca)) = nbs
                .iter()
                .find(|(_, oa)| oa.id != dbl_o && oa.atomic_num == 6)
            {
                if topo.conj_ring_atoms.contains(&ca.id) {
                    n_hba_ortho_attach_ids.push(ca.id);
                }
            }
            group_count += 1;
            continue;
        }

        if let Some((_, tpl_n)) = nbs
            .iter()
            .find(|(b, oa)| b.order == 3 && oa.atomic_num == 7 && !used.contains(&oa.id))
        {
            used.insert(a.id);
            used.insert(tpl_n.id);
            sum_tb += 125.66;
            crystal_cohesion_kj += 2.8;
            group_count += 1;
            continue;
        }
    }

    // 2) Remaining atomic Joback ΔTb increments
    let mut fused_conj_junctions = 0usize;
    for a in &topo.heavy_atoms {
        if used.contains(&a.id) {
            continue;
        }
        let z = a.atomic_num;
        let nbs = topo.neighbors(a.id);
        let h = topo.total_h(a.id);
        let is_ring = topo.in_ring_atoms.contains(&a.id);
        let is_conj_ring = topo.conj_ring_atoms.contains(&a.id);
        let dbl_count = nbs.iter().filter(|(b, _)| b.order == 2).count();
        let tpl_count = nbs.iter().filter(|(b, _)| b.order == 3).count();

        match z {
            6 => {
                if is_ring {
                    if is_conj_ring || dbl_count >= 1 {
                        if h >= 1 {
                            sum_tb += 26.73;
                        } else {
                            let ring_nb_count = nbs
                                .iter()
                                .filter(|(_, oa)| topo.in_ring_atoms.contains(&oa.id))
                                .count();
                            if nbs.len() >= 3 && ring_nb_count >= 3 {
                                fused_conj_junctions += 1;
                            }
                            sum_tb += 31.01;
                        }
                    } else if h >= 2 {
                        sum_tb += 27.15;
                    } else if h == 1 {
                        sum_tb += 21.78;
                    } else {
                        sum_tb += 21.32;
                    }
                } else if tpl_count >= 1 {
                    sum_tb += if h >= 1 { 9.20 } else { 27.38 };
                } else if dbl_count >= 2 {
                    sum_tb += 26.15;
                } else if dbl_count == 1 {
                    sum_tb += if h >= 2 {
                        18.18
                    } else if h == 1 {
                        24.96
                    } else {
                        24.14
                    };
                } else {
                    sum_tb += match h {
                        3.. => 23.58,
                        2 => 22.88,
                        1 => 21.74,
                        _ => 18.25,
                    };
                }
            }
            8 => {
                if h >= 1 {
                    let c_nb = nbs.iter().find(|(_, oa)| oa.atomic_num == 6).map(|(_, oa)| oa.id);
                    if let Some(cid) = c_nb {
                        if topo.conj_ring_atoms.contains(&cid) {
                            sum_tb += 76.34;
                            n_ar_oh += 1;
                            n_phenol_atom_ids.push(cid);
                        } else {
                            sum_tb += 92.88;
                            n_aliph_oh += 1;
                        }
                    } else {
                        sum_tb += 92.88;
                        n_aliph_oh += 1;
                    }
                } else if is_ring {
                    sum_tb += 31.22;
                } else {
                    sum_tb += 22.42;
                }
            }
            7 => {
                if h >= 2 {
                    sum_tb += 73.23;
                    let c_nb = nbs.iter().find(|(_, oa)| oa.atomic_num == 6).map(|(_, oa)| oa.id);
                    if let Some(cid) = c_nb {
                        if topo.conj_ring_atoms.contains(&cid) {
                            n_ar_nh2 += 1;
                            n_phenol_atom_ids.push(cid);
                        } else {
                            crystal_cohesion_kj += 2.0;
                        }
                    } else {
                        crystal_cohesion_kj += 2.0;
                    }
                } else if h == 1 {
                    if is_ring {
                        sum_tb += 52.82;
                        n_ring_nh += 1;
                    } else {
                        sum_tb += 50.17;
                        crystal_cohesion_kj += 1.6;
                    }
                } else if is_ring {
                    sum_tb += 57.55;
                    if is_conj_ring || dbl_count >= 1 {
                        n_ring_sp2_n += 1;
                    }
                } else {
                    sum_tb += 11.74;
                }
            }
            9 => {
                let host = nbs.first().map(|(_, oa)| oa);
                let host_f_count = host
                    .map(|ha| {
                        topo.neighbors(ha.id)
                            .iter()
                            .filter(|(_, fa)| fa.atomic_num == 9)
                            .count()
                    })
                    .unwrap_or(1);
                if host.map(|ha| ha.atomic_num != 6).unwrap_or(false) && host_f_count >= 3 {
                    sum_tb += -4.2;
                } else if host_f_count >= 2 {
                    sum_tb += -1.5;
                } else {
                    sum_tb += -0.03;
                }
            }
            17 => sum_tb += 38.13,
            35 => sum_tb += 66.86,
            53 => sum_tb += 93.84,
            16 => {
                let f_count = nbs.iter().filter(|(_, oa)| oa.atomic_num == 9).count();
                if f_count >= 4 {
                    sum_tb += 20.0;
                } else if h >= 1 {
                    sum_tb += 63.56;
                } else if is_ring {
                    sum_tb += 52.10;
                } else {
                    sum_tb += 68.78;
                }
            }
            14 => sum_tb += 36.0,
            15 => sum_tb += 48.0,
            5 => {
                let f_count = nbs.iter().filter(|(_, oa)| oa.atomic_num == 9).count();
                sum_tb += if f_count >= 3 { 12.0 } else { 34.0 };
            }
            _ => {
                let (d_tb, _) = vdw_group_delta(z);
                sum_tb += d_tb;
            }
        }
        used.insert(a.id);
        group_count += 1;
    }

    // 3) Marrero-Gani second-order interactions
    let mut ortho_chelate_pairs = 0usize;
    if !n_phenol_atom_ids.is_empty()
        && (!n_hba_ortho_attach_ids.is_empty() || n_phenol_atom_ids.len() >= 2)
    {
        let mut hba_set: HashSet<u32> = n_hba_ortho_attach_ids.iter().copied().collect();
        hba_set.extend(n_phenol_atom_ids.iter().copied());
        let mut counted: HashSet<(u32, u32)> = HashSet::new();
        for &pid in &n_phenol_atom_ids {
            for (_, nb) in topo.neighbors(pid) {
                if nb.id != pid && hba_set.contains(&nb.id) && topo.conj_ring_atoms.contains(&nb.id)
                {
                    let pk = if pid < nb.id {
                        (pid, nb.id)
                    } else {
                        (nb.id, pid)
                    };
                    if counted.insert(pk) {
                        ortho_chelate_pairs += 1;
                    }
                }
            }
        }
    }
    if ortho_chelate_pairs > 0 {
        sum_tb -= 26.0 * ortho_chelate_pairs as f64;
    }

    if n_ring_nh > 0 && n_ring_sp2_n > 0 {
        let m = n_ring_nh.min(n_ring_sp2_n) as f64;
        sum_tb += 42.0 * m;
        crystal_cohesion_kj += 8.8 * m;
    } else if n_ring_nh > 0 {
        crystal_cohesion_kj += (if topo.ring_count >= 2 { 5.2 } else { 3.2 }) * n_ring_nh as f64;
    }

    if n_cooh >= 2 {
        crystal_cohesion_kj += 10.2 * n_cooh as f64;
    } else if n_cooh == 1 {
        crystal_cohesion_kj += 6.8;
    }
    if n_ar_oh > 0 {
        crystal_cohesion_kj += (4.8 * n_ar_oh as f64 - 3.6 * ortho_chelate_pairs as f64).max(0.5);
    }
    if n_aliph_oh > 0 {
        crystal_cohesion_kj += (if n_aliph_oh >= 3 { 3.2 } else { 2.1 }) * n_aliph_oh as f64;
    }
    if n_ar_nh2 > 0 {
        let ar_nh2_w = if n_ar_nh2 == 1 && n_ring_sp2_n == 0 && topo.ring_count == 1 {
            1.8
        } else {
            3.6
        };
        crystal_cohesion_kj += ar_nh2_w * n_ar_nh2 as f64;
    }

    if n_ring_sp2_n > 0 {
        let has_exo_amino = topo.heavy_atoms.iter().any(|a| {
            a.atomic_num == 7
                && !topo.in_ring_atoms.contains(&a.id)
                && topo
                    .neighbors(a.id)
                    .iter()
                    .any(|(_, oa)| oa.atomic_num == 6 && topo.conj_ring_atoms.contains(&oa.id))
        });
        if has_exo_amino {
            crystal_cohesion_kj += 7.2;
            sum_tb += 24.0;
        }
    }

    // Coulson-Rushbrooke bipartiteness test for non-alternant fused conjugated hydrocarbons (e.g. azulene, fluoranthene)
    let mut is_non_bipartite_fused = false;
    let all_conj_are_carbon = topo
        .conj_ring_atoms
        .iter()
        .all(|id| topo.atom_by_id.get(id).map(|a| a.atomic_num == 6).unwrap_or(false));
    if all_conj_are_carbon
        && topo.ring_count >= 2
        && fused_conj_junctions >= 2
        && topo.conj_ring_atoms.len() >= 8
    {
        let mut color: HashMap<u32, u8> = HashMap::new();
        for &start_id in &topo.conj_ring_atoms {
            if color.contains_key(&start_id) {
                continue;
            }
            color.insert(start_id, 0);
            let mut q = VecDeque::new();
            q.push_back(start_id);
            while let Some(cur) = q.pop_front() {
                if is_non_bipartite_fused {
                    break;
                }
                let c0 = color.get(&cur).copied().unwrap_or(0);
                for (_, nb) in topo.neighbors(cur) {
                    if !topo.conj_ring_atoms.contains(&nb.id) {
                        continue;
                    }
                    if let Some(&cn) = color.get(&nb.id) {
                        if cn == c0 {
                            is_non_bipartite_fused = true;
                            break;
                        }
                    } else {
                        color.insert(nb.id, 1 - c0);
                        q.push_back(nb.id);
                    }
                }
            }
            if is_non_bipartite_fused {
                break;
            }
        }
        if is_non_bipartite_fused {
            sum_tb += 18.0;
            crystal_cohesion_kj += 2.4;
        }
    }
    let _ = n_amide_nh;

    // 4) Stein-Brown (1994) + Nannoolal (2004) surface-area scaling (n^0.6583) for large molecules
    let tb0 = 198.2 + sum_tb;
    let tb_k_raw = if tb0 <= 700.0 {
        tb0 - 94.84 + 0.5577 * tb0 - 0.000_770_5 * tb0 * tb0
    } else {
        let sb_at_700 = 700.0 - 94.84 + 0.5577 * 700.0 - 0.000_770_5 * 700.0 * 700.0;
        let excess = tb0 - 700.0;
        let n_scale = (topo.heavy_count as f64 / 22.0).max(1.0).powf(0.3417);
        let sat_denom = 1.0 + excess / 1400.0;
        sb_at_700 + (0.4791 * excess) / (n_scale * sat_denom)
    };
    let tb_k = tb_k_raw.max(10.0);

    // 5) Surface-area saturated Yalkowsky UPPER melting point equation
    let (phi, phi_chain, flex_aliphatic_rings) = estimate_flexibility_metrics(topo);
    let sigma = estimate_symmetry_number(topo);
    let rigid_frac = if topo.heavy_count > 0 {
        topo.in_ring_atoms.len() as f64 / topo.heavy_count as f64
    } else {
        0.0
    };
    let conj_ring_frac = if topo.heavy_count > 0 {
        topo.conj_ring_atoms.len() as f64 / topo.heavy_count as f64
    } else {
        0.0
    };
    let ring_hm_weight = if topo.ring_count == 1 && topo.conj_ring_atoms.len() <= 6 {
        conj_ring_frac * 0.62
    } else {
        (rigid_frac * 0.88).max(conj_ring_frac)
    };
    let base_hm_factor = 0.0172 + 0.0160 * ring_hm_weight;
    let large_rigid_vdw_hm = if topo.in_ring_atoms.len() > 10 {
        1.15 * ((topo.in_ring_atoms.len() - 10) as f64).powf(0.65)
    } else {
        0.0
    };
    let cohesion_cap = if topo.heavy_count <= 36 {
        (0.95 * topo.heavy_count as f64).clamp(14.0, 28.0)
    } else {
        28.0 + 1.35 * (topo.heavy_count - 36) as f64
    };
    let effective_crystal_cohesion = if crystal_cohesion_kj <= cohesion_cap {
        crystal_cohesion_kj
    } else {
        cohesion_cap + 7.5 * ((crystal_cohesion_kj - cohesion_cap) / 7.5).ln_1p()
    };
    let mut delta_hm_kj =
        base_hm_factor * tb_k + 3.45 * phi_chain + large_rigid_vdw_hm + effective_crystal_cohesion;
    if topo.is_bridged_cage {
        delta_hm_kj += 0.9 * topo.ring_count.min(3) as f64;
    }
    let heavy_hal_on_ring = topo
        .heavy_atoms
        .iter()
        .filter(|a| {
            matches!(a.atomic_num, 17 | 35 | 53)
                && topo
                    .neighbors(a.id)
                    .iter()
                    .any(|(_, oa)| topo.conj_ring_atoms.contains(&oa.id))
        })
        .count();
    if heavy_hal_on_ring >= 2 {
        delta_hm_kj += 1.0 * heavy_hal_on_ring as f64;
    }

    let ring_flex_entropy =
        flex_aliphatic_rings as f64 * (if topo.ring_count >= 3 { 2.4 } else { 4.2 });
    let large_rigid_entropy = if topo.heavy_count > 14 && topo.in_ring_atoms.len() >= 12 {
        0.35 * (topo.heavy_count - 14) as f64
    } else {
        0.0
    };
    let sym_entropy_drop = R_GAS_J * (sigma.max(1) as f64).ln();
    let mut globular_entropy_drop = 0.0f64;
    if topo.is_bridged_cage {
        globular_entropy_drop = (15.5 - 0.55 * sym_entropy_drop).max(0.0);
    } else if topo.ring_count == 0
        && (5..=10).contains(&topo.heavy_count)
        && topo.compactness >= 1.55
    {
        globular_entropy_drop = (12.0 - 0.35 * sym_entropy_drop).max(0.0);
    } else if topo.ring_count >= 3
        && topo.heavy_count <= 12
        && topo
            .heavy_atoms
            .iter()
            .all(|a| a.atomic_num == 15 || a.atomic_num == 16)
    {
        globular_entropy_drop = (16.0 - 0.4 * sym_entropy_drop).max(0.0);
    }

    let eff_phi_entropy = if phi > 45.0 {
        45.0 + 24.0 * ((phi - 45.0) / 24.0).ln_1p()
    } else {
        phi
    };
    let d_sm = (56.5 - sym_entropy_drop
        + 9.2 * eff_phi_entropy
        + ring_flex_entropy
        + large_rigid_entropy
        - globular_entropy_drop)
        .max(22.0);
    let tm_k_raw = if delta_hm_kj > 0.2 {
        (delta_hm_kj * 1000.0) / d_sm
    } else {
        tb_k * 0.58
    };
    // Marrero-Gani logarithmic saturation for extreme high-MW virtual melting points (> 680 K)
    let tm_k_damped = if tm_k_raw > 680.0 {
        680.0 + 180.0 * ((tm_k_raw - 680.0) / 180.0).ln_1p()
    } else {
        tm_k_raw
    };
    let tm_k_base = tm_k_damped.max(10.0);

    let (td_k, motif) = if topo.heavy_count >= 4 {
        estimate_thermal_decomposition_k(topo)
    } else {
        (f64::INFINITY, "")
    };
    let td_c = if td_k.is_finite() {
        Some((td_k - 273.15).round() as i32)
    } else {
        None
    };

    if tb_k > td_k || tm_k_base > td_k {
        let mp_decomposes_before_melt = tm_k_base > td_k;
        let eff_tm_c = (tm_k_base.min(td_k) - 273.15).round() as i32;
        return CovalentPoints {
            tb_c: None,
            tm_c: eff_tm_c.max(-272),
            td_c,
            decomp_c: Some((td_k - 273.15).round() as i32),
            decomp_motif: Some(motif.to_string()),
            mp_decomposes_before_melt,
            groups: group_count,
            phi,
            sigma,
        };
    }

    let tb_c = ((tb_k - 273.15).round() as i32).max(-271);
    let allow_sublime = topo.is_bridged_cage || (sigma >= 12 && topo.compactness >= 1.8);
    let tm_raw = (tm_k_base - 273.15).round() as i32;
    let tm_c = if allow_sublime {
        tm_raw.max(-272)
    } else {
        tm_raw.min(tb_c - 1).max(-272)
    };
    CovalentPoints {
        tb_c: Some(tb_c),
        tm_c,
        td_c,
        decomp_c: None,
        decomp_motif: None,
        mp_decomposes_before_melt: false,
        groups: group_count,
        phi,
        sigma,
    }
}

struct IonicPoints {
    mp_c: i32,
    bp_c: Option<i32>,
    u_lattice_kj: i32,
    ionic_frac: f64,
}

fn estimate_ionic_lattice_points(topo: &HeavyTopology) -> IonicPoints {
    let metal_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| is_metal(a.atomic_num))
        .collect();
    let non_metal_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| !is_metal(a.atomic_num))
        .collect();

    let chi_m = if !metal_atoms.is_empty() {
        metal_atoms
            .iter()
            .map(|a| element_en(a.atomic_num).unwrap_or(1.2))
            .sum::<f64>()
            / metal_atoms.len() as f64
    } else {
        1.0
    };
    let chi_x = if !non_metal_atoms.is_empty() {
        non_metal_atoms
            .iter()
            .map(|a| element_en(a.atomic_num).unwrap_or(3.0))
            .sum::<f64>()
            / non_metal_atoms.len() as f64
    } else {
        3.0
    };
    let d_chi = (chi_x - chi_m).abs();
    let ionic_frac = 1.0 - (-(d_chi * d_chi) / 4.0).exp();

    let has_organic = topo
        .heavy_atoms
        .iter()
        .any(|a| a.atomic_num == 6 && topo.total_h(a.id) > 0)
        || topo.heavy_bonds.iter().any(|b| {
            topo.atom_by_id
                .get(&b.from)
                .map(|a| a.atomic_num == 6)
                .unwrap_or(false)
                && topo
                    .atom_by_id
                    .get(&b.to)
                    .map(|a| a.atomic_num == 6)
                    .unwrap_or(false)
        });
    let pos_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| a.formal_charge > 0)
        .collect();
    let neg_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| a.formal_charge < 0)
        .collect();

    let z_plus = if !pos_atoms.is_empty() {
        pos_atoms
            .iter()
            .map(|a| a.formal_charge.unsigned_abs() as f64)
            .fold(1.0f64, f64::max)
    } else if metal_atoms.iter().any(|a| is_alkaline_earth(a.atomic_num)) {
        2.0
    } else {
        1.0
    };
    let z_minus = if !neg_atoms.is_empty() {
        neg_atoms
            .iter()
            .map(|a| a.formal_charge.unsigned_abs() as f64)
            .fold(1.0f64, f64::max)
    } else {
        1.0
    };
    let nu = topo.components.max(2) as f64;

    let r_plus = if !metal_atoms.is_empty() {
        metal_atoms
            .iter()
            .map(|a| element_cov_r(a.atomic_num).unwrap_or(140.0))
            .sum::<f64>()
            / metal_atoms.len() as f64
            * 0.72
    } else {
        115.0 * (pos_atoms.len().max(1) as f64).cbrt()
    };
    let anion_heavy_count = non_metal_atoms.len().max(1);
    let r_minus = if anion_heavy_count == 1 {
        element_cov_r(non_metal_atoms[0].atomic_num).unwrap_or(100.0) * 1.45
    } else {
        132.0 * (anion_heavy_count as f64).cbrt()
    };

    let d_pm = (r_plus + r_minus).max(140.0);
    let charge_product = z_plus * z_minus;
    let eff_charge_scale = if charge_product >= 4.0 && anion_heavy_count >= 3 {
        charge_product.powf(0.72)
    } else {
        charge_product
    };
    let u_lattice = (120_200.0 * nu * eff_charge_scale) / d_pm * (1.0 - 34.5 / d_pm);
    let u_per_ion_pair = u_lattice / nu;
    let tm_k = (2.75 * u_per_ion_pair).max(220.0);
    let mp_raw_c = (tm_k - 273.15).round() as i32;

    if has_organic {
        let (td_k, _) = estimate_thermal_decomposition_k(topo);
        let mp_c = mp_raw_c.min((td_k - 273.15).round() as i32).max(-272);
        return IonicPoints {
            mp_c,
            bp_c: None,
            u_lattice_kj: u_lattice.round() as i32,
            ionic_frac,
        };
    }
    let bp_c = (tm_k * 1.75 - 273.15).round() as i32;
    IonicPoints {
        mp_c: mp_raw_c.max(-272),
        bp_c: Some(bp_c.max(mp_raw_c + 10)),
        u_lattice_kj: u_lattice.round() as i32,
        ionic_frac,
    }
}

/// Top-level pure-Rust physical-property estimator (`within_gnn_ad`, `wl_cache_key`, ionic/dative classification, L3 mp/bp/Td).
pub fn estimate_physchem(graph: &ChemGraph) -> PhyschemEstimateResult {
    let topo_csr = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo_csr);
    let topo = analyze_heavy_topology(graph, &rings.atom_is_aromatic, &rings.bond_is_aromatic);
    let summary = compute_summary(graph);
    let mw = summary.mol_weight.max(2.0);
    let net_charge = summary.net_charge;
    let hbd_count = summary.hbd_count;
    let wl_cache_key = compute_wl_cache_key(&summary.formula, &topo);

    let within_gnn_ad = !graph.atoms.is_empty()
        && graph.atoms.iter().all(|a| a.formal_charge == 0)
        && (2..=72).contains(&topo.heavy_count)
        && graph
            .atoms
            .iter()
            .all(|a| a.atomic_num > 0 && is_gnn_element(a.atomic_num))
        && net_charge == 0
        && mw <= 900.0
        && topo.components == 1
        && topo.ring_count <= 12
        && !topo.is_bridged_cage;

    let metal_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| is_metal(a.atomic_num))
        .collect();
    let non_metal_atoms: Vec<&HeavyAtomInfo> = topo
        .heavy_atoms
        .iter()
        .filter(|a| !is_metal(a.atomic_num))
        .collect();
    let has_metal = !metal_atoms.is_empty();
    let has_alkali = graph.atoms.iter().any(|a| is_alkali(a.atomic_num));
    let is_alkali_or_earth = has_alkali
        || graph
            .atoms
            .iter()
            .any(|a| is_alkaline_earth(a.atomic_num));

    let pos_charge_atoms: Vec<u32> = graph
        .atoms
        .iter()
        .filter(|a| a.formal_charge > 0)
        .map(|a| a.id)
        .collect();
    let neg_charge_atoms: Vec<u32> = graph
        .atoms
        .iter()
        .filter(|a| a.formal_charge < 0)
        .map(|a| a.id)
        .collect();
    let has_opposite_ion_pair = !pos_charge_atoms.is_empty() && !neg_charge_atoms.is_empty();

    let mut bonded_pairs: HashSet<(u32, u32)> = HashSet::with_capacity(graph.bonds.len() * 2);
    for b in &graph.bonds {
        bonded_pairs.insert((b.from, b.to));
        bonded_pairs.insert((b.to, b.from));
    }
    let is_pure_adjacent_dative_dipole = topo.components == 1
        && net_charge == 0
        && has_opposite_ion_pair
        && pos_charge_atoms
            .iter()
            .all(|&p| neg_charge_atoms.iter().any(|&n| bonded_pairs.contains(&(p, n))))
        && neg_charge_atoms
            .iter()
            .all(|&n| pos_charge_atoms.iter().any(|&p| bonded_pairs.contains(&(n, p))));
    let has_separated_opposite_ion_pair = has_opposite_ion_pair && !is_pure_adjacent_dative_dipole;
    let is_bare_carbocation = net_charge != 0
        && !has_opposite_ion_pair
        && graph
            .atoms
            .iter()
            .any(|a| a.atomic_num == 6 && a.formal_charge > 0);

    let is_pure_inorganic_metal_compound = has_metal
        && !non_metal_atoms.is_empty()
        && !topo.heavy_atoms.iter().any(|a| a.atomic_num == 6)
        && non_metal_atoms
            .iter()
            .all(|a| is_inorganic_halide_chalco(a.atomic_num));
    let x_to_m_ratio = if !metal_atoms.is_empty() {
        non_metal_atoms.len() as f64 / metal_atoms.len() as f64
    } else {
        f64::INFINITY
    };
    let has_electronegative_anion_elem = non_metal_atoms
        .iter()
        .any(|a| is_inorganic_halide_chalco(a.atomic_num));
    let is_organo_alkali_hydrocarbon =
        is_alkali_or_earth && !non_metal_atoms.is_empty() && !has_electronegative_anion_elem;

    let mut is_true_ionic_salt = is_alkali_or_earth && has_electronegative_anion_elem;
    let mut covalent_lattice_scale = 1.0f64;
    let mut cached_ionic: Option<IonicPoints> = None;

    if !is_true_ionic_salt && !is_organo_alkali_hydrocarbon && has_metal && !non_metal_atoms.is_empty()
    {
        let ionic_res = estimate_ionic_lattice_points(&topo);
        if topo.components > 1 || ionic_res.ionic_frac >= 0.45 {
            is_true_ionic_salt = true;
            if !is_alkali_or_earth && ionic_res.ionic_frac < 0.72 {
                covalent_lattice_scale = 0.48 + 0.52 * ionic_res.ionic_frac;
            }
        } else if is_pure_inorganic_metal_compound
            && x_to_m_ratio <= 3.0
            && ionic_res.ionic_frac >= 0.08
        {
            is_true_ionic_salt = true;
            covalent_lattice_scale = 0.52 + 0.48 * ionic_res.ionic_frac;
        }
        cached_ionic = Some(ionic_res);
    }

    if is_bare_carbocation {
        return PhyschemEstimateResult {
            within_gnn_ad,
            wl_cache_key,
            kind: "bare_carbocation".to_string(),
            is_true_ionic_salt,
            is_organo_alkali_hydrocarbon,
            is_pure_adjacent_dative_dipole,
            has_separated_opposite_ion_pair,
            is_bare_carbocation: true,
            covalent_lattice_scale,
            water_sol_est: false,
            mp_c: None,
            bp_c: None,
            td_c: None,
            decomp_c: None,
            decomp_motif: None,
            mp_decomposes_before_melt: false,
            u_lattice_kj: None,
            groups: 0,
            phi: 0.0,
            sigma: 1,
            heavy_count: topo.heavy_count,
            ring_count: topo.ring_count,
            components: topo.components,
            mw,
            hbd_count,
            net_charge,
            reason_method: "裸碳正离子".to_string(),
        };
    }

    if (net_charge != 0 || has_separated_opposite_ion_pair)
        && !is_true_ionic_salt
        && !is_organo_alkali_hydrocarbon
    {
        let cov = estimate_covalent_points(&topo);
        let elec_boost_k = if topo.components >= 2 && has_separated_opposite_ion_pair {
            185.0 / (1.0 + 0.038 * topo.heavy_count as f64)
        } else {
            105.0 / (1.0 + 0.07 * topo.heavy_count as f64)
        };
        let mp_est = (cov.tm_c as f64 + elec_boost_k).round() as i32;
        return PhyschemEstimateResult {
            within_gnn_ad,
            wl_cache_key,
            kind: "ion_pair".to_string(),
            is_true_ionic_salt,
            is_organo_alkali_hydrocarbon,
            is_pure_adjacent_dative_dipole,
            has_separated_opposite_ion_pair,
            is_bare_carbocation: false,
            covalent_lattice_scale,
            water_sol_est: true,
            mp_c: Some(mp_est),
            bp_c: None,
            td_c: cov.td_c,
            decomp_c: cov.decomp_c,
            decomp_motif: cov.decomp_motif,
            mp_decomposes_before_melt: cov.mp_decomposes_before_melt,
            u_lattice_kj: None,
            groups: cov.groups,
            phi: cov.phi,
            sigma: cov.sigma,
            heavy_count: topo.heavy_count,
            ring_count: topo.ring_count,
            components: topo.components,
            mw,
            hbd_count,
            net_charge,
            reason_method: "Yalkowsky UPPER+静电修正".to_string(),
        };
    }

    if is_true_ionic_salt {
        let ionic = cached_ionic.unwrap_or_else(|| estimate_ionic_lattice_points(&topo));
        let scaled_mp_k = ((ionic.mp_c as f64 + 273.15) * covalent_lattice_scale).max(220.0);
        let scaled_mp_c = (scaled_mp_k - 273.15).round() as i32;
        let scaled_bp_c = ionic.bp_c.map(|bp| {
            (((bp as f64 + 273.15) * covalent_lattice_scale - 273.15).round() as i32)
                .max(scaled_mp_c + 10)
        });
        let is_oxide_like = !has_alkali
            && graph
                .atoms
                .iter()
                .all(|a| is_metal(a.atomic_num) || a.atomic_num == 8);
        let water_sol_est = has_alkali && !is_oxide_like;
        return PhyschemEstimateResult {
            within_gnn_ad,
            wl_cache_key,
            kind: "ionic_salt".to_string(),
            is_true_ionic_salt: true,
            is_organo_alkali_hydrocarbon,
            is_pure_adjacent_dative_dipole,
            has_separated_opposite_ion_pair,
            is_bare_carbocation: false,
            covalent_lattice_scale,
            water_sol_est,
            mp_c: Some(scaled_mp_c),
            bp_c: scaled_bp_c,
            td_c: None,
            decomp_c: None,
            decomp_motif: None,
            mp_decomposes_before_melt: false,
            u_lattice_kj: Some(ionic.u_lattice_kj),
            groups: 0,
            phi: 0.0,
            sigma: 1,
            heavy_count: topo.heavy_count,
            ring_count: topo.ring_count,
            components: topo.components,
            mw,
            hbd_count,
            net_charge,
            reason_method: if covalent_lattice_scale < 0.99 {
                "桥联配位/离子晶格能估算".to_string()
            } else {
                "Kapustinskii 晶格能估算".to_string()
            },
        };
    }

    let polar_atoms = graph
        .atoms
        .iter()
        .filter(|a| matches!(a.atomic_num, 7 | 8 | 15 | 16))
        .count();
    let cov = estimate_covalent_points(&topo);
    let water_sol_est = (hbd_count >= 1 || polar_atoms >= 2) && mw <= 180.0 && topo.ring_count <= 1;
    PhyschemEstimateResult {
        within_gnn_ad,
        wl_cache_key,
        kind: "covalent".to_string(),
        is_true_ionic_salt: false,
        is_organo_alkali_hydrocarbon,
        is_pure_adjacent_dative_dipole,
        has_separated_opposite_ion_pair,
        is_bare_carbocation: false,
        covalent_lattice_scale: 1.0,
        water_sol_est,
        mp_c: Some(cov.tm_c),
        bp_c: cov.tb_c,
        td_c: cov.td_c,
        decomp_c: cov.decomp_c,
        decomp_motif: cov.decomp_motif,
        mp_decomposes_before_melt: cov.mp_decomposes_before_melt,
        u_lattice_kj: None,
        groups: cov.groups,
        phi: cov.phi,
        sigma: cov.sigma,
        heavy_count: topo.heavy_count,
        ring_count: topo.ring_count,
        components: topo.components,
        mw,
        hbd_count,
        net_charge,
        reason_method: format!(
            "Joback–Stein–Brown / Yalkowsky UPPER（{} 个基团 · Φ={:.1} · σ={}）",
            cov.groups, cov.phi, cov.sigma
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::descriptors::refresh_l1_overlays;
    use crate::smiles::parse_smiles;

    fn mk(id: &str, smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_azulene_solid_and_outside_gnn_ad() {
        let g = mk("azulene", "c1ccc2cccc2cc1");
        let r = estimate_physchem(&g);
        assert!(r.within_gnn_ad, "azulene (2 rings, MW 128) is within widened Stage 2 GNN AD");
        assert_eq!(r.kind, "covalent");
        assert_eq!(r.sigma, 2);
        let mp = r.mp_c.expect("mp present");
        assert!(
            (60..=130).contains(&mp),
            "azulene mp should be solid near 99.5 C, got {}",
            mp
        );
    }

    #[test]
    fn test_tapp_decomposes_before_melt_and_tpp_realistic() {
        let tapp = mk(
            "tapp",
            "Nc1ccc(-c2c3ccc(n3)c(-c3ccc(N)cc3)c3ccc([nH]3)c(-c3ccc(N)cc3)c3ccc(n3)c(-c3ccc(N)cc3)c3ccc2[nH]3)cc1",
        );
        let r_tapp = estimate_physchem(&tapp);
        assert!(
            r_tapp.mp_decomposes_before_melt,
            "TAPP must flag decomposes-before-melt instead of sharp 763 C, got {:?}",
            r_tapp
        );
        let td = r_tapp.decomp_c.expect("TAPP decomp_c");
        assert!((320..=440).contains(&td), "TAPP Td out of range: {td}");

        let tpp = mk(
            "tpp",
            "c1ccc(-c2c3ccc(n3)c(-c3ccccc3)c3ccc([nH]3)c(-c3ccccc3)c3ccc(n3)c(-c3ccccc3)c3ccc2[nH]3)cc1",
        );
        let r_tpp = estimate_physchem(&tpp);
        let tpp_mp = r_tpp.mp_c.expect("TPP mp_c");
        assert!((350..=520).contains(&tpp_mp), "TPP mp out of realistic range: {tpp_mp}");
    }

    #[test]
    fn test_adamantane_bridged_cage_high_symmetry() {
        let g = mk("adamantane", "C1C2CC3CC1CC(C2)C3");
        let r = estimate_physchem(&g);
        assert!(!r.within_gnn_ad);
        assert_eq!(r.sigma, 12);
        assert!(r.mp_c.unwrap_or(0) > 100);
    }

    #[test]
    fn test_nbuli_not_ionic_salt() {
        let g = mk("nbuli", "CCCC[Li]");
        let r = estimate_physchem(&g);
        assert!(r.is_organo_alkali_hydrocarbon);
        assert!(!r.is_true_ionic_salt);
    }

    #[test]
    fn test_dative_lewis_adduct_not_ionic_salt() {
        let g = mk("nh3bh3", "[NH3+][BH3-]");
        let r = estimate_physchem(&g);
        assert!(r.is_pure_adjacent_dative_dipole);
        assert!(!r.has_separated_opposite_ion_pair);
        assert!(!r.is_true_ionic_salt);
        assert_eq!(r.kind, "covalent");
    }

    #[test]
    fn test_positional_isomers_distinct_wl_keys_and_mp() {
        let o_dcb = estimate_physchem(&mk("o_dcb", "Clc1ccccc1Cl"));
        let p_dcb = estimate_physchem(&mk("p_dcb", "Clc1ccc(Cl)cc1"));
        assert_ne!(o_dcb.wl_cache_key, p_dcb.wl_cache_key);
        assert_ne!(o_dcb.sigma, p_dcb.sigma);
        assert!(p_dcb.mp_c.unwrap_or(0) > o_dcb.mp_c.unwrap_or(0));

        let p2 = estimate_physchem(&mk("2_pentanone", "CCCC(=O)C"));
        let p3 = estimate_physchem(&mk("3_pentanone", "CCC(=O)CC"));
        assert_ne!(p2.wl_cache_key, p3.wl_cache_key);
        assert!(p2.within_gnn_ad && p3.within_gnn_ad);
    }
}
