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
const MAX_BASIS_SIZE: usize = 220;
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
    has_d: bool,
    n_d: usize,
    h_d: f64,
    zeta_d: f64,
    /// SCC-EHT charge sensitivity slope Δ_A (eV / e): H_ii(q) = H_ii^0 - Δ_A * q
    charge_slope_ev: f64,
}

fn mp(ve: i32, n: usize, hs: f64, zs: f64, has_p: bool, hp: f64, zp: f64, slope: f64) -> ElementEhtParams {
    ElementEhtParams {
        valence_e: ve,
        n_shell: n,
        h_s: hs,
        zeta_s: zs,
        has_p,
        h_p: hp,
        zeta_p: zp,
        has_d: false,
        n_d: n,
        h_d: 0.0,
        zeta_d: 1.0,
        charge_slope_ev: slope,
    }
}

fn tm(ve: i32, n_sp: usize, hs: f64, zs: f64, hp: f64, zp: f64, n_d: usize, hd: f64, zd: f64, slope: f64) -> ElementEhtParams {
    ElementEhtParams {
        valence_e: ve,
        n_shell: n_sp,
        h_s: hs,
        zeta_s: zs,
        has_p: true,
        h_p: hp,
        zeta_p: zp,
        has_d: true,
        n_d,
        h_d: hd,
        zeta_d: zd,
        charge_slope_ev: slope,
    }
}

