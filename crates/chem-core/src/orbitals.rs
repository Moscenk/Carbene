//! Pure-Rust Extended Hückel Theory (EHT) all-valence molecular orbital solver
//! and zero-copy 3D Slater volumetric grid evaluator.
//!
//! Uses exact prolate-spheroidal Slater-type orbital (STO) overlap integrals
//! (Mulliken/Roothaan auxiliary functions `A_k`, `B_k`) with exact bivariate
//! polynomial expansion over `(xi, eta)`, Wolfsberg–Helmholz Hamiltonian
//! (`K = 1.75`), Löwdin symmetric orthogonalization `S^{-1/2}`, and a cyclic
//! Jacobi symmetric eigensolver. Zero external crates, zero production `.unwrap()`.

use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use crate::conformer_3d::generate_3d_conformer;
use crate::graph::{AtomNode, ChemGraph};

const ANG_TO_BOHR: f64 = 1.889_725_988_6;
const WOLFSBERG_K: f64 = 1.75;
const MAX_BASIS_SIZE: usize = 180;
const PI: f64 = std::f64::consts::PI;

#[derive(Debug, Clone, Copy)]
struct ElementEhtParams {
    valence_e: i32,
    n_shell: usize,
    h_s: f64,
    zeta_s: f64,
    has_p: bool,
    h_p: f64,
    zeta_p: f64,
}

