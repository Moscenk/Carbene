//! Pure-Rust Hückel Molecular Orbital (HMO) solver, Jacobi symmetric eigensolver,
//! hybridization/VSEPR analyzer, and exact hydrogenic wavefunctions ψ_{n,l,m}.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::elements::element_by_num;
use crate::graph::{AtomNode, ChemGraph};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EigenResultCore {
    pub eigenvalues: Vec<f64>,
    pub eigenvectors: Vec<Vec<f64>>,
}

/// Exact Jacobi symmetric eigenvalue solver sorted descending by x_k (ascending MO energy).
pub fn jacobi_eigen_solver(matrix: &[Vec<f64>], max_iter_per_n2: usize, eps: f64) -> EigenResultCore {
    let n = matrix.len();
    if n == 0 {
        return EigenResultCore {
            eigenvalues: Vec::new(),
            eigenvectors: Vec::new(),
        };
    }
    let mut a: Vec<Vec<f64>> = matrix.to_vec();
    let mut v: Vec<Vec<f64>> = (0..n)
        .map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 }).collect())
        .collect();
    let limit = max_iter_per_n2.saturating_mul(n).saturating_mul(n).max(16);

    for _ in 0..limit {
        let mut p = 0usize;
        let mut q = 1usize;
        let mut max_off = 0.0_f64;
        for i in 0..n {
            for j in (i + 1)..n {
                let val = a[i][j].abs();
                if val > max_off {
                    max_off = val;
                    p = i;
                    q = j;
                }
            }
        }
        if max_off < eps || n < 2 {
            break;
        }
        let app = a[p][p];
        let aqq = a[q][q];
        let apq = a[p][q];
        let tau = (aqq - app) / (2.0 * apq);
        let t = if tau >= 0.0 {
            1.0 / (tau + (1.0 + tau * tau).sqrt())
        } else {
            -1.0 / (-tau + (1.0 + tau * tau).sqrt())
        };
        let c = 1.0 / (1.0 + t * t).sqrt();
        let s = t * c;

        a[p][p] = app - t * apq;
        a[q][q] = aqq + t * apq;
        a[p][q] = 0.0;
        a[q][p] = 0.0;

        for r in 0..n {
            if r == p || r == q {
                continue;
            }
            let arp = a[r][p];
            let arq = a[r][q];
            a[r][p] = c * arp - s * arq;
            a[p][r] = a[r][p];
            a[r][q] = s * arp + c * arq;
            a[q][r] = a[r][q];
        }
        for r in 0..n {
            let vrp = v[r][p];
            let vrq = v[r][q];
            v[r][p] = c * vrp - s * vrq;
            v[r][q] = s * vrp + c * vrq;
        }
    }

    let mut pairs: Vec<(f64, Vec<f64>)> = (0..n)
        .map(|k| (a[k][k], (0..n).map(|i| v[i][k]).collect()))
        .collect();
    pairs.sort_by(|u, w| w.0.partial_cmp(&u.0).unwrap_or(std::cmp::Ordering::Equal));

    EigenResultCore {
        eigenvalues: pairs.iter().map(|p| p.0).collect(),
        eigenvectors: pairs.into_iter().map(|p| p.1).collect(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelOrbitalCore {
    pub index: usize,
    pub x_beta: f64,
    pub energy_ev: f64,
    pub occupancy: usize,
    pub label: String,
    pub coefficients: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelAtomMetricsCore {
    pub atom_id: u32,
    pub symbol: String,
    pub pi_electrons_contributed: f64,
    pub pi_charge_density: f64,
    pub net_pi_charge: f64,
    pub homo_coeff: f64,
    pub lumo_coeff: f64,
    pub fukui_electrophilic_attack: f64,
    pub fukui_nucleophilic_attack: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelBondOrderCore {
    pub bond_id: u32,
    pub from: u32,
    pub to: u32,
    pub pi_bond_order: f64,
    pub total_bond_order: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelResultCore {
    pub has_pi_system: bool,
    pub pi_atom_ids: Vec<u32>,
    pub total_pi_electrons: i32,
    pub orbitals: Vec<HuckelOrbitalCore>,
    pub homo_index: Option<usize>,
    pub lumo_index: Option<usize>,
    pub homo_lumo_gap_beta: Option<f64>,
    pub homo_lumo_gap_ev: Option<f64>,
    pub total_pi_energy_beta: f64,
    pub delocalization_energy_beta: f64,
    pub aromaticity: String,
    pub aromaticity_note: String,
    pub atom_metrics: Vec<HuckelAtomMetricsCore>,
    pub bond_orders: Vec<HuckelBondOrderCore>,
}

fn huckel_atom_param(atom: &AtomNode, has_multiple: bool) -> (f64, i32) {
    match atom.atomic_num {
        6 => (0.0, (1 - atom.formal_charge as i32).clamp(0, 2)),
        7 => {
            if has_multiple && atom.formal_charge == 0 {
                (0.5, 1)
            } else if atom.formal_charge > 0 {
                (2.0, 1)
            } else {
                (1.5, 2)
            }
        }
        8 => {
            if has_multiple && atom.formal_charge == 0 {
                (1.0, 1)
            } else if atom.formal_charge < 0 {
                (0.8, 2)
            } else {
                (2.0, 2)
            }
        }
        16 => {
            if has_multiple { (0.5, 1) } else { (1.0, 2) }
        }
        9 => (3.0, 2),
        17 => (2.0, 2),
        35 => (1.5, 2),
        5 => (-1.0, 0),
        _ => (0.0, 1),
    }
}

fn huckel_bond_k(a: &AtomNode, b: &AtomNode) -> f64 {
    let (lo, hi) = if a.atomic_num <= b.atomic_num {
        (a.atomic_num, b.atomic_num)
    } else {
        (b.atomic_num, a.atomic_num)
    };
    match (lo, hi) {
        (6, 6) => 1.0,
        (6, 7) | (6, 8) => 0.9,
        (6, 9) | (7, 8) => 0.7,
        (6, 16) => 0.6,
        (6, 17) => 0.4,
        _ => 0.8,
    }
}

pub fn solve_huckel_mo_core(graph: &ChemGraph) -> HuckelResultCore {
    let atom_map: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut mult_atoms: HashSet<u32> = HashSet::new();
    for b in &graph.bonds {
        if b.order >= 2 {
            mult_atoms.insert(b.from);
            mult_atoms.insert(b.to);
        }
    }
    let mut pi_set: HashSet<u32> = mult_atoms.clone();
    for a in &graph.atoms {
        if a.atomic_num == 6 && (a.formal_charge != 0 || a.radical_electrons > 0) {
            pi_set.insert(a.id);
        }
    }
    for b in &graph.bonds {
        if let (Some(a), Some(c)) = (atom_map.get(&b.from), atom_map.get(&b.to)) {
            if pi_set.contains(&a.id)
                && !pi_set.contains(&c.id)
                && matches!(c.atomic_num, 5 | 7 | 8 | 9 | 16 | 17)
            {
                pi_set.insert(c.id);
            } else if pi_set.contains(&c.id)
                && !pi_set.contains(&a.id)
                && matches!(a.atomic_num, 5 | 7 | 8 | 9 | 16 | 17)
            {
                pi_set.insert(a.id);
            }
        }
    }
    let mut pi_atom_ids: Vec<u32> = pi_set.iter().copied().collect();
    pi_atom_ids.sort();
    let n = pi_atom_ids.len();
    if n < 2 {
        return HuckelResultCore {
            has_pi_system: false,
            pi_atom_ids,
            total_pi_electrons: 0,
            orbitals: Vec::new(),
            homo_index: None,
            lumo_index: None,
            homo_lumo_gap_beta: None,
            homo_lumo_gap_ev: None,
            total_pi_energy_beta: 0.0,
            delocalization_energy_beta: 0.0,
            aromaticity: "nonaromatic".to_string(),
            aromaticity_note: "当前分子不含共轭 π 体系（均为 σ 饱和键）".to_string(),
            atom_metrics: Vec::new(),
            bond_orders: Vec::new(),
        };
    }

    let id_to_idx: HashMap<u32, usize> = pi_atom_ids
        .iter()
        .enumerate()
        .map(|(i, &id)| (id, i))
        .collect();
    let mut h_mat = vec![vec![0.0_f64; n]; n];
    let mut contribs = Vec::with_capacity(n);
    for (i, &id) in pi_atom_ids.iter().enumerate() {
        if let Some(atom) = atom_map.get(&id) {
            let (h, c) = huckel_atom_param(atom, mult_atoms.contains(&id));
            h_mat[i][i] = h;
            contribs.push(c);
        } else {
            contribs.push(1);
        }
    }
    for b in &graph.bonds {
        if let (Some(&u), Some(&v)) = (id_to_idx.get(&b.from), id_to_idx.get(&b.to)) {
            if let (Some(a), Some(c)) = (atom_map.get(&b.from), atom_map.get(&b.to)) {
                let k = huckel_bond_k(a, c);
                h_mat[u][v] = k;
                h_mat[v][u] = k;
            }
        }
    }

    let eig = jacobi_eigen_solver(&h_mat, 200, 1e-11);
    let total_pi_e: i32 = contribs.iter().sum();

    let mut occ = vec![0usize; n];
    let mut rem = total_pi_e.max(0) as usize;
    let mut idx = 0usize;
    while idx < n && rem > 0 {
        let mut end = idx + 1;
        while end < n && (eig.eigenvalues[end] - eig.eigenvalues[idx]).abs() < 1e-4 {
            end += 1;
        }
        let deg = end - idx;
        if rem >= deg * 2 {
            for k in idx..end {
                occ[k] = 2;
            }
            rem -= deg * 2;
        } else if rem <= deg {
            for k in idx..(idx + rem) {
                occ[k] = 1;
            }
            rem = 0;
        } else {
            for k in idx..end {
                occ[k] = 1;
            }
            rem -= deg;
            for k in idx..(idx + rem) {
                occ[k] = 2;
            }
            rem = 0;
        }
        idx = end;
    }

    let mut homo_idx: Option<usize> = None;
    let mut lumo_idx: Option<usize> = None;
    for k in 0..n {
        if occ[k] > 0 {
            homo_idx = Some(k);
        }
        if occ[k] == 0 && lumo_idx.is_none() {
            lumo_idx = Some(k);
        }
    }

    let alpha_ev = -6.5_f64;
    let beta_ev = -2.5_f64;
    let orbitals: Vec<HuckelOrbitalCore> = eig
        .eigenvalues
        .iter()
        .enumerate()
        .map(|(k, &x_b)| {
            let label = if Some(k) == homo_idx {
                if occ[k] == 1 { "SOMO" } else { "HOMO" }
            } else if Some(k) == lumo_idx {
                "LUMO"
            } else if occ[k] > 0 {
                "Occupied"
            } else {
                "Virtual"
            };
            HuckelOrbitalCore {
                index: k + 1,
                x_beta: x_b,
                energy_ev: alpha_ev + x_b * beta_ev,
                occupancy: occ[k],
                label: label.to_string(),
                coefficients: eig.eigenvectors[k].clone(),
            }
        })
        .collect();

    let gap_beta = match (homo_idx, lumo_idx) {
        (Some(h), Some(l)) => Some((eig.eigenvalues[h] - eig.eigenvalues[l]).max(0.0)),
        _ => None,
    };
    let gap_ev = gap_beta.map(|g| g * beta_ev.abs());
    let total_pi_energy_beta: f64 = orbitals
        .iter()
        .map(|o| o.occupancy as f64 * o.x_beta)
        .sum();

    let mut matched = HashSet::new();
    let mut loc_ref = 0.0_f64;
    for b in &graph.bonds {
        if b.order < 2 {
            continue;
        }
        if let (Some(&u), Some(&v)) = (id_to_idx.get(&b.from), id_to_idx.get(&b.to)) {
            if matched.contains(&u) || matched.contains(&v) {
                continue;
            }
            matched.insert(u);
            matched.insert(v);
            let hu = h_mat[u][u];
            let hv = h_mat[v][v];
            let kuv = h_mat[u][v];
            loc_ref += hu + hv + ((hu - hv) * (hu - hv) + 4.0 * kuv * kuv).sqrt();
        }
    }
    for i in 0..n {
        if !matched.contains(&i) {
            loc_ref += contribs[i] as f64 * h_mat[i][i];
        }
    }
    let deloc_e = (total_pi_energy_beta - loc_ref).max(0.0);

    let atom_metrics: Vec<HuckelAtomMetricsCore> = pi_atom_ids
        .iter()
        .enumerate()
        .map(|(i, &id)| {
            let sym = atom_map
                .get(&id)
                .map(|a| element_by_num(a.atomic_num).symbol.to_string())
                .unwrap_or_default();
            let q_pi: f64 = (0..n)
                .map(|k| occ[k] as f64 * eig.eigenvectors[k][i] * eig.eigenvectors[k][i])
                .sum();
            let hc = homo_idx.map(|h| eig.eigenvectors[h][i]).unwrap_or(0.0);
            let lc = lumo_idx.map(|l| eig.eigenvectors[l][i]).unwrap_or(0.0);
            HuckelAtomMetricsCore {
                atom_id: id,
                symbol: sym,
                pi_electrons_contributed: contribs[i] as f64,
                pi_charge_density: q_pi,
                net_pi_charge: contribs[i] as f64 - q_pi,
                homo_coeff: hc,
                lumo_coeff: lc,
                fukui_electrophilic_attack: hc * hc,
                fukui_nucleophilic_attack: lc * lc,
            }
        })
        .collect();

    let mut bond_orders = Vec::new();
    for b in &graph.bonds {
        if let (Some(&u), Some(&v)) = (id_to_idx.get(&b.from), id_to_idx.get(&b.to)) {
            let pij: f64 = (0..n)
                .map(|k| occ[k] as f64 * eig.eigenvectors[k][u] * eig.eigenvectors[k][v])
                .sum();
            bond_orders.push(HuckelBondOrderCore {
                bond_id: b.id,
                from: b.from,
                to: b.to,
                pi_bond_order: pij,
                total_bond_order: 1.0 + pij.max(0.0),
            });
        }
    }

    let mut deg: HashMap<u32, usize> = pi_atom_ids.iter().map(|&id| (id, 0)).collect();
    for b in &graph.bonds {
        if pi_set.contains(&b.from) && pi_set.contains(&b.to) {
            *deg.entry(b.from).or_insert(0) += 1;
            *deg.entry(b.to).or_insert(0) += 1;
        }
    }
    let is_cyclic = pi_atom_ids.len() >= 3
        && pi_atom_ids
            .iter()
            .filter(|id| deg.get(id).copied().unwrap_or(0) >= 2)
            .count()
            >= 3;
    let has_exo = pi_atom_ids
        .iter()
        .any(|id| deg.get(id).copied().unwrap_or(0) == 1);
    let closed_shell = homo_idx
        .map(|h| occ[h] == 2 && gap_beta.unwrap_or(0.0) > 0.05)
        .unwrap_or(false);

    let (aromaticity, aromaticity_note) = if is_cyclic && total_pi_e >= 2 {
        if (total_pi_e - 2) % 4 == 0 && closed_shell && !has_exo {
            (
                "aromatic",
                format!(
                    "满足 Hückel 4n+2 规则（{total_pi_e} 个 π 电子，闭壳层，离域稳定化能 {deloc_e:.2} |β|）→ 芳香性"
                ),
            )
        } else if total_pi_e % 4 == 0 && !has_exo {
            (
                "antiaromatic",
                format!(
                    "含 4n 个 π 电子（{total_pi_e} 个 π 电子）且形成纯环内共轭，若保持平面则呈反芳香性（常通过 Jahn–Teller 畸变或非平面化避开）"
                ),
            )
        } else if has_exo {
            (
                "nonaromatic",
                "含环外双键/交叉共轭取代基（如醌式 C=O、氰基等），破坏环内闭合回路 → 非芳香性".to_string(),
            )
        } else {
            ("nonaromatic", "非环状或非闭壳共轭体系（非芳香性）".to_string())
        }
    } else {
        ("nonaromatic", "非环状或非闭壳共轭体系（非芳香性）".to_string())
    };

    HuckelResultCore {
        has_pi_system: true,
        pi_atom_ids,
        total_pi_electrons: total_pi_e,
        orbitals,
        homo_index: homo_idx,
        lumo_index: lumo_idx,
        homo_lumo_gap_beta: gap_beta,
        homo_lumo_gap_ev: gap_ev,
        total_pi_energy_beta,
        delocalization_energy_beta: deloc_e,
        aromaticity: aromaticity.to_string(),
        aromaticity_note,
        atom_metrics,
        bond_orders,
    }
}

fn factorial(k: i32) -> f64 {
    let mut res = 1.0_f64;
    for i in 2..=k {
        res *= i as f64;
    }
    res
}

fn assoc_laguerre(p: i32, alpha: f64, x: f64) -> f64 {
    if p <= 0 {
        return 1.0;
    }
    if p == 1 {
        return 1.0 + alpha - x;
    }
    let mut l_prev = 1.0;
    let mut l_curr = 1.0 + alpha - x;
    for k in 2..=p {
        let kf = k as f64;
        let l_next = ((2.0 * kf - 1.0 + alpha - x) * l_curr - (kf - 1.0 + alpha) * l_prev) / kf;
        l_prev = l_curr;
        l_curr = l_next;
    }
    l_curr
}

pub fn eval_radial_r_core(n: i32, l: i32, r: f64, z: f64) -> f64 {
    let nf = n.max(1) as f64;
    let rho = (2.0 * z * r) / nf;
    let norm = ((2.0 * z / nf).powi(3) * (factorial(n - l - 1) / (2.0 * nf * factorial(n + l)))).sqrt();
    norm * (-rho / 2.0).exp() * rho.powi(l) * assoc_laguerre(n - l - 1, (2 * l + 1) as f64, rho)
}

pub fn eval_real_spherical_y_core(l: i32, m: i32, x: f64, y: f64, z: f64, r: f64) -> f64 {
    let pi = std::f64::consts::PI;
    if r < 1e-9 {
        return if l == 0 { 1.0 / (4.0 * pi).sqrt() } else { 0.0 };
    }
    let (ux, uy, uz) = (x / r, y / r, z / r);
    match l {
        0 => 0.5 / pi.sqrt(),
        1 => {
            let c = (3.0 / (4.0 * pi)).sqrt();
            match m {
                0 => c * uz,
                1 => c * ux,
                _ => c * uy,
            }
        }
        2 => match m {
            0 => 0.25 * (5.0 / pi).sqrt() * (3.0 * uz * uz - 1.0),
            1 => 0.5 * (15.0 / pi).sqrt() * ux * uz,
            -1 => 0.5 * (15.0 / pi).sqrt() * uy * uz,
            2 => 0.25 * (15.0 / pi).sqrt() * (ux * ux - uy * uy),
            _ => 0.5 * (15.0 / pi).sqrt() * ux * uy,
        },
        _ => 0.0,
    }
}

pub fn eval_hydrogen_psi_core(n: i32, l: i32, m: i32, x: f64, y: f64, z: f64, z_nuc: f64) -> f64 {
    let r = (x * x + y * y + z * z).sqrt();
    eval_radial_r_core(n, l, r, z_nuc) * eval_real_spherical_y_core(l, m, x, y, z, r)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelRingReportCore {
    pub atom_ids: Vec<u32>,
    pub ring_size: usize,
    pub pi_electrons: i32,
    /// "aromatic" | "antiaromatic" | "nonaromatic"
    pub classification: String,
    pub rule_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HmoFmoReportCore {
    pub pi_atom_ids: Vec<u32>,
    pub pi_electrons: i32,
    pub homo_energy_beta: f64,
    pub lumo_energy_beta: f64,
    pub homo_lumo_gap_beta: f64,
    pub homo_coeffs_sq: HashMap<u32, f64>,
    pub lumo_coeffs_sq: HashMap<u32, f64>,
    pub top_homo_atom_id: Option<u32>,
    pub top_lumo_atom_id: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuckelRingsAndFmoCore {
    pub rings: Vec<HuckelRingReportCore>,
    pub aromatic_atom_ids: Vec<u32>,
    pub antiaromatic_atom_ids: Vec<u32>,
    pub fmo: Option<HmoFmoReportCore>,
}

fn round3_h(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// Analyze 3..7-membered chordless Hückel (4n+2) / anti-Hückel (4n) rings and
/// Streitwieser heteroatom HMO frontier orbitals (HOMO/LUMO) matching `propertyReactivityEngine.ts`.
pub fn analyze_huckel_rings_and_fmo_core(graph: &ChemGraph) -> HuckelRingsAndFmoCore {
    use std::collections::VecDeque;
    let amap: HashMap<u32, &AtomNode> = graph.atoms.iter().map(|a| (a.id, a)).collect();
    let mut adj: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        adj.entry(b.from).or_default().push((b.to, b.order));
        adj.entry(b.to).or_default().push((b.from, b.order));
    }

    let is_ring_atom_conjugable = |a: &AtomNode, ring_set: &HashSet<u32>| -> (bool, i32, bool) {
        let nbs = adj.get(&a.id).map(Vec::as_slice).unwrap_or(&[]);
        let has_ring_unsat = nbs.iter().any(|(to, ord)| ring_set.contains(to) && *ord >= 2);
        let has_exo_double = nbs.iter().any(|(to, ord)| !ring_set.contains(to) && *ord >= 2);
        let ring_edges = nbs.iter().filter(|(to, _)| ring_set.contains(to)).count();
        let heavy_deg = nbs
            .iter()
            .filter(|(to, _)| amap.get(to).map(|x| x.atomic_num != 1).unwrap_or(false))
            .count();
        match a.atomic_num {
            6 => {
                if has_ring_unsat {
                    (true, 1, has_exo_double)
                } else if a.formal_charge < 0 {
                    (true, 2, has_exo_double)
                } else if a.formal_charge > 0 {
                    (true, 0, has_exo_double)
                } else if has_exo_double {
                    (true, 0, true)
                } else {
                    (false, 0, false)
                }
            }
            5 => (true, 0, has_exo_double),
            7 => {
                if has_ring_unsat {
                    (true, 1, has_exo_double)
                } else if a.formal_charge == 0 && heavy_deg <= 3 {
                    (true, 2, has_exo_double)
                } else {
                    (false, 0, false)
                }
            }
            8 | 16 => {
                if has_ring_unsat && a.formal_charge > 0 {
                    (true, 1, has_exo_double)
                } else if a.formal_charge == 0 && ring_edges == 2 && !has_exo_double {
                    (true, 2, false)
                } else {
                    (false, 0, false)
                }
            }
            _ => (false, 0, false),
        }
    };

    let mut rings: Vec<HuckelRingReportCore> = Vec::new();
    let mut aromatic_ids: HashSet<u32> = HashSet::new();
    let mut antiaromatic_ids: HashSet<u32> = HashSet::new();
    let mut seen_keys: HashSet<Vec<u32>> = HashSet::new();

    let mut atom_ids: Vec<u32> = graph
        .atoms
        .iter()
        .filter(|a| a.atomic_num != 1 && adj.get(&a.id).map(Vec::len).unwrap_or(0) >= 2)
        .map(|a| a.id)
        .collect();
    atom_ids.sort();

    fn dfs_rings(
        start: u32,
        cur: u32,
        depth: usize,
        path: &mut Vec<u32>,
        adj: &HashMap<u32, Vec<(u32, u8)>>,
        seen_keys: &mut HashSet<Vec<u32>>,
        out_paths: &mut Vec<Vec<u32>>,
    ) {
        let Some(nbs) = adj.get(&cur) else { return; };
        for &(next, _) in nbs {
            if next == start && depth >= 3 {
                let mut sorted = path.clone();
                sorted.sort();
                if seen_keys.contains(&sorted) {
                    continue;
                }
                let mut has_chord = false;
                let plen = path.len();
                for i in 0..plen {
                    if has_chord {
                        break;
                    }
                    for j in (i + 2)..plen {
                        if i == 0 && j == plen - 1 {
                            continue;
                        }
                        if adj
                            .get(&path[i])
                            .map(|xs| xs.iter().any(|(to, _)| *to == path[j]))
                            .unwrap_or(false)
                        {
                            has_chord = true;
                            break;
                        }
                    }
                }
                if !has_chord {
                    seen_keys.insert(sorted);
                    out_paths.push(path.clone());
                }
                continue;
            }
            if depth < 7 && next > start && !path.contains(&next) {
                path.push(next);
                dfs_rings(start, next, depth + 1, path, adj, seen_keys, out_paths);
                path.pop();
            }
        }
    }

    let mut ring_paths: Vec<Vec<u32>> = Vec::new();
    for start in atom_ids {
        let mut path = vec![start];
        dfs_rings(start, start, 1, &mut path, &adj, &mut seen_keys, &mut ring_paths);
    }

    for path in ring_paths {
        let ring_set: HashSet<u32> = path.iter().copied().collect();
        let mut all_conj = true;
        let mut pi_sum = 0i32;
        let mut exo_double_count = 0usize;
        for &id in &path {
            let Some(atom) = amap.get(&id) else {
                all_conj = false;
                break;
            };
            let (ok, pi_e, exo) = is_ring_atom_conjugable(atom, &ring_set);
            if !ok {
                all_conj = false;
                break;
            }
            pi_sum += pi_e;
            if exo {
                exo_double_count += 1;
            }
        }
        if !all_conj {
            continue;
        }
        let (classification, rule_label) = if pi_sum >= 2 && (pi_sum - 2) % 4 == 0 && exo_double_count <= 1 {
            for &id in &path {
                aromatic_ids.insert(id);
            }
            (
                "aromatic".to_string(),
                format!("Hückel 4n+2 芳香环 ({pi_sum}π, n={})", (pi_sum - 2) / 4),
            )
        } else if pi_sum >= 4 && pi_sum % 4 == 0 && exo_double_count == 0 {
            for &id in &path {
                antiaromatic_ids.insert(id);
            }
            (
                "antiaromatic".to_string(),
                format!("反休克尔 4n 反芳香环 ({pi_sum}π, n={})", pi_sum / 4),
            )
        } else {
            let lbl = if exo_double_count > 0 {
                format!("{pi_sum}π 交叉共轭非芳香环")
            } else {
                format!("{pi_sum}π 非芳香环")
            };
            ("nonaromatic".to_string(), lbl)
        };
        rings.push(HuckelRingReportCore {
            ring_size: path.len(),
            atom_ids: path,
            pi_electrons: pi_sum,
            classification,
            rule_label,
        });
    }

    // Fallback: include order == 4 aromatic bonds if present
    for b in &graph.bonds {
        if b.order == 4 {
            aromatic_ids.insert(b.from);
            aromatic_ids.insert(b.to);
        }
    }

    // Also include Rust ring perceiver aromatic atoms (covers fused 10π naphthalene/azulene etc.)
    let topo = crate::topology::MolTopology::from_graph(graph);
    let ring_info = crate::rings::perceive_rings_and_aromaticity(graph, &topo);
    for (idx, a) in graph.atoms.iter().enumerate() {
        if ring_info.atom_is_aromatic.get(idx).copied().unwrap_or(false) {
            aromatic_ids.insert(a.id);
        }
    }

    // --- Streitwieser heteroatom HMO/FMO ---
    let mut unsat_set: HashSet<u32> = HashSet::new();
    for b in &graph.bonds {
        if b.order >= 2 {
            if let Some(a1) = amap.get(&b.from) {
                if matches!(a1.atomic_num, 5 | 6 | 7 | 8 | 16) {
                    unsat_set.insert(a1.id);
                }
            }
            if let Some(a2) = amap.get(&b.to) {
                if matches!(a2.atomic_num, 5 | 6 | 7 | 8 | 16) {
                    unsat_set.insert(a2.id);
                }
            }
        }
    }
    for &id in &aromatic_ids {
        unsat_set.insert(id);
    }

    let fmo = if unsat_set.len() < 2 {
        None
    } else {
        let mut pi_set = unsat_set.clone();
        for &id in &unsat_set {
            if let Some(nbs) = adj.get(&id) {
                for &(to, _) in nbs {
                    if pi_set.contains(&to) {
                        continue;
                    }
                    if let Some(nb) = amap.get(&to) {
                        if matches!(nb.atomic_num, 7 | 8 | 16) && nb.formal_charge <= 0 {
                            pi_set.insert(nb.id);
                        }
                    }
                }
            }
        }

        let mut visited: HashSet<u32> = HashSet::new();
        let mut best_comp: Vec<u32> = Vec::new();
        let mut sorted_pi: Vec<u32> = pi_set.iter().copied().collect();
        sorted_pi.sort();
        for id in sorted_pi {
            if !visited.insert(id) {
                continue;
            }
            let mut comp = Vec::new();
            let mut q = VecDeque::new();
            q.push_back(id);
            while let Some(cur) = q.pop_front() {
                comp.push(cur);
                if let Some(nbs) = adj.get(&cur) {
                    for &(to, _) in nbs {
                        if pi_set.contains(&to) && visited.insert(to) {
                            q.push_back(to);
                        }
                    }
                }
            }
            if comp.len() > best_comp.len() {
                best_comp = comp;
            }
        }
        if best_comp.len() < 2 || best_comp.len() > 24 {
            None
        } else {
            let n = best_comp.len();
            let idx_map: HashMap<u32, usize> = best_comp.iter().enumerate().map(|(i, &id)| (id, i)).collect();
            let mut h_mat = vec![vec![0.0_f64; n]; n];
            let mut total_pi_e = 0i32;

            for (i, &aid) in best_comp.iter().enumerate() {
                let Some(a) = amap.get(&aid) else { continue; };
                let in_unsat = unsat_set.contains(&a.id);
                let (h_x, pi_e) = match a.atomic_num {
                    6 => (
                        if a.formal_charge < 0 { -0.5 } else if a.formal_charge > 0 { 0.5 } else { 0.0 },
                        if a.formal_charge < 0 { 2 } else if a.formal_charge > 0 { 0 } else { 1 },
                    ),
                    7 => {
                        let has_pi_bond = adj
                            .get(&a.id)
                            .map(|xs| xs.iter().any(|(to, ord)| *ord >= 2 && idx_map.contains_key(to)))
                            .unwrap_or(false)
                            || aromatic_ids.contains(&a.id);
                        if in_unsat && has_pi_bond { (0.5, 1) } else { (1.5, 2) }
                    }
                    8 => {
                        let has_dbl = adj
                            .get(&a.id)
                            .map(|xs| xs.iter().any(|(to, ord)| *ord >= 2 && idx_map.contains_key(to)))
                            .unwrap_or(false);
                        if in_unsat && has_dbl { (1.0, 1) } else { (2.0, 2) }
                    }
                    16 => if in_unsat { (0.5, 1) } else { (1.0, 2) },
                    5 => (-1.0, 0),
                    _ => (0.0, 1),
                };
                h_mat[i][i] = h_x;
                total_pi_e += pi_e;
            }
            for b in &graph.bonds {
                let (Some(&i), Some(&j)) = (idx_map.get(&b.from), idx_map.get(&b.to)) else { continue; };
                let (Some(a1), Some(a2)) = (amap.get(&b.from), amap.get(&b.to)) else { continue; };
                let (z1, z2) = (a1.atomic_num, a2.atomic_num);
                let k_xy = if z1 == 6 && z2 == 6 {
                    1.0
                } else if (z1 == 6 && z2 == 8) || (z1 == 8 && z2 == 6) || (z1 == 6 && z2 == 7) || (z1 == 7 && z2 == 6) {
                    if b.order >= 2 { 1.0 } else { 0.8 }
                } else if z1 == 16 || z2 == 16 {
                    0.7
                } else {
                    1.0
                };
                h_mat[i][j] = k_xy;
                h_mat[j][i] = k_xy;
            }

            let eig = jacobi_eigen_solver(&h_mat, 6, 1e-8);
            let occ_count = (total_pi_e / 2).max(1).min(n as i32) as usize;
            let homo_idx = occ_count - 1;
            let lumo_idx = if occ_count < n { occ_count } else { n - 1 };
            let homo_e = round3_h(eig.eigenvalues[homo_idx]);
            let lumo_e = round3_h(eig.eigenvalues[lumo_idx]);
            let gap = round3_h((homo_e - lumo_e).max(0.0));

            let mut homo_coeffs_sq = HashMap::new();
            let mut lumo_coeffs_sq = HashMap::new();
            let mut top_homo_atom_id = None;
            let mut top_homo_val = -1.0_f64;
            let mut top_lumo_atom_id = None;
            let mut top_lumo_val = -1.0_f64;
            for (i, &aid) in best_comp.iter().enumerate() {
                let hc = round3_h(eig.eigenvectors[homo_idx][i].powi(2));
                let lc = round3_h(eig.eigenvectors[lumo_idx][i].powi(2));
                homo_coeffs_sq.insert(aid, hc);
                lumo_coeffs_sq.insert(aid, lc);
                if hc > top_homo_val {
                    top_homo_val = hc;
                    top_homo_atom_id = Some(aid);
                }
                if lc > top_lumo_val {
                    top_lumo_val = lc;
                    top_lumo_atom_id = Some(aid);
                }
            }
            Some(HmoFmoReportCore {
                pi_atom_ids: best_comp,
                pi_electrons: total_pi_e,
                homo_energy_beta: homo_e,
                lumo_energy_beta: lumo_e,
                homo_lumo_gap_beta: gap,
                homo_coeffs_sq,
                lumo_coeffs_sq,
                top_homo_atom_id,
                top_lumo_atom_id,
            })
        }
    };

    let mut arom_vec: Vec<u32> = aromatic_ids.into_iter().collect();
    arom_vec.sort();
    let mut anti_vec: Vec<u32> = antiaromatic_ids.into_iter().collect();
    anti_vec.sort();
    HuckelRingsAndFmoCore {
        rings,
        aromatic_atom_ids: arom_vec,
        antiaromatic_atom_ids: anti_vec,
        fmo,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn benzene_huckel_is_aromatic_with_2_beta_deloc() {
        let g = parse_smiles("c1ccccc1", "bz").expect("bz");
        let r = solve_huckel_mo_core(&g);
        assert!(r.has_pi_system);
        assert_eq!(r.total_pi_electrons, 6);
        assert_eq!(r.aromaticity, "aromatic");
        assert!((r.delocalization_energy_beta - 2.0).abs() < 0.05);
    }
}