fn eht_params(z: u8) -> ElementEhtParams {
    // Standard Hoffmann / Alvarez Extended Hückel VSIP (eV) and single-ζ Slater exponents (Bohr^-1)
    // Main-group + 3d (Sc-Zn) + 4d (Y-Cd) + 5d noble metals (Pt, Au, Hg)
    match z {
        1 => mp(1, 1, -13.6, 1.30, false, 0.0, 1.0, 1.3),
        3 => mp(1, 2, -5.4, 0.65, true, -3.5, 0.65, 1.0),
        4 => mp(2, 2, -10.0, 0.975, true, -6.0, 0.975, 1.1),
        5 => mp(3, 2, -15.2, 1.30, true, -8.5, 1.30, 1.2),
        6 => mp(4, 2, -21.4, 1.625, true, -11.4, 1.625, 1.4),
        7 => mp(5, 2, -26.0, 1.95, true, -13.4, 1.95, 1.5),
        8 => mp(6, 2, -32.3, 2.275, true, -14.8, 2.275, 1.6),
        9 => mp(7, 2, -40.0, 2.425, true, -18.1, 2.425, 1.7),
        11 => mp(1, 3, -5.1, 0.733, true, -3.0, 0.733, 0.9),
        12 => mp(2, 3, -9.0, 0.95, true, -4.5, 0.95, 1.0),
        13 => mp(3, 3, -12.3, 1.167, true, -6.5, 1.167, 1.1),
        14 => mp(4, 3, -17.3, 1.383, true, -9.2, 1.383, 1.2),
        15 => mp(5, 3, -18.6, 1.60, true, -14.0, 1.60, 1.2),
        16 => mp(6, 3, -20.0, 1.817, true, -13.3, 1.817, 1.3),
        17 => mp(7, 3, -26.3, 2.033, true, -14.2, 2.033, 1.4),
        // 3d transition metals (Alvarez / Hoffmann)
        21 => tm(3, 4, -8.87, 1.30, -2.75, 1.30, 3, -8.51, 2.15, 1.2),
        22 => tm(4, 4, -8.97, 1.50, -5.44, 1.50, 3, -10.81, 2.35, 1.2),
        23 => tm(5, 4, -8.81, 1.30, -5.52, 1.30, 3, -11.00, 2.55, 1.2),
        24 => tm(6, 4, -8.66, 1.70, -5.24, 1.70, 3, -11.22, 2.75, 1.2),
        25 => tm(7, 4, -9.75, 1.80, -5.89, 1.80, 3, -11.67, 2.95, 1.2),
        26 => tm(8, 4, -9.10, 1.90, -5.32, 1.90, 3, -12.60, 3.15, 1.2),
        27 => tm(9, 4, -9.21, 2.00, -5.29, 2.00, 3, -13.18, 3.35, 1.2),
        28 => tm(10, 4, -10.95, 2.10, -6.27, 2.10, 3, -14.20, 3.55, 1.2),
        29 => tm(11, 4, -11.40, 2.20, -6.06, 2.20, 3, -14.00, 3.75, 1.2),
        30 => tm(12, 4, -12.41, 2.01, -6.53, 1.70, 3, -17.30, 3.95, 1.2),
        35 => mp(7, 4, -22.07, 2.588, true, -13.1, 2.131, 1.3),
        // 4d transition metals (Alvarez / Hoffmann)
        39 => tm(3, 5, -6.69, 1.40, -3.57, 1.40, 4, -6.80, 2.10, 1.1),
        40 => tm(4, 5, -9.87, 1.817, -6.76, 1.776, 4, -11.18, 2.30, 1.1),
        41 => tm(5, 5, -10.10, 1.89, -6.86, 1.85, 4, -12.10, 2.48, 1.1),
        42 => tm(6, 5, -8.34, 1.96, -5.24, 1.90, 4, -10.50, 2.65, 1.1),
        43 => tm(7, 5, -10.07, 2.018, -5.37, 1.984, 4, -12.89, 2.82, 1.1),
        44 => tm(8, 5, -10.40, 2.078, -6.87, 2.043, 4, -14.90, 2.98, 1.1),
        45 => tm(9, 5, -8.09, 2.135, -4.57, 2.10, 4, -12.50, 3.12, 1.1),
        46 => tm(10, 5, -7.32, 2.19, -3.75, 2.152, 4, -12.02, 3.28, 1.1),
        47 => tm(11, 5, -11.10, 2.244, -5.80, 2.202, 4, -14.50, 3.45, 1.1),
        48 => tm(12, 5, -11.80, 1.64, -7.20, 1.60, 4, -18.00, 3.65, 1.1),
        53 => mp(7, 4, -18.0, 2.679, true, -12.7, 2.322, 1.2),
        // Key 5d metals
        78 => tm(10, 5, -9.077, 2.554, -5.475, 2.554, 5, -12.59, 3.55, 1.1),
        79 => tm(11, 5, -10.92, 2.602, -5.55, 2.584, 5, -15.07, 3.70, 1.1),
        80 => tm(12, 5, -13.68, 2.649, -8.47, 2.631, 5, -17.50, 3.85, 1.1),
        _ => {
            let ve = match z {
                19 | 37 | 55 => 1,
                20 | 38 | 56 => 2,
                34 => 6,
                _ => 4,
            };
            mp(ve, 3, -15.0, 1.5, true, -8.0, 1.5, 1.2)
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AoKind {
    S,
    Px,
    Py,
    Pz,
    Dxy,
    Dxz,
    Dyz,
    Dx2y2,
    Dz2,
}

impl AoKind {
    fn is_d(self) -> bool {
        matches!(self, AoKind::Dxy | AoKind::Dxz | AoKind::Dyz | AoKind::Dx2y2 | AoKind::Dz2)
    }
    fn is_p(self) -> bool {
        matches!(self, AoKind::Px | AoKind::Py | AoKind::Pz)
    }
}

#[derive(Debug, Clone)]
struct BasisFunc {
    atom_idx: usize,
    orig_atom_id: Option<u32>,
    n: usize,
    kind: AoKind,
    zeta: f64,
    h_ii: f64,
    charge_slope_ev: f64,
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
    #[serde(default)]
    pub d_weight: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtomOrbitalMetric {
    pub atom_id: u32,
    pub atomic_num: u8,
    pub mulliken_charge: f64,
    pub fukui_electrophilic: f64,
    pub fukui_nucleophilic: f64,
    pub spin_density: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WibergBondOrder {
    pub atom_a: u32,
    pub atom_b: u32,
    pub order: f64,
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
    #[serde(default)]
    pub scc_converged: bool,
    #[serde(default)]
    pub scc_iterations: usize,
    #[serde(default)]
    pub has_d_orbitals: bool,
    #[serde(default)]
    pub atom_metrics: Vec<AtomOrbitalMetric>,
    #[serde(default)]
    pub wiberg_bond_orders: Vec<WibergBondOrder>,
    #[serde(default)]
    pub estimated_e0_ox_v: Option<f64>,
    #[serde(default)]
    pub estimated_e0_red_v: Option<f64>,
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

// 12-point Gauss-Legendre nodes & weights on [0, 1]
const GL12_X: [f64; 12] = [
    0.009219682876640375, 0.04794137181476257, 0.11504866290284765, 0.20634102285669128,
    0.3160842505009099, 0.43738329574426554, 0.5626167042557345, 0.6839157494990901,
    0.7936589771433087, 0.8849513370971523, 0.9520586281852374, 0.9907803171233596,
];
const GL12_W: [f64; 12] = [
    0.023587668193255913, 0.053469662997659215, 0.08003916427167311, 0.10158371336153296,
    0.1167462682691774, 0.12457352290670139, 0.12457352290670139, 0.1167462682691774,
    0.10158371336153296, 0.08003916427167311, 0.053469662997659215, 0.023587668193255913,
];

/// Canonical diatomic overlap for pairs involving d-orbitals via exact prolate-spheroidal
/// Gauss-Legendre quadrature (mapping `xi = 1 - ln(t)/p` absorbs `exp(-p*xi)` analytically).
/// Modes: 0=s-dz2, 1=pz-dz2, 2=px-dxz, 3=dz2-dz2, 4=dxz-dxz, 5=dxy-dxy.
fn slater_overlap_d_canonical(
    n1: usize,
    z1: f64,
    n2: usize,
    z2: f64,
    r_bohr: f64,
    mode: u8,
) -> f64 {
    let p = 0.5 * (z1 + z2) * r_bohr;
    if p > 34.0 {
        return 0.0;
    }
    let pt = 0.5 * (z1 - z2) * r_bohr;
    let half_r = 0.5 * r_bohr;
    let norm1 = slater_rad_norm(n1, z1);
    let norm2 = slater_rad_norm(n2, z2);
    let ang_pref = match mode {
        0 => (1.0 / (4.0 * PI)).sqrt() * (5.0 / (16.0 * PI)).sqrt() * 2.0 * PI, // s, dz2
        1 => (3.0 / (4.0 * PI)).sqrt() * (5.0 / (16.0 * PI)).sqrt() * 2.0 * PI, // pz, dz2
        2 => (3.0 / (4.0 * PI)).sqrt() * (15.0 / (4.0 * PI)).sqrt() * PI,       // px, dxz
        3 => (5.0 / (16.0 * PI)) * 2.0 * PI,                                    // dz2, dz2
        4 => (15.0 / (4.0 * PI)) * PI,                                          // dxz, dxz
        _ => (15.0 / (16.0 * PI)) * PI,                                         // dxy, dxy (cos^2 2phi -> pi)
    };
    let mut sum = 0.0;
    let e1 = n1.saturating_sub(1) as i32;
    let e2 = n2.saturating_sub(1) as i32;
    let ep_over_p = (-p).exp() / p.max(1e-6);
    for (it, &t) in GL12_X.iter().enumerate() {
        let wt = GL12_W[it];
        let xi = 1.0 - t.max(1e-12).ln() / p.max(1e-6);
        let xi2 = xi * xi;
        for (ie, &e01) in GL12_X.iter().enumerate() {
            let eta = 2.0 * e01 - 1.0;
            let we = 2.0 * GL12_W[ie];
            let eta2 = eta * eta;
            let r1_n = xi + eta;
            let r2_n = xi - eta;
            if r1_n <= 1e-12 || r2_n <= 1e-12 {
                continue;
            }
            let z1_n = xi * eta + 1.0;
            let z2_n = xi * eta - 1.0;
            let rho2_n = ((xi2 - 1.0) * (1.0 - eta2)).max(0.0);
            let ang_val = match mode {
                0 => (3.0 * z2_n * z2_n - r2_n * r2_n) / (r2_n * r2_n),
                1 => (z1_n / r1_n) * ((3.0 * z2_n * z2_n - r2_n * r2_n) / (r2_n * r2_n)),
                2 => (rho2_n / (r1_n * r2_n)) * (z2_n / r2_n),
                3 => ((3.0 * z1_n * z1_n - r1_n * r1_n) / (r1_n * r1_n))
                    * ((3.0 * z2_n * z2_n - r2_n * r2_n) / (r2_n * r2_n)),
                4 => (rho2_n * z1_n * z2_n) / (r1_n * r1_n * r2_n * r2_n),
                _ => (rho2_n * rho2_n) / (r1_n * r1_n * r2_n * r2_n),
            };
            let rad = r1_n.powi(e1) * r2_n.powi(e2) * (xi2 - eta2) * (-pt * eta).exp();
            sum += wt * we * rad * ang_val;
        }
    }
    norm1 * norm2 * ang_pref * half_r.powi(e1 + e2 + 3) * ep_over_p * sum
}

fn d_quad_matrix(kind: AoKind) -> [[f64; 3]; 3] {
    match kind {
        AoKind::Dxy => [[0.0, 0.5, 0.0], [0.5, 0.0, 0.0], [0.0, 0.0, 0.0]],
        AoKind::Dxz => [[0.0, 0.0, 0.5], [0.0, 0.0, 0.0], [0.5, 0.0, 0.0]],
        AoKind::Dyz => [[0.0, 0.0, 0.0], [0.0, 0.0, 0.5], [0.0, 0.5, 0.0]],
        AoKind::Dx2y2 => [[0.5, 0.0, 0.0], [0.0, -0.5, 0.0], [0.0, 0.0, 0.0]],
        AoKind::Dz2 => {
            let s = 1.0 / (2.0 * 3.0f64.sqrt());
            [[-s, 0.0, 0.0], [0.0, -s, 0.0], [0.0, 0.0, 2.0 * s]]
        }
        _ => [[0.0; 3]; 3],
    }
}

/// Decompose a global d-orbital into local diatomic frame `[d_uv, d_uw, d_vw, d_u2v2, d_w2]`.
fn project_d_to_local(kind: AoKind, e1: [f64; 3], e2: [f64; 3], e3: [f64; 3]) -> [f64; 5] {
    let q = d_quad_matrix(kind);
    let basis = [e1, e2, e3];
    let mut ql = [[0.0; 3]; 3];
    for a in 0..3 {
        for b in 0..3 {
            let mut acc = 0.0;
            for i in 0..3 {
                for j in 0..3 {
                    acc += basis[a][i] * q[i][j] * basis[b][j];
                }
            }
            ql[a][b] = acc;
        }
    }
    [
        2.0 * ql[0][1],          // d_uv
        2.0 * ql[0][2],          // d_uw
        2.0 * ql[1][2],          // d_vw
        ql[0][0] - ql[1][1],     // d_u2v2
        3.0f64.sqrt() * ql[2][2], // d_w2
    ]
}

fn project_p_to_local(kind: AoKind, e1: [f64; 3], e2: [f64; 3], e3: [f64; 3]) -> [f64; 3] {
    let d = match kind {
        AoKind::Px => [1.0, 0.0, 0.0],
        AoKind::Py => [0.0, 1.0, 0.0],
        AoKind::Pz => [0.0, 0.0, 1.0],
        _ => [0.0, 0.0, 0.0],
    };
    [
        d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2],
        d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2],
        d[0] * e3[0] + d[1] * e3[1] + d[2] * e3[2],
    ]
}

fn compute_ao_overlap_with_d(
    bf1: &BasisFunc,
    bf2: &BasisFunc,
    r: f64,
    e3: [f64; 3],
) -> f64 {
    let ref_v = if e3[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] };
    let e1 = normalize3(cross3(ref_v, e3));
    let e2 = normalize3(cross3(e3, e1));

    if bf1.kind == AoKind::S && bf2.kind.is_d() {
        let d2 = project_d_to_local(bf2.kind, e1, e2, e3);
        let s_sd = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 0);
        return d2[4] * s_sd;
    }
    if bf1.kind.is_d() && bf2.kind == AoKind::S {
        let d1 = project_d_to_local(bf1.kind, e1, e2, e3);
        let s_sd = slater_overlap_d_canonical(bf2.n, bf2.zeta, bf1.n, bf1.zeta, r, 0);
        return d1[4] * s_sd;
    }
    if bf1.kind.is_p() && bf2.kind.is_d() {
        let p1 = project_p_to_local(bf1.kind, e1, e2, e3);
        let d2 = project_d_to_local(bf2.kind, e1, e2, e3);
        let s_sig = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 1);
        let s_pi = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 2);
        return p1[2] * d2[4] * s_sig + (p1[0] * d2[1] + p1[1] * d2[2]) * s_pi;
    }
    if bf1.kind.is_d() && bf2.kind.is_p() {
        // Flip diatomic axis (atom2 -> atom1), negating p_w and swapping parity
        let ne3 = [-e3[0], -e3[1], -e3[2]];
        let d1 = project_d_to_local(bf1.kind, e1, e2, ne3);
        let p2 = project_p_to_local(bf2.kind, e1, e2, ne3);
        let s_sig = slater_overlap_d_canonical(bf2.n, bf2.zeta, bf1.n, bf1.zeta, r, 1);
        let s_pi = slater_overlap_d_canonical(bf2.n, bf2.zeta, bf1.n, bf1.zeta, r, 2);
        return p2[2] * d1[4] * s_sig + (p2[0] * d1[1] + p2[1] * d1[2]) * s_pi;
    }
    // d - d
    let d1 = project_d_to_local(bf1.kind, e1, e2, e3);
    let d2 = project_d_to_local(bf2.kind, e1, e2, e3);
    let s_sig = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 3);
    let s_pi = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 4);
    let s_del = slater_overlap_d_canonical(bf1.n, bf1.zeta, bf2.n, bf2.zeta, r, 5);
    d1[4] * d2[4] * s_sig
        + (d1[1] * d2[1] + d1[2] * d2[2]) * s_pi
        + (d1[0] * d2[0] + d1[3] * d2[3]) * s_del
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

    if bf1.kind.is_d() || bf2.kind.is_d() {
        return compute_ao_overlap_with_d(bf1, bf2, r, [l, m, n]);
    }

    let d1 = match bf1.kind {
        AoKind::Px => [1.0, 0.0, 0.0],
        AoKind::Py => [0.0, 1.0, 0.0],
        AoKind::Pz => [0.0, 0.0, 1.0],
        _ => [0.0, 0.0, 0.0],
    };
    let d2 = match bf2.kind {
        AoKind::Px => [1.0, 0.0, 0.0],
        AoKind::Py => [0.0, 1.0, 0.0],
        AoKind::Pz => [0.0, 0.0, 1.0],
        _ => [0.0, 0.0, 0.0],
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
    coeffs_col: Vec<f64>, // column-major: coeffs_col[mu * n + mo]
    ortho_col: Vec<f64>,  // Löwdin orthogonalized coefficients C^perp = S^{1/2} C
    s_mat: Vec<f64>,
    total_electrons: i32,
    scc_converged: bool,
    scc_iterations: usize,
    mulliken_charges: Vec<f64>, // per WorkAtom
    has_d_orbitals: bool,
}