fn eht_params(z: u8) -> ElementEhtParams {
    // Standard Hoffmann / Alvarez Extended Hückel VSIP (eV) and Slater exponents (Bohr^-1)
    match z {
        1 => ElementEhtParams { valence_e: 1, n_shell: 1, h_s: -13.6, zeta_s: 1.30, has_p: false, h_p: 0.0, zeta_p: 1.0 },
        3 => ElementEhtParams { valence_e: 1, n_shell: 2, h_s: -5.4, zeta_s: 0.65, has_p: true, h_p: -3.5, zeta_p: 0.65 },
        4 => ElementEhtParams { valence_e: 2, n_shell: 2, h_s: -10.0, zeta_s: 0.975, has_p: true, h_p: -6.0, zeta_p: 0.975 },
        5 => ElementEhtParams { valence_e: 3, n_shell: 2, h_s: -15.2, zeta_s: 1.30, has_p: true, h_p: -8.5, zeta_p: 1.30 },
        6 => ElementEhtParams { valence_e: 4, n_shell: 2, h_s: -21.4, zeta_s: 1.625, has_p: true, h_p: -11.4, zeta_p: 1.625 },
        7 => ElementEhtParams { valence_e: 5, n_shell: 2, h_s: -26.0, zeta_s: 1.95, has_p: true, h_p: -13.4, zeta_p: 1.95 },
        8 => ElementEhtParams { valence_e: 6, n_shell: 2, h_s: -32.3, zeta_s: 2.275, has_p: true, h_p: -14.8, zeta_p: 2.275 },
        9 => ElementEhtParams { valence_e: 7, n_shell: 2, h_s: -40.0, zeta_s: 2.425, has_p: true, h_p: -18.1, zeta_p: 2.425 },
        11 => ElementEhtParams { valence_e: 1, n_shell: 3, h_s: -5.1, zeta_s: 0.733, has_p: true, h_p: -3.0, zeta_p: 0.733 },
        12 => ElementEhtParams { valence_e: 2, n_shell: 3, h_s: -9.0, zeta_s: 0.95, has_p: true, h_p: -4.5, zeta_p: 0.95 },
        13 => ElementEhtParams { valence_e: 3, n_shell: 3, h_s: -12.3, zeta_s: 1.167, has_p: true, h_p: -6.5, zeta_p: 1.167 },
        14 => ElementEhtParams { valence_e: 4, n_shell: 3, h_s: -17.3, zeta_s: 1.383, has_p: true, h_p: -9.2, zeta_p: 1.383 },
        15 => ElementEhtParams { valence_e: 5, n_shell: 3, h_s: -18.6, zeta_s: 1.60, has_p: true, h_p: -14.0, zeta_p: 1.60 },
        16 => ElementEhtParams { valence_e: 6, n_shell: 3, h_s: -20.0, zeta_s: 1.817, has_p: true, h_p: -13.3, zeta_p: 1.817 },
        17 => ElementEhtParams { valence_e: 7, n_shell: 3, h_s: -26.3, zeta_s: 2.033, has_p: true, h_p: -14.2, zeta_p: 2.033 },
        35 => ElementEhtParams { valence_e: 7, n_shell: 4, h_s: -22.07, zeta_s: 2.588, has_p: true, h_p: -13.1, zeta_p: 2.131 },
        53 => ElementEhtParams { valence_e: 7, n_shell: 4, h_s: -18.0, zeta_s: 2.679, has_p: true, h_p: -12.7, zeta_p: 2.322 },
        _ => {
            let ve = match z {
                19 | 37 | 55 => 1,
                20 | 38 | 56 => 2,
                34 => 6,
                _ => 4,
            };
            ElementEhtParams { valence_e: ve, n_shell: 3, h_s: -15.0, zeta_s: 1.5, has_p: true, h_p: -8.0, zeta_p: 1.5 }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AoKind {
    S,
    Px,
    Py,
    Pz,
}

#[derive(Debug, Clone)]
struct BasisFunc {
    atom_idx: usize,
    orig_atom_id: Option<u32>,
    n: usize,
    kind: AoKind,
    zeta: f64,
    h_ii: f64,
    rad_norm: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoAtomContrib {
    pub atom_id: u32,
    pub atomic_num: u8,
    pub weight: f64,
    pub dominant_phase: i8,
    pub p_weight: f64,
    pub s_weight: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoLevelSummary {
    pub index: usize,
    pub label: String,
    pub energy_ev: f64,
    pub occupancy: u8,
    pub character: String,
    pub atom_contribs: Vec<MoAtomContrib>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EhtMoReport {
    pub basis_size: usize,
    pub total_electrons: i32,
    pub homo_index: Option<usize>,
    pub lumo_index: Option<usize>,
    pub homo_energy_ev: Option<f64>,
    pub lumo_energy_ev: Option<f64>,
    pub homo_lumo_gap_ev: Option<f64>,
    pub levels: Vec<MoLevelSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoAtomBohr {
    pub atomic_num: u8,
    pub pos_bohr: [f64; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoVolumetricGrid {
    pub orbital_index: usize,
    pub label: String,
    pub energy_ev: f64,
    pub nx: usize,
    pub ny: usize,
    pub nz: usize,
    pub origin_bohr: [f64; 3],
    pub step_bohr: [f64; 3],
    pub suggested_isovalue: f32,
    pub atoms_bohr: Vec<MoAtomBohr>,
    pub values: Vec<f32>,
}

fn factorial_f64(k: usize) -> f64 {
    let mut acc = 1.0f64;
    for i in 2..=k {
        acc *= i as f64;
    }
    acc
}

fn slater_rad_norm(n: usize, zeta: f64) -> f64 {
    (2.0 * zeta).powf(n as f64 + 0.5) / factorial_f64(2 * n).sqrt()
}

/// Auxiliary integral A_k(p) = \int_1^\infty x^k e^{-px} dx
fn aux_a(max_k: usize, p: f64) -> Vec<f64> {
    let mut a = vec![0.0; max_k + 1];
    let p_safe = p.max(1e-6);
    let ep = (-p_safe).exp();
    a[0] = ep / p_safe;
    for k in 1..=max_k {
        a[k] = (ep + (k as f64) * a[k - 1]) / p_safe;
    }
    a
}

/// Auxiliary integral B_k(pt) = \int_{-1}^1 y^k e^{-pt*y} dy (series for small |pt|, stable recurrence otherwise)
fn aux_b(max_k: usize, pt: f64) -> Vec<f64> {
    let mut b = vec![0.0; max_k + 1];
    if pt.abs() < 0.08 {
        for k in 0..=max_k {
            let mut sum = 0.0;
            let mut term = 1.0; // (-pt)^m / m!
            for m in 0..=16 {
                if (k + m) % 2 == 0 {
                    sum += term * 2.0 / ((k + m + 1) as f64);
                }
                term *= -pt / ((m + 1) as f64);
            }
            b[k] = sum;
        }
        return b;
    }
    let e_pos = pt.exp();
    let e_neg = (-pt).exp();
    b[0] = (e_pos - e_neg) / pt;
    for k in 1..=max_k {
        let sign = if k % 2 == 0 { 1.0 } else { -1.0 };
        b[k] = (sign * e_pos - e_neg + (k as f64) * b[k - 1]) / pt;
    }
    b
}

/// Sparse bivariate polynomial in (xi, eta), represented as flat array [(i, j, coeff)]
fn poly_mul(a: &[(usize, usize, f64)], b: &[(usize, usize, f64)]) -> Vec<(usize, usize, f64)> {
    let mut acc: HashMap<(usize, usize), f64> = HashMap::new();
    for &(i1, j1, c1) in a {
        for &(i2, j2, c2) in b {
            let entry = acc.entry((i1 + i2, j1 + j2)).or_insert(0.0);
            *entry += c1 * c2;
        }
    }
    acc.into_iter()
        .filter(|(_, c)| c.abs() > 1e-15)
        .map(|((i, j), c)| (i, j, c))
        .collect()
}

fn poly_pow(base: &[(usize, usize, f64)], exp: usize) -> Vec<(usize, usize, f64)> {
    let mut res = vec![(0, 0, 1.0)];
    for _ in 0..exp {
        res = poly_mul(&res, base);
    }
    res
}

fn integrate_xi_eta(poly: &[(usize, usize, f64)], p: f64, pt: f64) -> f64 {
    let max_i = poly.iter().map(|&(i, _, _)| i).max().unwrap_or(0);
    let max_j = poly.iter().map(|&(_, j, _)| j).max().unwrap_or(0);
    let a = aux_a(max_i, p);
    let b = aux_b(max_j, pt);
    let mut sum = 0.0;
    for &(i, j, c) in poly {
        sum += c * a[i] * b[j];
    }
    sum
}

/// Exact canonical diatomic Slater overlap along +Z axis (atom 1 at 0, atom 2 at +R).
/// Modes: 0=(s,s), 1=(s,pz), 2=(pz,s), 3=(pz,pz), 4=(px,px / py,py)
fn slater_overlap_canonical(
    n1: usize,
    z1: f64,
    n2: usize,
    z2: f64,
    r_bohr: f64,
    mode: u8,
) -> f64 {
    if r_bohr < 1e-6 {
        return match mode {
            0 | 3 | 4 if n1 == n2 && (z1 - z2).abs() < 1e-6 => 1.0,
            _ => 0.0,
        };
    }
    let half_r = 0.5 * r_bohr;
    let p = 0.5 * (z1 + z2) * r_bohr;
    let t = (z1 - z2) / (z1 + z2);
    if p > 36.0 {
        return 0.0;
    }

    let ang_norm = match mode {
        0 => (1.0 / (4.0 * PI)) * (2.0 * PI),
        1 | 2 => (3.0f64.sqrt() / (4.0 * PI)) * (2.0 * PI),
        3 => (3.0 / (4.0 * PI)) * (2.0 * PI),
        _ => (3.0 / (4.0 * PI)) * PI, // \int cos^2(phi) dphi = pi
    };

    // Powers of r1/half_r = (xi + eta) and r2/half_r = (xi - eta)
    let e1 = match mode {
        0 | 1 => n1.saturating_sub(1),
        _ => n1.saturating_sub(2),
    };
    let e2 = match mode {
        0 | 2 => n2.saturating_sub(1),
        _ => n2.saturating_sub(2),
    };
    let r_pow_total = e1 + e2 + match mode {
        0 => 0,
        1 | 2 => 1,
        _ => 2,
    } + 3; // Jacobian (R/2)^3

    let p_r1 = poly_pow(&[(1, 0, 1.0), (0, 1, 1.0)], e1);
    let p_r2 = poly_pow(&[(1, 0, 1.0), (0, 1, -1.0)], e2);
    let jac = [(2, 0, 1.0), (0, 2, -1.0)]; // xi^2 - eta^2

    let mut poly = poly_mul(&p_r1, &p_r2);
    poly = poly_mul(&poly, &jac);

    let extra = match mode {
        0 => vec![(0, 0, 1.0)],
        // z2 = half_r * (xi*eta - 1)
        1 => vec![(1, 1, 1.0), (0, 0, -1.0)],
        // z1 = half_r * (xi*eta + 1)
        2 => vec![(1, 1, 1.0), (0, 0, 1.0)],
        // z1*z2 = half_r^2 * (xi^2*eta^2 - 1)
        3 => vec![(2, 2, 1.0), (0, 0, -1.0)],
        // rho^2 = half_r^2 * (xi^2 - 1)(1 - eta^2) = -xi^2*eta^2 + xi^2 + eta^2 - 1
        _ => vec![(2, 2, -1.0), (2, 0, 1.0), (0, 2, 1.0), (0, 0, -1.0)],
    };
    poly = poly_mul(&poly, &extra);

    let integral = integrate_xi_eta(&poly, p, p * t);
    let pref = slater_rad_norm(n1, z1) * slater_rad_norm(n2, z2) * ang_norm * half_r.powi(r_pow_total as i32);
    pref * integral
}

fn compute_ao_overlap(
    bf1: &BasisFunc,
    p1: [f64; 3],
    bf2: &BasisFunc,
    p2: [f64; 3],
) -> f64 {
    if bf1.atom_idx == bf2.atom_idx {
        return if bf1.kind == bf2.kind { 1.0 } else { 0.0 };
    }
    let dx = p2[0] - p1[0];
    let dy = p2[1] - p1[1];
    let dz = p2[2] - p1[2];
    let r = (dx * dx + dy * dy + dz * dz).sqrt();
    if r > 14.0 || r < 1e-6 {
        return 0.0;
    }
    let l = dx / r;
    let m = dy / r;
    let n = dz / r;

    let d1 = match bf1.kind {
        AoKind::Px => [1.0, 0.0, 0.0],
        AoKind::Py => [0.0, 1.0, 0.0],
        AoKind::Pz => [0.0, 0.0, 1.0],
        AoKind::S => [0.0, 0.0, 0.0],
    };
    let d2 = match bf2.kind {
        AoKind::Px => [1.0, 0.0, 0.0],
        AoKind::Py => [0.0, 1.0, 0.0],
        AoKind::Pz => [0.0, 0.0, 1.0],
        AoKind::S => [0.0, 0.0, 0.0],
    };

    match (bf1.kind, bf2.kind) {
        (AoKind::S, AoKind::S) => slater_overlap_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 0),
        (AoKind::S, _) => {
            let s_sp = slater_overlap_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 1);
            let proj = d2[0] * l + d2[1] * m + d2[2] * n;
            proj * s_sp
        }
        (_, AoKind::S) => {
            let s_ps = slater_overlap_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 2);
            let proj = d1[0] * l + d1[1] * m + d1[2] * n;
            proj * s_ps
        }
        _ => {
            let s_sig = slater_overlap_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 3);
            let s_pi = slater_overlap_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 4);
            let p1_sig = d1[0] * l + d1[1] * m + d1[2] * n;
            let p2_sig = d2[0] * l + d2[1] * m + d2[2] * n;
            let dot = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
            p1_sig * p2_sig * s_sig + (dot - p1_sig * p2_sig) * s_pi
        }
    }
}

/// Cyclic Jacobi symmetric matrix eigensolver: returns `(eigenvalues, eigenvectors_as_cols)`
fn jacobi_eigen_sym(mat: &[f64], n: usize) -> (Vec<f64>, Vec<f64>) {
    let mut a = mat.to_vec();
    let mut v = vec![0.0; n * n];
    for i in 0..n {
        v[i * n + i] = 1.0;
    }
    if n <= 1 {
        let e = if n == 1 { vec![a[0]] } else { Vec::new() };
        return (e, v);
    }

    let max_sweeps = 60;
    for _ in 0..max_sweeps {
        let mut max_off = 0.0f64;
        for p in 0..n {
            for q in (p + 1)..n {
                let apq = a[p * n + q];
                let abs_apq = apq.abs();
                if abs_apq > max_off {
                    max_off = abs_apq;
                }
                if abs_apq < 1e-11 {
                    continue;
                }
                let app = a[p * n + p];
                let aqq = a[q * n + q];
                let tau = (aqq - app) / (2.0 * apq);
                let t = if tau >= 0.0 {
                    1.0 / (tau + (1.0 + tau * tau).sqrt())
                } else {
                    -1.0 / (-tau + (1.0 + tau * tau).sqrt())
                };
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = t * c;

                a[p * n + p] = app - t * apq;
                a[q * n + q] = aqq + t * apq;
                a[p * n + q] = 0.0;
                a[q * n + p] = 0.0;

                for k in 0..n {
                    if k == p || k == q {
                        continue;
                    }
                    let akp = a[k * n + p];
                    let akq = a[k * n + q];
                    a[k * n + p] = c * akp - s * akq;
                    a[p * n + k] = a[k * n + p];
                    a[k * n + q] = s * akp + c * akq;
                    a[q * n + k] = a[k * n + q];
                }
                for k in 0..n {
                    let vkp = v[k * n + p];
                    let vkq = v[k * n + q];
                    v[k * n + p] = c * vkp - s * vkq;
                    v[k * n + q] = s * vkp + c * vkq;
                }
            }
        }
        if max_off < 1e-10 {
            break;
        }
    }

    let evals = (0..n).map(|i| a[i * n + i]).collect();
    (evals, v)
}

fn mat_mul(a: &[f64], b: &[f64], n: usize) -> Vec<f64> {
    let mut c = vec![0.0; n * n];
    for i in 0..n {
        for k in 0..n {
            let aik = a[i * n + k];
            if aik.abs() < 1e-15 {
                continue;
            }
            for j in 0..n {
                c[i * n + j] += aik * b[k * n + j];
            }
        }
    }
    c
}

#[derive(Debug, Clone)]
struct WorkAtom {
    orig_id: Option<u32>,
    atomic_num: u8,
    pos_bohr: [f64; 3],
}

fn normalize3(v: [f64; 3]) -> [f64; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if l < 1e-8 {
        [1.0, 0.0, 0.0]
    } else {
        [v[0] / l, v[1] / l, v[2] / l]
    }
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn build_explicit_h_atoms_bohr(graph: &ChemGraph) -> Vec<WorkAtom> {
    let mut work = graph.clone();
    let mut has_valid_3d = work.atoms.iter().filter(|a| a.atomic_num > 0).all(|a| a.pos_3d.is_some())
        && (work.atoms.len() <= 1
            || work.atoms.iter().any(|a| {
                if let Some(p) = a.pos_3d {
                    p[0].abs() + p[1].abs() + p[2].abs() > 1e-3
                } else {
                    false
                }
            }));
    if has_valid_3d && !work.bonds.is_empty() {
        let pos3_map: HashMap<u32, [f64; 3]> = work
            .atoms
            .iter()
            .filter(|a| a.atomic_num > 0)
            .filter_map(|a| a.pos_3d.map(|p| (a.id, p)))
            .collect();
        let mut sum_d3 = 0.0f64;
        let mut cnt_d3 = 0usize;
        for b in &work.bonds {
            if let (Some(&p1), Some(&p2)) = (pos3_map.get(&b.from), pos3_map.get(&b.to)) {
                let d = ((p2[0] - p1[0]).powi(2)
                    + (p2[1] - p1[1]).powi(2)
                    + (p2[2] - p1[2]).powi(2))
                .sqrt();
                if d.is_finite() {
                    sum_d3 += d;
                    cnt_d3 += 1;
                }
            }
        }
        if cnt_d3 > 0 {
            let avg_d3 = sum_d3 / cnt_d3 as f64;
            if avg_d3 < 0.4 || avg_d3 > 4.5 {
                has_valid_3d = false;
                for a in &mut work.atoms {
                    a.pos_3d = None;
                }
            }
        }
    }
    if !has_valid_3d && !work.atoms.is_empty() {
        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        let mut min_y = f64::INFINITY;
        let mut max_y = f64::NEG_INFINITY;
        for a in &work.atoms {
            if a.atomic_num == 0 {
                continue;
            }
            min_x = min_x.min(a.pos_2d[0]);
            max_x = max_x.max(a.pos_2d[0]);
            min_y = min_y.min(a.pos_2d[1]);
            max_y = max_y.max(a.pos_2d[1]);
        }
        let spread = (max_x - min_x).max(max_y - min_y);
        if work.atoms.len() > 1 && (!spread.is_finite() || spread < 1e-2) {
            crate::layout_2d::generate_2d_coords(&mut work);
        }
        if !work.bonds.is_empty() {
            let pos2_map: HashMap<u32, [f64; 2]> = work
                .atoms
                .iter()
                .filter(|a| a.atomic_num > 0)
                .map(|a| (a.id, a.pos_2d))
                .collect();
            let mut sum_d2 = 0.0f64;
            let mut cnt_d2 = 0usize;
            for b in &work.bonds {
                if let (Some(&p1), Some(&p2)) = (pos2_map.get(&b.from), pos2_map.get(&b.to)) {
                    let d = (p2[0] - p1[0]).hypot(p2[1] - p1[1]);
                    if d.is_finite() && d > 1e-4 {
                        sum_d2 += d;
                        cnt_d2 += 1;
                    }
                }
            }
            if cnt_d2 > 0 {
                let avg_2d = sum_d2 / cnt_d2 as f64;
                if avg_2d > 3.5 || (avg_2d > 1e-4 && avg_2d < 0.35) {
                    let mut cx = 0.0f64;
                    let mut cy = 0.0f64;
                    let mut n_real = 0usize;
                    for a in &work.atoms {
                        if a.atomic_num > 0 {
                            cx += a.pos_2d[0];
                            cy += a.pos_2d[1];
                            n_real += 1;
                        }
                    }
                    if n_real > 0 {
                        cx /= n_real as f64;
                        cy /= n_real as f64;
                    }
                    let scale = 1.45 / avg_2d;
                    for a in &mut work.atoms {
                        a.pos_2d = [(a.pos_2d[0] - cx) * scale, (a.pos_2d[1] - cy) * scale];
                    }
                }
            }
        }
        let _ = generate_3d_conformer(&mut work, 160);
    }

    let mut atoms = Vec::with_capacity(work.atoms.len() * 2);
    let mut id_to_pos: HashMap<u32, [f64; 3]> = HashMap::new();
    for a in &work.atoms {
        if a.atomic_num == 0 {
            continue;
        }
        let p_ang = a.pos_3d.unwrap_or([a.pos_2d[0] / 46.0, a.pos_2d[1] / 46.0, 0.0]);
        id_to_pos.insert(a.id, p_ang);
        atoms.push(WorkAtom {
            orig_id: Some(a.id),
            atomic_num: a.atomic_num,
            pos_bohr: [p_ang[0] * ANG_TO_BOHR, p_ang[1] * ANG_TO_BOHR, p_ang[2] * ANG_TO_BOHR],
        });
    }

    let mut nbrs: HashMap<u32, Vec<[f64; 3]>> = HashMap::new();
    for b in &work.bonds {
        if let (Some(&p1), Some(&p2)) = (id_to_pos.get(&b.from), id_to_pos.get(&b.to)) {
            nbrs.entry(b.from).or_default().push(p2);
            nbrs.entry(b.to).or_default().push(p1);
        }
    }

    // Add missing implicit H atoms at clean ideal directions (angstrom bond lengths)
    for a in &work.atoms {
        if a.atomic_num <= 1 || a.implicit_h == 0 {
            continue;
        }
        let Some(&p0) = id_to_pos.get(&a.id) else { continue; };
        let h_len = match a.atomic_num {
            6 => 1.09,
            7 => 1.01,
            8 => 0.96,
            16 => 1.34,
            15 => 1.42,
            _ => 1.12,
        };
        let n_list = nbrs.get(&a.id).cloned().unwrap_or_default();
        let h_cnt = a.implicit_h as usize;
        let dirs: Vec<[f64; 3]> = if n_list.is_empty() {
            match h_cnt {
                1 => vec![[1.0, 0.0, 0.0]],
                2 => vec![[0.757, 0.653, 0.0], [-0.757, 0.653, 0.0]],
                3 => vec![[0.943, -0.333, 0.0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]],
                _ => vec![
                    normalize3([1.0, 1.0, 1.0]),
                    normalize3([1.0, -1.0, -1.0]),
                    normalize3([-1.0, 1.0, -1.0]),
                    normalize3([-1.0, -1.0, 1.0]),
                ],
            }
        } else if n_list.len() == 1 {
            let back = normalize3([p0[0] - n_list[0][0], p0[1] - n_list[0][1], p0[2] - n_list[0][2]]);
            let ref_v = if back[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] };
            let u = normalize3(cross3(back, ref_v));
            let v = normalize3(cross3(back, u));
            if h_cnt == 1 {
                vec![normalize3([back[0] * 0.5 + u[0] * 0.866, back[1] * 0.5 + u[1] * 0.866, back[2] * 0.5 + u[2] * 0.866])]
            } else {
                let (c_t, s_t) = if h_cnt == 2 { (0.5, 0.866) } else { (1.0 / 3.0, (8.0f64 / 9.0).sqrt()) };
                (0..h_cnt)
                    .map(|k| {
                        let ang = (k as f64) * 2.0 * PI / (h_cnt as f64);
                        let ca = ang.cos();
                        let sa = ang.sin();
                        normalize3([
                            back[0] * c_t + s_t * (ca * u[0] + sa * v[0]),
                            back[1] * c_t + s_t * (ca * u[1] + sa * v[1]),
                            back[2] * c_t + s_t * (ca * u[2] + sa * v[2]),
                        ])
                    })
                    .collect()
            }
        } else if n_list.len() == 2 {
            let d1 = normalize3([n_list[0][0] - p0[0], n_list[0][1] - p0[1], n_list[0][2] - p0[2]]);
            let d2 = normalize3([n_list[1][0] - p0[0], n_list[1][1] - p0[1], n_list[1][2] - p0[2]]);
            let bis = normalize3([-(d1[0] + d2[0]), -(d1[1] + d2[1]), -(d1[2] + d2[2])]);
            let perp = normalize3(cross3(d1, d2));
            if h_cnt == 1 {
                vec![bis]
            } else {
                vec![
                    normalize3([bis[0] * 0.577 + perp[0] * 0.816, bis[1] * 0.577 + perp[1] * 0.816, bis[2] * 0.577 + perp[2] * 0.816]),
                    normalize3([bis[0] * 0.577 - perp[0] * 0.816, bis[1] * 0.577 - perp[1] * 0.816, bis[2] * 0.577 - perp[2] * 0.816]),
                ]
            }
        } else {
            let mut sum = [0.0, 0.0, 0.0];
            for pn in &n_list {
                let d = normalize3([pn[0] - p0[0], pn[1] - p0[1], pn[2] - p0[2]]);
                sum[0] -= d[0];
                sum[1] -= d[1];
                sum[2] -= d[2];
            }
            vec![normalize3(sum)]
        };

        for d in dirs.into_iter().take(h_cnt) {
            atoms.push(WorkAtom {
                orig_id: None,
                atomic_num: 1,
                pos_bohr: [
                    (p0[0] + d[0] * h_len) * ANG_TO_BOHR,
                    (p0[1] + d[1] * h_len) * ANG_TO_BOHR,
                    (p0[2] + d[2] * h_len) * ANG_TO_BOHR,
                ],
            });
        }
    }
    atoms
}

struct EhtRawSolution {
    atoms: Vec<WorkAtom>,
    basis: Vec<BasisFunc>,
    energies: Vec<f64>,
    coeffs_col: Vec<f64>, // column-major [mu * n + mo] -> coeffs_col[mu * n + mo]
    total_electrons: i32,
}

fn solve_eht_raw(graph: &ChemGraph) -> Result<EhtRawSolution, String> {
    if graph.atoms.is_empty() {
        return Err("Empty molecule graph".to_string());
    }
    let atoms = build_explicit_h_atoms_bohr(graph);
    if atoms.is_empty() {
        return Err("No valid chemical atoms for EHT calculation".to_string());
    }

    let mut basis = Vec::new();
    let mut total_electrons: i32 = 0;
    for (idx, a) in atoms.iter().enumerate() {
        let p = eht_params(a.atomic_num);
        total_electrons += p.valence_e;
        basis.push(BasisFunc {
            atom_idx: idx,
            orig_atom_id: a.orig_id,
            n: p.n_shell,
            kind: AoKind::S,
            zeta: p.zeta_s,
            h_ii: p.h_s,
            rad_norm: slater_rad_norm(p.n_shell, p.zeta_s),
        });
        if p.has_p {
            for kind in [AoKind::Px, AoKind::Py, AoKind::Pz] {
                basis.push(BasisFunc {
                    atom_idx: idx,
                    orig_atom_id: a.orig_id,
                    n: p.n_shell,
                    kind,
                    zeta: p.zeta_p,
                    h_ii: p.h_p,
                    rad_norm: slater_rad_norm(p.n_shell, p.zeta_p),
                });
            }
        }
    }
    let net_charge: i32 = graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
    total_electrons = (total_electrons - net_charge).max(0);

    let n = basis.len();
    if n == 0 {
        return Err("Zero basis functions constructed".to_string());
    }
    if n > MAX_BASIS_SIZE {
        return Err(format!("Basis size {} exceeds built-in EHT limit {}", n, MAX_BASIS_SIZE));
    }

    // Build overlap S and Wolfsberg–Helmholz Hamiltonian H
    let mut s_mat = vec![0.0; n * n];
    let mut h_mat = vec![0.0; n * n];
    for i in 0..n {
        s_mat[i * n + i] = 1.0;
        h_mat[i * n + i] = basis[i].h_ii;
        for j in (i + 1)..n {
            let s_ij = compute_ao_overlap(
                &basis[i],
                atoms[basis[i].atom_idx].pos_bohr,
                &basis[j],
                atoms[basis[j].atom_idx].pos_bohr,
            );
            s_mat[i * n + j] = s_ij;
            s_mat[j * n + i] = s_ij;
            let h_ij = 0.5 * WOLFSBERG_K * s_ij * (basis[i].h_ii + basis[j].h_ii);
            h_mat[i * n + j] = h_ij;
            h_mat[j * n + i] = h_ij;
        }
    }

    // Löwdin orthogonalization: S = U diag(λ) U^T => S^{-1/2} = U diag(λ^{-1/2}) U^T
    let (s_evals, s_evecs) = jacobi_eigen_sym(&s_mat, n);
    let mut s_inv_half = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..n {
            let mut acc = 0.0;
            for k in 0..n {
                let lam = s_evals[k];
                if lam > 1e-4 {
                    acc += s_evecs[i * n + k] * s_evecs[j * n + k] / lam.sqrt();
                }
            }
            s_inv_half[i * n + j] = acc;
        }
    }

    let tmp = mat_mul(&s_inv_half, &h_mat, n);
    let h_ortho = mat_mul(&tmp, &s_inv_half, n);
    let (raw_evals, c_ortho) = jacobi_eigen_sym(&h_ortho, n);
    let raw_coeffs = mat_mul(&s_inv_half, &c_ortho, n);

    // Sort eigenmodes by ascending orbital energy
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&i, &j| raw_evals[i].total_cmp(&raw_evals[j]));

    let mut energies = vec![0.0; n];
    let mut coeffs_col = vec![0.0; n * n];
    for (new_mo, &old_mo) in order.iter().enumerate() {
        energies[new_mo] = raw_evals[old_mo];
        for mu in 0..n {
            coeffs_col[mu * n + new_mo] = raw_coeffs[mu * n + old_mo];
        }
    }

    Ok(EhtRawSolution {
        atoms,
        basis,
        energies,
        coeffs_col,
        total_electrons,
    })
}

fn estimate_plane_normal(atoms: &[WorkAtom]) -> [f64; 3] {
    let heavy: Vec<[f64; 3]> = atoms
        .iter()
        .filter(|a| a.atomic_num > 1)
        .map(|a| a.pos_bohr)
        .collect();
    if heavy.len() < 3 {
        return [0.0, 0.0, 1.0];
    }
    let p0 = heavy[0];
    let mut n_acc = [0.0, 0.0, 0.0];
    for i in 1..(heavy.len() - 1) {
        let u = [heavy[i][0] - p0[0], heavy[i][1] - p0[1], heavy[i][2] - p0[2]];
        let v = [heavy[i + 1][0] - p0[0], heavy[i + 1][1] - p0[1], heavy[i + 1][2] - p0[2]];
        let c = cross3(u, v);
        let mag = (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]).sqrt();
        if mag > 0.2 {
            let dot = n_acc[0] * c[0] + n_acc[1] * c[1] + n_acc[2] * c[2];
            let sgn = if dot < 0.0 { -1.0 } else { 1.0 };
            n_acc[0] += sgn * c[0];
            n_acc[1] += sgn * c[1];
            n_acc[2] += sgn * c[2];
        }
    }
    normalize3(n_acc)
}

fn build_mo_label(idx: usize, homo: Option<usize>, lumo: Option<usize>) -> String {
    if let Some(h) = homo {
        if idx == h {
            return "HOMO".to_string();
        }
        if idx < h && h - idx <= 3 {
            return format!("HOMO-{}", h - idx);
        }
    }
    if let Some(l) = lumo {
        if idx == l {
            return "LUMO".to_string();
        }
        if idx > l && idx - l <= 3 {
            return format!("LUMO+{}", idx - l);
        }
    }
    format!("MO #{}", idx + 1)
}

/// Solve all-valence Extended Hückel molecular orbitals for `graph`.
pub fn solve_eht_orbitals(graph: &ChemGraph) -> Result<EhtMoReport, String> {
    let sol = solve_eht_raw(graph)?;
    let n = sol.basis.len();
    let mut rem = sol.total_electrons;
    let mut occupancies = vec![0u8; n];
    for occ in occupancies.iter_mut() {
        if rem >= 2 {
            *occ = 2;
            rem -= 2;
        } else if rem == 1 {
            *occ = 1;
            rem = 0;
        } else {
            break;
        }
    }

    let homo_index = occupancies.iter().rposition(|&o| o > 0);
    let lumo_index = occupancies.iter().position(|&o| o == 0);
    let homo_energy_ev = homo_index.map(|i| sol.energies[i]);
    let lumo_energy_ev = lumo_index.map(|i| sol.energies[i]);
    let homo_lumo_gap_ev = match (homo_energy_ev, lumo_energy_ev) {
        (Some(h), Some(l)) => Some((l - h).max(0.0)),
        _ => None,
    };

    let p_norm = estimate_plane_normal(&sol.atoms);
    let mut orig_map: HashMap<u32, &AtomNode> = HashMap::new();
    for a in &graph.atoms {
        orig_map.insert(a.id, a);
    }

    let mut levels = Vec::with_capacity(n);
    for mo in 0..n {
        let mut s_tot = 0.0;
        let mut p_tot = 0.0;
        let mut pi_tot = 0.0;
        let mut per_atom: HashMap<u32, (f64, f64, f64, f64)> = HashMap::new(); // (tot, s, p, max_signed)

        for mu in 0..n {
            let bf = &sol.basis[mu];
            let c = sol.coeffs_col[mu * n + mo];
            let w = c * c;
            match bf.kind {
                AoKind::S => s_tot += w,
                AoKind::Px | AoKind::Py | AoKind::Pz => {
                    p_tot += w;
                    let d = match bf.kind {
                        AoKind::Px => p_norm[0].abs(),
                        AoKind::Py => p_norm[1].abs(),
                        _ => p_norm[2].abs(),
                    };
                    pi_tot += w * d * d;
                }
            }
            if let Some(orig_id) = bf.orig_atom_id {
                let entry = per_atom.entry(orig_id).or_insert((0.0, 0.0, 0.0, 0.0));
                entry.0 += w;
                if bf.kind == AoKind::S {
                    entry.1 += w;
                } else {
                    entry.2 += w;
                }
                if c.abs() > entry.3.abs() {
                    entry.3 = c;
                }
            }
        }

        let norm_sum = (s_tot + p_tot).max(1e-8);
        let character = if pi_tot / norm_sum >= 0.55 {
            "pi"
        } else if s_tot / norm_sum >= 0.55 {
            "sigma"
        } else if p_tot / norm_sum >= 0.72 {
            "lone_pair"
        } else {
            "mixed"
        };

        let mut atom_contribs: Vec<MoAtomContrib> = graph
            .atoms
            .iter()
            .filter(|a| a.atomic_num > 0)
            .map(|a| {
                let (tot, sw, pw, max_c) = per_atom.get(&a.id).copied().unwrap_or((0.0, 0.0, 0.0, 0.0));
                MoAtomContrib {
                    atom_id: a.id,
                    atomic_num: a.atomic_num,
                    weight: (tot / norm_sum * 10_000.0).round() / 10_000.0,
                    dominant_phase: if max_c >= 0.0 { 1 } else { -1 },
                    s_weight: (sw / norm_sum * 10_000.0).round() / 10_000.0,
                    p_weight: (pw / norm_sum * 10_000.0).round() / 10_000.0,
                }
            })
            .collect();
        atom_contribs.sort_by(|a, b| b.weight.total_cmp(&a.weight));

        levels.push(MoLevelSummary {
            index: mo,
            label: build_mo_label(mo, homo_index, lumo_index),
            energy_ev: (sol.energies[mo] * 1000.0).round() / 1000.0,
            occupancy: occupancies[mo],
            character: character.to_string(),
            atom_contribs,
        });
    }

    Ok(EhtMoReport {
        basis_size: n,
        total_electrons: sol.total_electrons,
        homo_index,
        lumo_index,
        homo_energy_ev: homo_energy_ev.map(|v| (v * 1000.0).round() / 1000.0),
        lumo_energy_ev: lumo_energy_ev.map(|v| (v * 1000.0).round() / 1000.0),
        homo_lumo_gap_ev: homo_lumo_gap_ev.map(|v| (v * 1000.0).round() / 1000.0),
        levels,
    })
}

/// Evaluate a 3D volumetric wavefunction grid for molecular orbital `orbital_index`.
pub fn compute_eht_mo_grid(
    graph: &ChemGraph,
    orbital_index: usize,
    grid_n: usize,
) -> Result<MoVolumetricGrid, String> {
    let sol = solve_eht_raw(graph)?;
    let n = sol.basis.len();
    if orbital_index >= n {
        return Err(format!("Orbital index {} out of range (0..{})", orbital_index, n));
    }
    let gn = grid_n.clamp(14, 32);

    let mut min_p = [f64::INFINITY; 3];
    let mut max_p = [f64::NEG_INFINITY; 3];
    for a in &sol.atoms {
        for k in 0..3 {
            min_p[k] = min_p[k].min(a.pos_bohr[k]);
            max_p[k] = max_p[k].max(a.pos_bohr[k]);
        }
    }
    let pad_bohr = 4.6;
    let origin = [min_p[0] - pad_bohr, min_p[1] - pad_bohr, min_p[2] - pad_bohr];
    let step = [
        ((max_p[0] - min_p[0]) + 2.0 * pad_bohr) / ((gn - 1) as f64),
        ((max_p[1] - min_p[1]) + 2.0 * pad_bohr) / ((gn - 1) as f64),
        ((max_p[2] - min_p[2]) + 2.0 * pad_bohr) / ((gn - 1) as f64),
    ];

    // Pre-filter basis functions with meaningful weight
    let active_bfs: Vec<(&BasisFunc, [f64; 3], f64, f64)> = sol
        .basis
        .iter()
        .enumerate()
        .filter_map(|(mu, bf)| {
            let c = sol.coeffs_col[mu * n + orbital_index];
            if c.abs() < 1e-3 {
                return None;
            }
            let ang_pref = match bf.kind {
                AoKind::S => (1.0 / (4.0 * PI)).sqrt(),
                _ => (3.0 / (4.0 * PI)).sqrt(),
            };
            Some((bf, sol.atoms[bf.atom_idx].pos_bohr, c * bf.rad_norm * ang_pref, bf.zeta))
        })
        .collect();

    let mut values = Vec::with_capacity(gn * gn * gn);
    let mut max_abs = 0.0f32;
    for ix in 0..gn {
        let gx = origin[0] + (ix as f64) * step[0];
        for iy in 0..gn {
            let gy = origin[1] + (iy as f64) * step[1];
            for iz in 0..gn {
                let gz = origin[2] + (iz as f64) * step[2];
                let mut psi = 0.0f64;
                for &(bf, pos, pref, zeta) in &active_bfs {
                    let rx = gx - pos[0];
                    let ry = gy - pos[1];
                    let rz = gz - pos[2];
                    let r2 = rx * rx + ry * ry + rz * rz;
                    if r2 > 144.0 {
                        continue;
                    }
                    let r = r2.sqrt();
                    let rad_exp = (-zeta * r).exp();
                    let r_pow = match bf.kind {
                        AoKind::S => if bf.n <= 1 { 1.0 } else { r.powi((bf.n - 1) as i32) },
                        _ => if bf.n <= 2 { 1.0 } else { r.powi((bf.n - 2) as i32) },
                    };
                    let ang = match bf.kind {
                        AoKind::S => 1.0,
                        AoKind::Px => rx,
                        AoKind::Py => ry,
                        AoKind::Pz => rz,
                    };
                    psi += pref * r_pow * rad_exp * ang;
                }
                let vf = psi as f32;
                let av = vf.abs();
                if av > max_abs {
                    max_abs = av;
                }
                values.push(vf);
            }
        }
    }

    let mut rem = sol.total_electrons;
    let mut homo_idx = None;
    let mut lumo_idx = None;
    for i in 0..n {
        if rem > 0 {
            homo_idx = Some(i);
            rem = (rem - 2).max(0);
        } else if lumo_idx.is_none() {
            lumo_idx = Some(i);
        }
    }

    let suggested_isovalue = (max_abs * 0.22).clamp(0.015, 0.08);
    let atoms_bohr = sol
        .atoms
        .iter()
        .map(|a| MoAtomBohr { atomic_num: a.atomic_num, pos_bohr: a.pos_bohr })
        .collect();

    Ok(MoVolumetricGrid {
        orbital_index,
        label: build_mo_label(orbital_index, homo_idx, lumo_idx),
        energy_ev: (sol.energies[orbital_index] * 1000.0).round() / 1000.0,
        nx: gn,
        ny: gn,
        nz: gn,
        origin_bohr: origin,
        step_bohr: step,
        suggested_isovalue,
        atoms_bohr,
        values,
    })
}

/// Pack a `MoVolumetricGrid` into a flat `Vec<f32>` for zero-copy WASM `Float32Array` transfer.
/// Header layout (10 floats): `[nx, ny, nz, ox, oy, oz, dx, dy, dz, suggested_isovalue]`,
/// followed by `nx * ny * nz` voxel values in standard Gaussian cube `(ix, iy, iz)` order.
pub fn pack_mo_grid_f32(grid: &MoVolumetricGrid) -> Vec<f32> {
    let mut out = Vec::with_capacity(10 + grid.values.len());
    out.push(grid.nx as f32);
    out.push(grid.ny as f32);
    out.push(grid.nz as f32);
    out.push(grid.origin_bohr[0] as f32);
    out.push(grid.origin_bohr[1] as f32);
    out.push(grid.origin_bohr[2] as f32);
    out.push(grid.step_bohr[0] as f32);
    out.push(grid.step_bohr[1] as f32);
    out.push(grid.step_bohr[2] as f32);
    out.push(grid.suggested_isovalue);
    out.extend_from_slice(&grid.values);
    out
}

/// Format a `MoVolumetricGrid` as standard Gaussian `.cube` text (for 3Dmol.js `addVolumetricData`).
pub fn format_mo_grid_as_cube(grid: &MoVolumetricGrid) -> String {
    let mut lines = Vec::with_capacity(6 + grid.atoms_bohr.len() + grid.nx * grid.ny * (grid.nz / 6 + 1));
    lines.push(format!("Carbene EHT {} ({:.3} eV)", grid.label, grid.energy_ev));
    lines.push("Generated by pure-Rust chem-core::orbitals (all-valence Slater EHT)".to_string());
    lines.push(format!(
        "{:5} {:12.6} {:12.6} {:12.6}",
        grid.atoms_bohr.len(),
        grid.origin_bohr[0],
        grid.origin_bohr[1],
        grid.origin_bohr[2]
    ));
    lines.push(format!("{:5} {:12.6} {:12.6} {:12.6}", grid.nx, grid.step_bohr[0], 0.0, 0.0));
    lines.push(format!("{:5} {:12.6} {:12.6} {:12.6}", grid.ny, 0.0, grid.step_bohr[1], 0.0));
    lines.push(format!("{:5} {:12.6} {:12.6} {:12.6}", grid.nz, 0.0, 0.0, grid.step_bohr[2]));
    for a in &grid.atoms_bohr {
        lines.push(format!(
            "{:5} {:12.6} {:12.6} {:12.6} {:12.6}",
            a.atomic_num, a.atomic_num as f64, a.pos_bohr[0], a.pos_bohr[1], a.pos_bohr[2]
        ));
    }
    for ix in 0..grid.nx {
        for iy in 0..grid.ny {
            let base = (ix * grid.ny + iy) * grid.nz;
            let row = &grid.values[base..(base + grid.nz)];
            for chunk in row.chunks(6) {
                let s = chunk
                    .iter()
                    .map(|v| format!("{:12.5e}", v))
                    .collect::<Vec<_>>()
                    .join(" ");
                lines.push(s);
            }
        }
    }
    lines.join("\n")
}

/// Per-atom frontier orbital contribution entry for bimolecular FMO analysis.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FmoFrontierSite {
    pub atom_id: u32,
    pub atomic_num: u8,
    pub weight: f64,
    pub phase: i8,
}

/// Pure-Rust Klopman–Salem bimolecular FMO interaction report.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BimolecularFmoReport {
    pub reactant_a_homo_ev: Option<f64>,
    pub reactant_a_lumo_ev: Option<f64>,
    pub reactant_b_homo_ev: Option<f64>,
    pub reactant_b_lumo_ev: Option<f64>,
    pub gap_a_to_b_ev: Option<f64>,
    pub gap_b_to_a_ev: Option<f64>,
    pub dominant_direction: String,
    pub dominant_gap_ev: Option<f64>,
    pub interaction_regime: String,
    pub donor_top_sites: Vec<FmoFrontierSite>,
    pub acceptor_top_sites: Vec<FmoFrontierSite>,
    pub summary_zh: String,
}

fn is_high_valent_fluoride_oxidant(graph: &ChemGraph) -> bool {
    graph.atoms.iter().any(|a| {
        if !matches!(a.atomic_num, 33 | 51 | 53 | 54 | 15 | 16) {
            return false;
        }
        let f_count = graph
            .bonds
            .iter()
            .filter(|b| {
                let other_id = if b.from == a.id {
                    b.to
                } else if b.to == a.id {
                    b.from
                } else {
                    return false;
                };
                graph.atoms.iter().any(|o| o.id == other_id && o.atomic_num == 9)
            })
            .count();
        (matches!(a.atomic_num, 33 | 51 | 53) && f_count >= 4)
            || (a.atomic_num == 54 && f_count >= 2)
    })
}