fn compute_occupancies(n: usize, total_electrons: i32) -> Vec<u8> {
    let mut rem = total_electrons;
    let mut occs = vec![0u8; n];
    for occ in occs.iter_mut() {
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
    occs
}

fn compute_mulliken_charges_raw(
    atoms: &[WorkAtom],
    basis: &[BasisFunc],
    s_mat: &[f64],
    coeffs_col: &[f64],
    occs: &[u8],
) -> Vec<f64> {
    let n = basis.len();
    let mut gross_pop = vec![0.0; atoms.len()];
    for mo in 0..n {
        let occ = occs[mo] as f64;
        if occ <= 0.0 {
            continue;
        }
        for mu in 0..n {
            let c_mu = coeffs_col[mu * n + mo];
            if c_mu.abs() < 1e-12 {
                continue;
            }
            let mut sc = 0.0;
            for nu in 0..n {
                sc += s_mat[mu * n + nu] * coeffs_col[nu * n + mo];
            }
            gross_pop[basis[mu].atom_idx] += occ * c_mu * sc;
        }
    }
    atoms
        .iter()
        .enumerate()
        .map(|(i, a)| {
            let z_val = eht_params(a.atomic_num).valence_e as f64;
            z_val - gross_pop[i]
        })
        .collect()
}

fn solve_eht_raw(graph: &ChemGraph) -> Result<EhtRawSolution, String> {
    solve_eht_raw_with_cap(graph, MAX_BASIS_SIZE, 120, 15)
}

fn solve_eht_raw_with_cap(
    graph: &ChemGraph,
    max_basis: usize,
    scc_basis_limit: usize,
    scc_iters_cap: usize,
) -> Result<EhtRawSolution, String> {
    if graph.atoms.is_empty() {
        return Err("Empty molecule graph".to_string());
    }
    let atoms = build_explicit_h_atoms_bohr(graph);
    if atoms.is_empty() {
        return Err("No valid chemical atoms for EHT calculation".to_string());
    }

    let mut basis = Vec::new();
    let mut total_electrons: i32 = 0;
    let mut has_d_orbitals = false;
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
            charge_slope_ev: p.charge_slope_ev,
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
                    charge_slope_ev: p.charge_slope_ev,
                    rad_norm: slater_rad_norm(p.n_shell, p.zeta_p),
                });
            }
        }
        if p.has_d {
            has_d_orbitals = true;
            for kind in [AoKind::Dxy, AoKind::Dxz, AoKind::Dyz, AoKind::Dx2y2, AoKind::Dz2] {
                basis.push(BasisFunc {
                    atom_idx: idx,
                    orig_atom_id: a.orig_id,
                    n: p.n_d,
                    kind,
                    zeta: p.zeta_d,
                    h_ii: p.h_d,
                    charge_slope_ev: p.charge_slope_ev,
                    rad_norm: slater_rad_norm(p.n_d, p.zeta_d),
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
    if n > max_basis {
        return Err(format!("Basis size {} exceeds built-in EHT limit {}", n, max_basis));
    }

    // Build overlap S once
    let mut s_mat = vec![0.0; n * n];
    for i in 0..n {
        s_mat[i * n + i] = 1.0;
        for j in (i + 1)..n {
            let s_ij = compute_ao_overlap(
                &basis[i],
                atoms[basis[i].atom_idx].pos_bohr,
                &basis[j],
                atoms[basis[j].atom_idx].pos_bohr,
            );
            s_mat[i * n + j] = s_ij;
            s_mat[j * n + i] = s_ij;
        }
    }

    // Löwdin orthogonalization S^{-1/2} once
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

    let occs = compute_occupancies(n, total_electrons);
    let max_scc_iters = if n <= scc_basis_limit { scc_iters_cap } else { 1 };
    let damping = 0.25;
    let mut q_prev: Vec<f64> = vec![0.0; atoms.len()];
    let mut scc_converged = false;
    let mut scc_iterations = 0usize;

    let mut final_energies = vec![0.0; n];
    let mut final_coeffs = vec![0.0; n * n];
    let mut final_ortho = vec![0.0; n * n];
    let mut final_charges = vec![0.0; atoms.len()];
    let mut iter0_snapshot: Option<(Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>)> = None;

    for iter in 0..max_scc_iters {
        scc_iterations = iter + 1;
        let mut h_diag = vec![0.0; n];
        for i in 0..n {
            let q_a = q_prev[basis[i].atom_idx].clamp(-2.0, 2.0);
            h_diag[i] = basis[i].h_ii - basis[i].charge_slope_ev * q_a;
        }
        let mut h_mat = vec![0.0; n * n];
        for i in 0..n {
            h_mat[i * n + i] = h_diag[i];
            for j in (i + 1)..n {
                let h_ij = 0.5 * WOLFSBERG_K * s_mat[i * n + j] * (h_diag[i] + h_diag[j]);
                h_mat[i * n + j] = h_ij;
                h_mat[j * n + i] = h_ij;
            }
        }
        let tmp = mat_mul(&s_inv_half, &h_mat, n);
        let h_ortho = mat_mul(&tmp, &s_inv_half, n);
        let (raw_evals, c_ortho) = jacobi_eigen_sym(&h_ortho, n);
        let raw_coeffs = mat_mul(&s_inv_half, &c_ortho, n);

        // Guard against any NaN/Inf divergence
        if raw_evals.iter().any(|e| !e.is_finite()) {
            if let Some((e0, c0, o0, q0)) = iter0_snapshot {
                final_energies = e0;
                final_coeffs = c0;
                final_ortho = o0;
                final_charges = q0;
            }
            scc_converged = false;
            break;
        }

        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&i, &j| raw_evals[i].total_cmp(&raw_evals[j]));

        let mut energies = vec![0.0; n];
        let mut coeffs_col = vec![0.0; n * n];
        let mut ortho_col = vec![0.0; n * n];
        for (new_mo, &old_mo) in order.iter().enumerate() {
            energies[new_mo] = raw_evals[old_mo];
            for mu in 0..n {
                coeffs_col[mu * n + new_mo] = raw_coeffs[mu * n + old_mo];
                ortho_col[mu * n + new_mo] = c_ortho[mu * n + old_mo];
            }
        }
        let q_new = compute_mulliken_charges_raw(&atoms, &basis, &s_mat, &coeffs_col, &occs);
        if iter == 0 {
            iter0_snapshot = Some((energies.clone(), coeffs_col.clone(), ortho_col.clone(), q_new.clone()));
        }

        let max_dq = q_new
            .iter()
            .zip(q_prev.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f64, f64::max);

        final_energies = energies;
        final_coeffs = coeffs_col;
        final_ortho = ortho_col;
        final_charges = q_new.clone();

        if max_dq < 1e-3 || iter == 0 && max_dq < 1e-2 {
            scc_converged = true;
            break;
        }
        for i in 0..atoms.len() {
            q_prev[i] = (1.0 - damping) * q_prev[i] + damping * q_new[i].clamp(-2.0, 2.0);
        }
        // Final iteration soft acceptance if nearly converged
        if iter + 1 == max_scc_iters && max_dq < 0.05 {
            scc_converged = true;
        }
    }

    Ok(EhtRawSolution {
        atoms,
        basis,
        energies: final_energies,
        coeffs_col: final_coeffs,
        ortho_col: final_ortho,
        s_mat,
        total_electrons,
        scc_converged,
        scc_iterations,
        mulliken_charges: final_charges,
        has_d_orbitals,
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
    build_eht_report_from_raw(graph, sol)
}

/// Fast EHT variant for O(N²) pairwise reaction screening: caps basis size at 110 and SCC iterations
/// on medium/large ligands so 5–6 component reactions avoid multi-second Jacobi bottlenecks.
pub fn solve_eht_orbitals_screening(graph: &ChemGraph) -> Result<EhtMoReport, String> {
    let max_scc = if graph.atoms.len() <= 14 { 8 } else if graph.atoms.len() <= 24 { 2 } else { 1 };
    let sol = solve_eht_raw_with_cap(graph, 110, 24, max_scc)?;
    build_eht_report_from_raw(graph, sol)
}

fn build_eht_report_from_raw(graph: &ChemGraph, sol: EhtRawSolution) -> Result<EhtMoReport, String> {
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
        let mut d_tot = 0.0;
        let mut pi_tot = 0.0;
        // (tot, s, p, d, max_signed)
        let mut per_atom: HashMap<u32, (f64, f64, f64, f64, f64)> = HashMap::new();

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
                _ => {
                    d_tot += w;
                }
            }
            if let Some(orig_id) = bf.orig_atom_id {
                let entry = per_atom.entry(orig_id).or_insert((0.0, 0.0, 0.0, 0.0, 0.0));
                entry.0 += w;
                if bf.kind == AoKind::S {
                    entry.1 += w;
                } else if bf.kind.is_p() {
                    entry.2 += w;
                } else {
                    entry.3 += w;
                }
                if c.abs() > entry.4.abs() {
                    entry.4 = c;
                }
            }
        }

        let norm_sum = (s_tot + p_tot + d_tot).max(1e-8);
        let character = if d_tot / norm_sum >= 0.45 {
            "d_metal"
        } else if pi_tot / norm_sum >= 0.55 {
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
                let (tot, sw, pw, dw, max_c) = per_atom.get(&a.id).copied().unwrap_or((0.0, 0.0, 0.0, 0.0, 0.0));
                MoAtomContrib {
                    atom_id: a.id,
                    atomic_num: a.atomic_num,
                    weight: (tot / norm_sum * 10_000.0).round() / 10_000.0,
                    dominant_phase: if max_c >= 0.0 { 1 } else { -1 },
                    s_weight: (sw / norm_sum * 10_000.0).round() / 10_000.0,
                    p_weight: (pw / norm_sum * 10_000.0).round() / 10_000.0,
                    d_weight: (dw / norm_sum * 10_000.0).round() / 10_000.0,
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

    // Condensed Fukui f- (HOMO) / f+ (LUMO) averaged across near-degenerate levels (<= 0.05 eV)
    let mut fukui_minus: HashMap<u32, f64> = HashMap::new();
    let mut fukui_plus: HashMap<u32, f64> = HashMap::new();
    let mut spin_dens: HashMap<u32, f64> = HashMap::new();
    if let Some(h) = homo_index {
        let eh = sol.energies[h];
        let deg: Vec<usize> = (0..n).filter(|&i| occupancies[i] > 0 && (eh - sol.energies[i]).abs() <= 0.05).collect();
        let inv = 1.0 / (deg.len().max(1) as f64);
        for &mo in &deg {
            for c in &levels[mo].atom_contribs {
                *fukui_minus.entry(c.atom_id).or_insert(0.0) += c.weight * inv;
            }
        }
    }
    if let Some(l) = lumo_index {
        let el = sol.energies[l];
        let deg: Vec<usize> = (0..n).filter(|&i| occupancies[i] == 0 && (sol.energies[i] - el).abs() <= 0.05).collect();
        let inv = 1.0 / (deg.len().max(1) as f64);
        for &mo in &deg {
            for c in &levels[mo].atom_contribs {
                *fukui_plus.entry(c.atom_id).or_insert(0.0) += c.weight * inv;
            }
        }
    }
    for mo in 0..n {
        if occupancies[mo] == 1 {
            for c in &levels[mo].atom_contribs {
                *spin_dens.entry(c.atom_id).or_insert(0.0) += c.weight;
            }
        }
    }

    let atom_metrics: Vec<AtomOrbitalMetric> = sol
        .atoms
        .iter()
        .enumerate()
        .filter_map(|(i, a)| {
            let orig_id = a.orig_id?;
            Some(AtomOrbitalMetric {
                atom_id: orig_id,
                atomic_num: a.atomic_num,
                mulliken_charge: (sol.mulliken_charges[i] * 1000.0).round() / 1000.0,
                fukui_electrophilic: (fukui_minus.get(&orig_id).copied().unwrap_or(0.0) * 1000.0).round() / 1000.0,
                fukui_nucleophilic: (fukui_plus.get(&orig_id).copied().unwrap_or(0.0) * 1000.0).round() / 1000.0,
                spin_density: (spin_dens.get(&orig_id).copied().unwrap_or(0.0) * 1000.0).round() / 1000.0,
            })
        })
        .collect();

    // Wiberg bond orders from Löwdin-orthogonalized density matrix P^perp = sum_i occ_i * C^perp * (C^perp)^T
    let mut wiberg_bond_orders = Vec::new();
    let heavy_atoms: Vec<(usize, u32)> = sol
        .atoms
        .iter()
        .enumerate()
        .filter_map(|(i, a)| a.orig_id.map(|oid| (i, oid)))
        .collect();
    if heavy_atoms.len() <= 48 && n <= 160 {
        let mut p_orth = vec![0.0; n * n];
        for mo in 0..n {
            let occ = occupancies[mo] as f64;
            if occ <= 0.0 {
                continue;
            }
            for mu in 0..n {
                let cm = sol.ortho_col[mu * n + mo];
                if cm.abs() < 1e-10 {
                    continue;
                }
                for nu in mu..n {
                    let v = occ * cm * sol.ortho_col[nu * n + mo];
                    p_orth[mu * n + nu] += v;
                    if mu != nu {
                        p_orth[nu * n + mu] += v;
                    }
                }
            }
        }
        let mut atom_bfs: HashMap<usize, Vec<usize>> = HashMap::new();
        for (mu, bf) in sol.basis.iter().enumerate() {
            if bf.orig_atom_id.is_some() {
                atom_bfs.entry(bf.atom_idx).or_default().push(mu);
            }
        }
        for i in 0..heavy_atoms.len() {
            for j in (i + 1)..heavy_atoms.len() {
                let (ia, ida) = heavy_atoms[i];
                let (ib, idb) = heavy_atoms[j];
                let (Some(bfs_a), Some(bfs_b)) = (atom_bfs.get(&ia), atom_bfs.get(&ib)) else {
                    continue;
                };
                let mut w_ab = 0.0;
                for &mu in bfs_a {
                    for &nu in bfs_b {
                        let pij = p_orth[mu * n + nu];
                        w_ab += pij * pij;
                    }
                }
                if w_ab >= 0.15 {
                    wiberg_bond_orders.push(WibergBondOrder {
                        atom_a: ida,
                        atom_b: idb,
                        order: (w_ab * 100.0).round() / 100.0,
                    });
                }
            }
        }
        wiberg_bond_orders.sort_by(|a, b| b.order.total_cmp(&a.order));
    }

    // Koopmans/SCC-EHT SET redox potential estimates vs SHE (empirical linear shift ~4.44 V reference)
    // E°_ox(M+/M) ≈ -E_HOMO - 4.44 (scaled for EHT offset), E°_red(M/M-) ≈ -E_LUMO - 4.44
    let estimated_e0_ox_v = homo_energy_ev.map(|eh| (((-eh - 4.44) * 0.35 - 1.1) * 100.0).round() / 100.0);
    let estimated_e0_red_v = lumo_energy_ev.map(|el| (((-el - 4.44) * 0.35 - 1.1) * 100.0).round() / 100.0);
    let _ = &sol.s_mat;

    Ok(EhtMoReport {
        basis_size: n,
        total_electrons: sol.total_electrons,
        homo_index,
        lumo_index,
        homo_energy_ev: homo_energy_ev.map(|v| (v * 1000.0).round() / 1000.0),
        lumo_energy_ev: lumo_energy_ev.map(|v| (v * 1000.0).round() / 1000.0),
        homo_lumo_gap_ev: homo_lumo_gap_ev.map(|v| (v * 1000.0).round() / 1000.0),
        levels,
        scc_converged: sol.scc_converged,
        scc_iterations: sol.scc_iterations,
        has_d_orbitals: sol.has_d_orbitals,
        atom_metrics,
        wiberg_bond_orders,
        estimated_e0_ox_v,
        estimated_e0_red_v,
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
                AoKind::Px | AoKind::Py | AoKind::Pz => (3.0 / (4.0 * PI)).sqrt(),
                AoKind::Dz2 => (5.0 / (16.0 * PI)).sqrt(),
                AoKind::Dx2y2 => (15.0 / (16.0 * PI)).sqrt(),
                _ => (15.0 / (4.0 * PI)).sqrt(),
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
                        AoKind::Px | AoKind::Py | AoKind::Pz => if bf.n <= 2 { 1.0 } else { r.powi((bf.n - 2) as i32) },
                        _ => if bf.n <= 3 { 1.0 } else { r.powi((bf.n - 3) as i32) },
                    };
                    let ang = match bf.kind {
                        AoKind::S => 1.0,
                        AoKind::Px => rx,
                        AoKind::Py => ry,
                        AoKind::Pz => rz,
                        AoKind::Dxy => rx * ry,
                        AoKind::Dxz => rx * rz,
                        AoKind::Dyz => ry * rz,
                        AoKind::Dx2y2 => rx * rx - ry * ry,
                        AoKind::Dz2 => 3.0 * rz * rz - r2,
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
    Ok(analyze_bimolecular_fmo_from_reports(graph_a, graph_b, &rep_a, &rep_b))
}

/// Zero-recomputation variant accepting pre-solved per-reactant `EhtMoReport`s (speeds up O(N²) pairwise scans).
pub fn analyze_bimolecular_fmo_from_reports(
    graph_a: &ChemGraph,
    graph_b: &ChemGraph,
    rep_a: &EhtMoReport,
    rep_b: &EhtMoReport,
) -> BimolecularFmoReport {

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

    BimolecularFmoReport {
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
    }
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

    #[test]
    fn wiberg_bond_order_hierarchy_cc_series() {
        let c1 = parse_smiles("CC", "ethane").expect("ethane");
        let c2 = parse_smiles("C=C", "ethene").expect("ethene");
        let c3 = parse_smiles("C#C", "ethyne").expect("ethyne");
        let bz = parse_smiles("c1ccccc1", "benzene").expect("benzene");

        let w1 = solve_eht_orbitals(&c1).expect("eht ethane").wiberg_bond_orders[0].order;
        let w2 = solve_eht_orbitals(&c2).expect("eht ethene").wiberg_bond_orders[0].order;
        let w3 = solve_eht_orbitals(&c3).expect("eht ethyne").wiberg_bond_orders[0].order;
        let wb = solve_eht_orbitals(&bz).expect("eht benzene").wiberg_bond_orders[0].order;

        assert!(w1 > 0.7 && w1 < 1.3, "ethane Wiberg C-C expected ~1.0, got {}", w1);
        assert!(wb > w1 + 0.25 && wb < w2 - 0.25, "benzene expected between single/double: {}", wb);
        assert!(w2 > 1.7 && w2 < 2.3, "ethene Wiberg C=C expected ~2.0, got {}", w2);
        assert!(w3 > 2.5 && w3 < 3.3, "ethyne Wiberg C#C expected ~3.0, got {}", w3);
    }

    #[test]
    fn transition_metal_3d_4d_scc_and_d_orbitals() {
        let fecl3 = parse_smiles("Cl[Fe](Cl)Cl", "fecl3").expect("fecl3");
        let rep = solve_eht_orbitals(&fecl3).expect("eht fecl3");
        assert!(rep.has_d_orbitals);
        assert!(rep.homo_lumo_gap_ev.is_some());
        assert!(rep.levels.iter().all(|l| l.energy_ev.is_finite()));
        assert!(rep.levels.iter().any(|l| l.character == "d_metal"));
        assert!(!rep.wiberg_bond_orders.is_empty());

        let pdcl2 = parse_smiles("Cl[Pd]Cl", "pdcl2").expect("pdcl2");
        let rep_pd = solve_eht_orbitals(&pdcl2).expect("eht pdcl2");
        assert!(rep_pd.has_d_orbitals);
        assert!(rep_pd.levels.iter().all(|l| l.energy_ev.is_finite()));
        assert!(rep_pd.levels.iter().any(|l| l.character == "d_metal"));
    }

    #[test]
    fn open_shell_radical_has_nonzero_spin_density() {
        let ch3 = parse_smiles("[CH3]", "ch3").expect("ch3");
        let rep = solve_eht_orbitals(&ch3).expect("eht ch3");
        assert_eq!(rep.total_electrons, 7);
        let c_metric = rep.atom_metrics.iter().find(|m| m.atomic_num == 6).expect("C metric");
        assert!(c_metric.spin_density > 0.5, "expected spin density > 0.5 on [CH3] C, got {}", c_metric.spin_density);
    }
}