fn extract_top_sites(level: Option<&MoLevelSummary>, limit: usize) -> Vec<FmoFrontierSite> {
    let Some(lv) = level else { return Vec::new() };
    let mut contribs = lv.atom_contribs.clone();
    contribs.sort_by(|a, b| b.weight.partial_cmp(&a.weight).unwrap_or(std::cmp::Ordering::Equal));
    contribs
        .into_iter()
        .take(limit)
        .map(|c| FmoFrontierSite {
            atom_id: c.atom_id,
            atomic_num: c.atomic_num,
            weight: (c.weight * 10000.0).round() / 10000.0,
            phase: c.dominant_phase,
        })
        .collect()
}

/// Analyze Klopman–Salem bimolecular HOMO/LUMO interactions between two molecules using pure-Rust EHT.
pub fn analyze_bimolecular_fmo(
    graph_a: &ChemGraph,
    graph_b: &ChemGraph,
) -> Result<BimolecularFmoReport, String> {
    let rep_a = solve_eht_orbitals(graph_a)?;
    let rep_b = solve_eht_orbitals(graph_b)?;

    let homo_a = rep_a.homo_energy_ev;
    let lumo_a = rep_a.lumo_energy_ev;
    let homo_b = rep_b.homo_energy_ev;
    let lumo_b = rep_b.lumo_energy_ev;

    let gap_a_to_b = match (homo_a, lumo_b) {
        (Some(ha), Some(lb)) => Some(((lb - ha) * 1000.0).round() / 1000.0),
        _ => None,
    };
    let gap_b_to_a = match (homo_b, lumo_a) {
        (Some(hb), Some(la)) => Some(((la - hb) * 1000.0).round() / 1000.0),
        _ => None,
    };

    let (dominant_direction, dominant_gap_ev) = match (gap_a_to_b, gap_b_to_a) {
        (Some(ab), Some(ba)) => {
            if (ab.abs() - ba.abs()).abs() < 0.25 {
                ("ambiphilic".to_string(), Some(ab.min(ba)))
            } else if ab.abs() < ba.abs() || (ab < ba && ab > -2.0) {
                ("A_to_B".to_string(), Some(ab))
            } else {
                ("B_to_A".to_string(), Some(ba))
            }
        }
        (Some(ab), None) => ("A_to_B".to_string(), Some(ab)),
        (None, Some(ba)) => ("B_to_A".to_string(), Some(ba)),
        (None, None) => ("none".to_string(), None),
    };

    let (donor_rep, acceptor_rep) = if dominant_direction == "B_to_A" {
        (&rep_b, &rep_a)
    } else {
        (&rep_a, &rep_b)
    };
    let acceptor_graph = if dominant_direction == "B_to_A" {
        graph_a
    } else {
        graph_b
    };

    let donor_homo = donor_rep.homo_index.and_then(|i| donor_rep.levels.get(i));
    let acceptor_lumo = acceptor_rep.lumo_index.and_then(|i| acceptor_rep.levels.get(i));
    let donor_top_sites = extract_top_sites(donor_homo, 3);
    let acceptor_top_sites = extract_top_sites(acceptor_lumo, 3);

    let interaction_regime = if is_high_valent_fluoride_oxidant(acceptor_graph)
        || is_high_valent_fluoride_oxidant(if dominant_direction == "B_to_A" { graph_b } else { graph_a })
        || dominant_gap_ev.map(|g| g < 1.8).unwrap_or(false)
    {
        "set_oxidation"
    } else if let Some(g) = dominant_gap_ev {
        if g < 4.5 {
            "strong_orbital_control"
        } else if g < 7.5 {
            "moderate_fmo"
        } else {
            "charge_controlled"
        }
    } else {
        "weak"
    }
    .to_string();

    let dir_zh = match dominant_direction.as_str() {
        "A_to_B" => "A(HOMO) → B(LUMO)",
        "B_to_A" => "B(HOMO) → A(LUMO)",
        "ambiphilic" => "双向协同 (HOMO ↔ LUMO)",
        _ => "无显著前线轨道耦合",
    };
    let regime_zh = match interaction_regime.as_str() {
        "set_oxidation" => "单电子转移/强氧化驱动",
        "strong_orbital_control" => "强前线轨道控制",
        "moderate_fmo" => "中等轨道/电荷协同",
        "charge_controlled" => "静电电荷控制为主",
        _ => "弱相互作用",
    };
    let summary_zh = match dominant_gap_ev {
        Some(g) => format!("{dir_zh} · ΔE = {g:.2} eV · {regime_zh}"),
        None => format!("{dir_zh} · {regime_zh}"),
    };

    Ok(BimolecularFmoReport {
        reactant_a_homo_ev: homo_a,
        reactant_a_lumo_ev: lumo_a,
        reactant_b_homo_ev: homo_b,
        reactant_b_lumo_ev: lumo_b,
        gap_a_to_b_ev: gap_a_to_b,
        gap_b_to_a_ev: gap_b_to_a,
        dominant_direction,
        dominant_gap_ev,
        interaction_regime,
        donor_top_sites,
        acceptor_top_sites,
        summary_zh,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn h2_has_positive_gap_and_bonding_homo() {
        let g = parse_smiles("[H][H]", "h2").expect("parse h2");
        let rep = solve_eht_orbitals(&g).expect("eht h2");
        assert_eq!(rep.total_electrons, 2);
        assert_eq!(rep.basis_size, 2);
        assert_eq!(rep.homo_index, Some(0));
        assert_eq!(rep.lumo_index, Some(1));
        assert!(rep.homo_lumo_gap_ev.unwrap_or(0.0) > 10.0);
    }

    #[test]
    fn ethylene_homo_lumo_are_pi_orbitals() {
        let g = parse_smiles("C=C", "ethene").expect("parse ethene");
        let rep = solve_eht_orbitals(&g).expect("eht ethene");
        assert_eq!(rep.total_electrons, 12);
        let h = rep.homo_index.expect("homo");
        let l = rep.lumo_index.expect("lumo");
        assert!(rep.levels[l].energy_ev > rep.levels[h].energy_ev);
        assert!(rep.homo_lumo_gap_ev.unwrap_or(0.0) > 2.0);
    }

    #[test]
    fn benzene_has_degenerate_homo_and_lumo_pairs() {
        let g = parse_smiles("c1ccccc1", "benzene").expect("parse benzene");
        let rep = solve_eht_orbitals(&g).expect("eht benzene");
        assert_eq!(rep.total_electrons, 30);
        let h = rep.homo_index.expect("homo");
        let l = rep.lumo_index.expect("lumo");
        let dh = (rep.levels[h].energy_ev - rep.levels[h - 1].energy_ev).abs();
        let dl = (rep.levels[l + 1].energy_ev - rep.levels[l].energy_ev).abs();
        assert!(dh < 0.25, "benzene HOMO degeneracy diff too large: {}", dh);
        assert!(dl < 0.25, "benzene LUMO degeneracy diff too large: {}", dl);
        assert!(rep.homo_lumo_gap_ev.unwrap_or(0.0) > 3.0);
    }

    #[test]
    fn water_homo_concentrated_on_oxygen() {
        let g = parse_smiles("O", "h2o").expect("parse h2o");
        let rep = solve_eht_orbitals(&g).expect("eht h2o");
        assert_eq!(rep.total_electrons, 8);
        let h = rep.homo_index.expect("homo");
        let o_contrib = rep.levels[h]
            .atom_contribs
            .iter()
            .find(|c| c.atomic_num == 8)
            .map(|c| c.weight)
            .unwrap_or(0.0);
        assert!(o_contrib > 0.7, "expected O dominance on H2O HOMO, got {}", o_contrib);
    }

    #[test]
    fn bromoethane_grid_and_cube_are_finite() {
        let g = parse_smiles("CCBr", "ccbr").expect("parse ccbr");
        let rep = solve_eht_orbitals(&g).expect("eht ccbr");
        let h = rep.homo_index.expect("homo");
        let grid = compute_eht_mo_grid(&g, h, 16).expect("grid ccbr");
        assert_eq!(grid.values.len(), 16 * 16 * 16);
        assert!(grid.values.iter().all(|v| v.is_finite()));
        assert!(grid.values.iter().any(|v| v.abs() > 0.01));
        let packed = pack_mo_grid_f32(&grid);
        assert_eq!(packed.len(), 10 + 16 * 16 * 16);
        let cube = format_mo_grid_as_cube(&grid);
        assert!(cube.starts_with("Carbene EHT "));
        assert!(cube.lines().count() > 20);
    }

    #[test]
    fn eht_benzene_from_pixel_scale_2d_coords_has_valid_gap() {
        let mut g = parse_smiles("c1ccccc1", "benzene_px").expect("parse benzene");
        for a in &mut g.atoms {
            a.pos_2d = [a.pos_2d[0] * 52.0, a.pos_2d[1] * 52.0];
            a.pos_3d = None;
        }
        let rep = solve_eht_orbitals(&g).expect("eht benzene_px");
        let h = rep.homo_index.expect("homo");
        let l = rep.lumo_index.expect("lumo");
        let gap = rep.homo_lumo_gap_ev.unwrap_or(0.0);
        assert!(gap > 3.0 && gap < 9.0, "unexpected benzene gap from px coords: {}", gap);
        let dh = (rep.levels[h].energy_ev - rep.levels[h - 1].energy_ev).abs();
        let dl = (rep.levels[l + 1].energy_ev - rep.levels[l].energy_ev).abs();
        assert!(dh < 0.15, "benzene px HOMO degeneracy diff too large: {}", dh);
        assert!(dl < 0.15, "benzene px LUMO degeneracy diff too large: {}", dl);
    }

    #[test]
    fn bimolecular_fmo_azulene_cyclopropenyl_picks_azulene_donor() {
        let azulene = parse_smiles("c1ccc2cccc2cc1", "az").expect("parse azulene");
        let cp_cat = parse_smiles("C1=C[CH+]1", "cp").expect("parse cp+");
        let rep = analyze_bimolecular_fmo(&azulene, &cp_cat).expect("fmo az+cp+");
        assert_eq!(rep.dominant_direction, "A_to_B", "expected Azulene(HOMO) -> C3H3+(LUMO), got {:?}", rep);
        assert!(!rep.donor_top_sites.is_empty());
        // Verify top donor sites on Azulene are 5-membered ring CH carbons (not bridgeheads)
        let top_id = rep.donor_top_sites[0].atom_id;
        let top_deg = azulene
            .bonds
            .iter()
            .filter(|b| b.from == top_id || b.to == top_id)
            .count();
        assert_eq!(top_deg, 2, "expected peripheral CH carbon as top HOMO site on Azulene, got atom {} (deg={})", top_id, top_deg);
    }
}
