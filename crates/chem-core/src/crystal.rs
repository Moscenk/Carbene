//! Pure-Rust crystallography engine:
//! CIF parser, symmetry-op expansion, supercell & coordination polyhedra builder,
//! and powder X-ray diffraction (XRD) simulator.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CifAsymmetricSiteCore {
    pub label: String,
    pub element: String,
    pub fx: f64,
    pub fy: f64,
    pub fz: f64,
    pub occupancy: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrystalAtomCore {
    pub index: usize,
    pub element: String,
    pub label: String,
    pub fx: f64,
    pub fy: f64,
    pub fz: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub occupancy: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedCrystalCore {
    pub name: String,
    pub formula: String,
    pub space_group: String,
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub alpha: f64,
    pub beta: f64,
    pub gamma: f64,
    pub volume_a3: f64,
    pub density_gcm3: f64,
    pub sym_ops: Vec<String>,
    pub asymmetric_sites: Vec<CifAsymmetricSiteCore>,
    pub unit_cell_atoms: Vec<CrystalAtomCore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrystalBondCore {
    pub from: usize,
    pub to: usize,
    pub length_a: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoordinationPolyhedronCore {
    pub center_index: usize,
    pub center_element: String,
    pub ligand_indices: Vec<usize>,
    pub cn: usize,
    pub mean_bond_length_a: f64,
    pub color_hex: String,
    pub faces: Vec<[usize; 3]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellEdgeCore {
    pub start: [f64; 3],
    pub end: [f64; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellAxesCore {
    pub origin: [f64; 3],
    pub a_vec: [f64; 3],
    pub b_vec: [f64; 3],
    pub c_vec: [f64; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoordStatCore {
    pub element: String,
    pub cn: f64,
    pub mean_dist_a: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrystalSupercellCore {
    pub crystal: ParsedCrystalCore,
    pub na: usize,
    pub nb: usize,
    pub nc: usize,
    pub atoms: Vec<CrystalAtomCore>,
    pub bonds: Vec<CrystalBondCore>,
    pub polyhedra: Vec<CoordinationPolyhedronCore>,
    pub cell_edges: Vec<CellEdgeCore>,
    pub axes: CellAxesCore,
    pub coordination_stats: Vec<CoordStatCore>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct XrdReflectionCore {
    pub h: i32,
    pub k: i32,
    pub l: i32,
    pub hkl_label: String,
    pub two_theta: f64,
    pub d_spacing_a: f64,
    pub rel_intensity: f64,
    pub multiplicity: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct XrdCurvePointCore {
    pub two_theta: f64,
    pub intensity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowderXrdCore {
    pub wavelength_a: f64,
    pub source_label: String,
    pub reflections: Vec<XrdReflectionCore>,
    pub curve: Vec<XrdCurvePointCore>,
}

fn atomic_mass(el: &str) -> f64 {
    match el {
        "H" => 1.008, "Li" => 6.94, "Be" => 9.012, "B" => 10.81, "C" => 12.011,
        "N" => 14.007, "O" => 15.999, "F" => 18.998, "Na" => 22.99, "Mg" => 24.305,
        "Al" => 26.982, "Si" => 28.085, "P" => 30.974, "S" => 32.06, "Cl" => 35.45,
        "K" => 39.098, "Ca" => 40.078, "Ti" => 47.867, "V" => 50.942, "Cr" => 51.996,
        "Mn" => 54.938, "Fe" => 55.845, "Co" => 58.933, "Ni" => 58.693, "Cu" => 63.546,
        "Zn" => 65.38, "Br" => 79.904, "Sr" => 87.62, "Zr" => 91.224, "Ag" => 107.868,
        "I" => 126.904, "Cs" => 132.905, "Ba" => 137.327, "Pt" => 195.084, "Au" => 196.967,
        "Pb" => 207.2, _ => 28.0,
    }
}

fn atomic_number(el: &str) -> f64 {
    match el {
        "H" => 1.0, "Li" => 3.0, "Be" => 4.0, "B" => 5.0, "C" => 6.0, "N" => 7.0,
        "O" => 8.0, "F" => 9.0, "Na" => 11.0, "Mg" => 12.0, "Al" => 13.0, "Si" => 14.0,
        "P" => 15.0, "S" => 16.0, "Cl" => 17.0, "K" => 19.0, "Ca" => 20.0, "Ti" => 22.0,
        "V" => 23.0, "Cr" => 24.0, "Mn" => 25.0, "Fe" => 26.0, "Co" => 27.0, "Ni" => 28.0,
        "Cu" => 29.0, "Zn" => 30.0, "Br" => 35.0, "Sr" => 38.0, "Zr" => 40.0, "Ag" => 47.0,
        "I" => 53.0, "Cs" => 55.0, "Ba" => 56.0, "Pt" => 78.0, "Au" => 79.0, "Pb" => 82.0,
        _ => 14.0,
    }
}

fn bond_radius_a(el: &str) -> f64 {
    match el {
        "H" => 0.37, "Li" => 1.28, "B" => 0.85, "C" => 0.77, "N" => 0.75, "O" => 1.26,
        "F" => 1.19, "Na" => 1.16, "Mg" => 0.86, "Al" => 0.68, "Si" => 1.11, "P" => 1.07,
        "S" => 1.70, "Cl" => 1.67, "K" => 1.52, "Ca" => 1.14, "Ti" => 0.75, "V" => 0.72,
        "Cr" => 0.76, "Mn" => 0.81, "Fe" => 0.78, "Co" => 0.75, "Ni" => 0.70, "Cu" => 0.87,
        "Zn" => 0.88, "Br" => 1.82, "Sr" => 1.32, "Zr" => 0.86, "Ag" => 1.29, "I" => 2.06,
        "Cs" => 1.81, "Ba" => 1.49, "Pt" => 1.36, "Au" => 1.44, "Pb" => 1.33, _ => 1.2,
    }
}

fn poly_color(el: &str) -> &'static str {
    match el {
        "Ti" => "#0ea5e9", "Fe" => "#ea580c", "Al" => "#94a3b8", "Si" => "#f59e0b",
        "Ca" => "#22c55e", "Na" => "#a855f7", "Zn" => "#6366f1", "Cu" => "#d97706",
        "Mn" => "#ec4899", "Cr" => "#14b8a6", _ => "#38bdf8",
    }
}

fn strip_cif_num(raw: &str) -> Option<f64> {
    let mut out = String::with_capacity(raw.len());
    let mut in_paren = false;
    for ch in raw.chars() {
        if ch == '(' {
            in_paren = true;
        } else if ch == ')' {
            in_paren = false;
        } else if !in_paren {
            out.push(ch);
        }
    }
    let v = out.trim().parse::<f64>().ok()?;
    if v.is_finite() { Some(v) } else { None }
}

fn clean_el(raw: &str) -> String {
    let chars: Vec<char> = raw.trim().chars().collect();
    if chars.is_empty() || !chars[0].is_ascii_uppercase() {
        return "X".to_string();
    }
    if chars.len() >= 2 && chars[1].is_ascii_lowercase() {
        format!("{}{}", chars[0], chars[1])
    } else {
        chars[0].to_string()
    }
}

fn tokenize_cif_line(line: &str) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        if chars[i] == '\'' || chars[i] == '"' {
            let q = chars[i];
            i += 1;
            let start = i;
            while i < chars.len() && chars[i] != q {
                i += 1;
            }
            out.push(chars[start..i].iter().collect());
            if i < chars.len() && chars[i] == q {
                i += 1;
            }
        } else {
            let start = i;
            while i < chars.len() && !chars[i].is_whitespace() {
                i += 1;
            }
            out.push(chars[start..i].iter().collect());
        }
    }
    out
}

fn wrap01(v: f64) -> f64 {
    let w = v - v.floor();
    if w >= 1.0 - 1e-6 || w < 1e-6 { 0.0 } else { w }
}

fn eval_sym_expr(expr: &str, x: f64, y: f64, z: f64) -> f64 {
    let norm: String = expr.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
    let mut acc = 0.0_f64;
    let mut cur = String::new();
    let flush = |tok: &str, acc: &mut f64| {
        if tok.is_empty() {
            return;
        }
        let (sign, body) = if let Some(r) = tok.strip_prefix('+') {
            (1.0, r)
        } else if let Some(r) = tok.strip_prefix('-') {
            (-1.0, r)
        } else {
            (1.0, tok)
        };
        if body == "x" {
            *acc += sign * x;
        } else if body == "y" {
            *acc += sign * y;
        } else if body == "z" {
            *acc += sign * z;
        } else if let Some((num_s, den_s)) = body.split_once('/') {
            if let (Ok(num), Ok(den)) = (num_s.parse::<f64>(), den_s.parse::<f64>()) {
                if den.abs() > 1e-12 {
                    *acc += sign * (num / den);
                }
            }
        } else if let Ok(v) = body.parse::<f64>() {
            *acc += sign * v;
        }
    };
    for ch in norm.chars() {
        if (ch == '+' || ch == '-') && !cur.is_empty() {
            flush(&cur, &mut acc);
            cur.clear();
        }
        cur.push(ch);
    }
    flush(&cur, &mut acc);
    wrap01(acc)
}

fn eval_sym_op(op: &str, fx: f64, fy: f64, fz: f64) -> [f64; 3] {
    let parts: Vec<&str> = op.split(',').collect();
    if parts.len() != 3 {
        return [wrap01(fx), wrap01(fy), wrap01(fz)];
    }
    [
        eval_sym_expr(parts[0], fx, fy, fz),
        eval_sym_expr(parts[1], fx, fy, fz),
        eval_sym_expr(parts[2], fx, fy, fz),
    ]
}

pub fn frac_to_cart_matrix(a: f64, b: f64, c: f64, alpha_deg: f64, beta_deg: f64, gamma_deg: f64) -> [[f64; 3]; 3] {
    let rad = std::f64::consts::PI / 180.0;
    let cos_a = (alpha_deg * rad).cos();
    let cos_b = (beta_deg * rad).cos();
    let cos_g = (gamma_deg * rad).cos();
    let sin_g = (gamma_deg * rad).sin().max(1e-6);
    let ax = a;
    let bx = b * cos_g;
    let by = b * sin_g;
    let cx = c * cos_b;
    let cy = (c * (cos_a - cos_b * cos_g)) / sin_g;
    let cz = (c * c - cx * cx - cy * cy).max(1e-8).sqrt();
    [[ax, bx, cx], [0.0, by, cy], [0.0, 0.0, cz]]
}

fn apply_m3(m: &[[f64; 3]; 3], fx: f64, fy: f64, fz: f64) -> [f64; 3] {
    [
        m[0][0] * fx + m[0][1] * fy + m[0][2] * fz,
        m[1][0] * fx + m[1][1] * fy + m[1][2] * fz,
        m[2][0] * fx + m[2][1] * fy + m[2][2] * fz,
    ]
}

fn frac_dist_periodic(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = (a[0] - b[0]).abs();
    let dy = (a[1] - b[1]).abs();
    let dz = (a[2] - b[2]).abs();
    let wx = dx.min(1.0 - dx);
    let wy = dy.min(1.0 - dy);
    let wz = dz.min(1.0 - dz);
    (wx * wx + wy * wy + wz * wz).sqrt()
}

fn gcd(x: usize, y: usize) -> usize {
    if y == 0 { x } else { gcd(y, x % y) }
}

pub fn parse_cif_text_core(cif_text: &str, fallback_name: &str) -> ParsedCrystalCore {
    let lines: Vec<&str> = cif_text.lines().collect();
    let mut name = fallback_name.to_string();
    let mut formula = String::new();
    let mut space_group = "P 1".to_string();
    let (mut a, mut b, mut c) = (5.0_f64, 5.0_f64, 5.0_f64);
    let (mut alpha, mut beta, mut gamma) = (90.0_f64, 90.0_f64, 90.0_f64);
    let mut sym_ops: Vec<String> = Vec::new();
    let mut asym: Vec<CifAsymmetricSiteCore> = Vec::new();

    let mut i = 0usize;
    while i < lines.len() {
        let raw = lines[i].trim();
        if raw.is_empty() || raw.starts_with('#') {
            i += 1;
            continue;
        }
        if let Some(rest) = raw.strip_prefix("data_") {
            if !rest.trim().is_empty() && name == fallback_name {
                name = rest.trim().to_string();
            }
            i += 1;
            continue;
        }
        if raw.eq_ignore_ascii_case("loop_") {
            let mut cols: Vec<String> = Vec::new();
            let mut j = i + 1;
            while j < lines.len() && lines[j].trim().starts_with('_') {
                cols.push(lines[j].trim().to_ascii_lowercase());
                j += 1;
            }
            let is_sym = cols.iter().any(|col| {
                col == "_symmetry_equiv_pos_as_xyz" || col == "_space_group_symop_operation_xyz"
            });
            let is_atom = cols.iter().any(|col| col == "_atom_site_fract_x");
            while j < lines.len() {
                let l = lines[j].trim();
                if l.is_empty() || l.starts_with('#') {
                    j += 1;
                    continue;
                }
                if l.starts_with('_') || l.eq_ignore_ascii_case("loop_") || l.starts_with("data_") {
                    break;
                }
                let toks = tokenize_cif_line(l);
                if is_sym && !toks.is_empty() {
                    let sym_idx = cols
                        .iter()
                        .position(|col| col == "_symmetry_equiv_pos_as_xyz" || col == "_space_group_symop_operation_xyz")
                        .unwrap_or(toks.len() - 1);
                    if let Some(op) = toks.get(sym_idx) {
                        if op.contains(',') {
                            sym_ops.push(op.clone());
                        }
                    }
                } else if is_atom && toks.len() >= cols.len() {
                    let ix = cols.iter().position(|c| c == "_atom_site_fract_x");
                    let iy = cols.iter().position(|c| c == "_atom_site_fract_y");
                    let iz = cols.iter().position(|c| c == "_atom_site_fract_z");
                    if let (Some(ix), Some(iy), Some(iz)) = (ix, iy, iz) {
                        if let (Some(fx), Some(fy), Some(fz)) = (
                            strip_cif_num(&toks[ix]),
                            strip_cif_num(&toks[iy]),
                            strip_cif_num(&toks[iz]),
                        ) {
                            let label = cols
                                .iter()
                                .position(|c| c == "_atom_site_label")
                                .and_then(|k| toks.get(k))
                                .cloned()
                                .unwrap_or_else(|| format!("Atom{}", asym.len() + 1));
                            let raw_type = cols
                                .iter()
                                .position(|c| c == "_atom_site_type_symbol")
                                .and_then(|k| toks.get(k))
                                .map(String::as_str)
                                .unwrap_or(&label);
                            let occ = cols
                                .iter()
                                .position(|c| c == "_atom_site_occupancy")
                                .and_then(|k| toks.get(k))
                                .and_then(|s| strip_cif_num(s))
                                .unwrap_or(1.0);
                            let element = clean_el(raw_type);
                            asym.push(CifAsymmetricSiteCore {
                                label,
                                element,
                                fx: wrap01(fx),
                                fy: wrap01(fy),
                                fz: wrap01(fz),
                                occupancy: occ,
                            });
                        }
                    }
                }
                j += 1;
            }
            i = j;
            continue;
        }
        if raw.starts_with('_') {
            if let Some((k_raw, v_raw)) = raw.split_once(char::is_whitespace) {
                let key = k_raw.to_ascii_lowercase();
                let val = v_raw.trim().trim_matches(|c| c == '\'' || c == '"').trim();
                match key.as_str() {
                    "_cell_length_a" => { if let Some(v) = strip_cif_num(val) { a = v; } }
                    "_cell_length_b" => { if let Some(v) = strip_cif_num(val) { b = v; } }
                    "_cell_length_c" => { if let Some(v) = strip_cif_num(val) { c = v; } }
                    "_cell_angle_alpha" => { if let Some(v) = strip_cif_num(val) { alpha = v; } }
                    "_cell_angle_beta" => { if let Some(v) = strip_cif_num(val) { beta = v; } }
                    "_cell_angle_gamma" => { if let Some(v) = strip_cif_num(val) { gamma = v; } }
                    "_symmetry_space_group_name_h-m" | "_space_group_name_h-m_alt" => {
                        if !val.is_empty() && val != "?" { space_group = val.to_string(); }
                    }
                    "_chemical_formula_sum" | "_chemical_formula_structural" => {
                        if !val.is_empty() && formula.is_empty() { formula = val.to_string(); }
                    }
                    "_chemical_name_common" | "_chemical_name_mineral" => {
                        if !val.is_empty() { name = val.to_string(); }
                    }
                    _ => {}
                }
            }
        }
        i += 1;
    }

    let eff_ops = if sym_ops.is_empty() { vec!["x,y,z".to_string()] } else { sym_ops };
    let m = frac_to_cart_matrix(a, b, c, alpha, beta, gamma);
    let mut unit_cell_atoms: Vec<CrystalAtomCore> = Vec::new();
    for site in &asym {
        for op in &eff_ops {
            let [fx, fy, fz] = eval_sym_op(op, site.fx, site.fy, site.fz);
            let dup = unit_cell_atoms.iter().any(|ex| {
                ex.element == site.element && frac_dist_periodic([ex.fx, ex.fy, ex.fz], [fx, fy, fz]) < 0.025
            });
            if dup {
                continue;
            }
            let [x, y, z] = apply_m3(&m, fx, fy, fz);
            unit_cell_atoms.push(CrystalAtomCore {
                index: unit_cell_atoms.len(),
                element: site.element.clone(),
                label: site.label.clone(),
                fx, fy, fz, x, y, z,
                occupancy: site.occupancy,
            });
        }
    }

    let volume_a3 = (m[0][0] * m[1][1] * m[2][2]).abs();
    let mass_u: f64 = unit_cell_atoms.iter().map(|at| atomic_mass(&at.element) * at.occupancy).sum();
    let density = if volume_a3 > 1e-6 { mass_u * 1.66054 / volume_a3 } else { 0.0 };
    if formula.is_empty() {
        let mut counts: Vec<(String, usize)> = Vec::new();
        for at in &unit_cell_atoms {
            if let Some(e) = counts.iter_mut().find(|(el, _)| *el == at.element) {
                e.1 += 1;
            } else {
                counts.push((at.element.clone(), 1));
            }
        }
        let g = counts.iter().map(|(_, c)| *c).reduce(gcd).unwrap_or(1).max(1);
        formula = counts
            .iter()
            .map(|(el, c)| {
                let r = c / g;
                if r > 1 { format!("{el}{r}") } else { el.clone() }
            })
            .collect::<Vec<_>>()
            .join(" ");
    }

    ParsedCrystalCore {
        name,
        formula,
        space_group,
        a, b, c, alpha, beta, gamma,
        volume_a3: (volume_a3 * 100.0).round() / 100.0,
        density_gcm3: (density * 1000.0).round() / 1000.0,
        sym_ops: eff_ops,
        asymmetric_sites: asym,
        unit_cell_atoms,
    }
}

fn build_poly_faces(center: &CrystalAtomCore, ligands: &[&CrystalAtomCore]) -> Vec<[usize; 3]> {
    let n = ligands.len();
    if !(4..=12).contains(&n) {
        return Vec::new();
    }
    let sub = |a: &CrystalAtomCore, b: &CrystalAtomCore| [a.x - b.x, a.y - b.y, a.z - b.z];
    let cross = |u: [f64; 3], v: [f64; 3]| [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let dot = |u: [f64; 3], v: [f64; 3]| u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    let mut faces = Vec::new();
    for i in 0..n {
        for j in (i + 1)..n {
            for k in (j + 1)..n {
                let (vi, vj, vk) = (ligands[i], ligands[j], ligands[k]);
                let e1 = sub(vj, vi);
                let e2 = sub(vk, vi);
                let cr = cross(e1, e2);
                let nlen = dot(cr, cr).sqrt();
                if nlen < 1e-6 {
                    continue;
                }
                let mut normal = [cr[0] / nlen, cr[1] / nlen, cr[2] / nlen];
                let from_c = sub(vi, center);
                if dot(normal, from_c) < 0.0 {
                    normal = [-normal[0], -normal[1], -normal[2]];
                }
                let mut inside = true;
                for m in 0..n {
                    if m == i || m == j || m == k {
                        continue;
                    }
                    if dot(normal, sub(ligands[m], vi)) > 0.08 {
                        inside = false;
                        break;
                    }
                }
                if inside {
                    let f = if dot(cr, from_c) >= 0.0 {
                        [vi.index, vj.index, vk.index]
                    } else {
                        [vi.index, vk.index, vj.index]
                    };
                    faces.push(f);
                }
            }
        }
    }
    faces
}

fn is_anion_el(el: &str) -> bool {
    matches!(el, "O" | "F" | "Cl" | "Br" | "I" | "S")
}

pub fn build_crystal_supercell_core(crystal: &ParsedCrystalCore, na: usize, nb: usize, nc: usize) -> CrystalSupercellCore {
    let m = frac_to_cart_matrix(crystal.a, crystal.b, crystal.c, crystal.alpha, crystal.beta, crystal.gamma);
    let mut atoms = Vec::with_capacity(crystal.unit_cell_atoms.len() * na * nb * nc);
    for ia in 0..na {
        for ib in 0..nb {
            for ic in 0..nc {
                for u in &crystal.unit_cell_atoms {
                    let (fx, fy, fz) = (u.fx + ia as f64, u.fy + ib as f64, u.fz + ic as f64);
                    let [x, y, z] = apply_m3(&m, fx, fy, fz);
                    atoms.push(CrystalAtomCore {
                        index: atoms.len(),
                        element: u.element.clone(),
                        label: u.label.clone(),
                        fx, fy, fz, x, y, z,
                        occupancy: u.occupancy,
                    });
                }
            }
        }
    }
    let mut bonds = Vec::new();
    let mut nbrs: Vec<Vec<(usize, f64)>> = vec![Vec::new(); atoms.len()];
    for i in 0..atoms.len() {
        let r1 = bond_radius_a(&atoms[i].element);
        for j in (i + 1)..atoms.len() {
            let r2 = bond_radius_a(&atoms[j].element);
            let dx = atoms[i].x - atoms[j].x;
            let dy = atoms[i].y - atoms[j].y;
            let dz = atoms[i].z - atoms[j].z;
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            let max_bond = (r1 + r2) * 1.18;
            let both_same_anion = is_anion_el(&atoms[i].element) && atoms[i].element == atoms[j].element;
            if dist > 0.6 && dist <= max_bond && (!both_same_anion || dist < 2.2) {
                bonds.push(CrystalBondCore { from: i, to: j, length_a: (dist * 1000.0).round() / 1000.0 });
                nbrs[i].push((j, dist));
                nbrs[j].push((i, dist));
            }
        }
    }
    let mut polyhedra = Vec::new();
    let mut stats: HashMap<String, (f64, f64, usize)> = HashMap::new();
    for i in 0..atoms.len() {
        let cn = nbrs[i].len();
        if cn > 0 {
            let mean_d: f64 = nbrs[i].iter().map(|(_, d)| *d).sum::<f64>() / cn as f64;
            let e = stats.entry(atoms[i].element.clone()).or_insert((0.0, 0.0, 0));
            e.0 += cn as f64;
            e.1 += mean_d;
            e.2 += 1;
        }
        if !is_anion_el(&atoms[i].element) && (4..=8).contains(&cn) {
            let ligs: Vec<&CrystalAtomCore> = nbrs[i].iter().map(|(idx, _)| &atoms[*idx]).collect();
            let faces = build_poly_faces(&atoms[i], &ligs);
            if faces.len() >= 4 {
                let mean_d: f64 = nbrs[i].iter().map(|(_, d)| *d).sum::<f64>() / cn as f64;
                polyhedra.push(CoordinationPolyhedronCore {
                    center_index: i,
                    center_element: atoms[i].element.clone(),
                    ligand_indices: ligs.iter().map(|l| l.index).collect(),
                    cn,
                    mean_bond_length_a: (mean_d * 1000.0).round() / 1000.0,
                    color_hex: poly_color(&atoms[i].element).to_string(),
                    faces,
                });
            }
        }
    }
    let coordination_stats = stats
        .into_iter()
        .map(|(el, (sc, sd, cnt))| CoordStatCore {
            element: el,
            cn: ((sc / cnt.max(1) as f64) * 10.0).round() / 10.0,
            mean_dist_a: ((sd / cnt.max(1) as f64) * 1000.0).round() / 1000.0,
        })
        .collect();
    let pt = |fx: f64, fy: f64, fz: f64| apply_m3(&m, fx, fy, fz);
    let (c000, c100, c010, c001) = (pt(0.0, 0.0, 0.0), pt(1.0, 0.0, 0.0), pt(0.0, 1.0, 0.0), pt(0.0, 0.0, 1.0));
    let (c110, c101, c011, c111) = (pt(1.0, 1.0, 0.0), pt(1.0, 0.0, 1.0), pt(0.0, 1.0, 1.0), pt(1.0, 1.0, 1.0));
    let cell_edges = vec![
        CellEdgeCore { start: c000, end: c100 }, CellEdgeCore { start: c000, end: c010 }, CellEdgeCore { start: c000, end: c001 },
        CellEdgeCore { start: c100, end: c110 }, CellEdgeCore { start: c100, end: c101 },
        CellEdgeCore { start: c010, end: c110 }, CellEdgeCore { start: c010, end: c011 },
        CellEdgeCore { start: c001, end: c101 }, CellEdgeCore { start: c001, end: c011 },
        CellEdgeCore { start: c110, end: c111 }, CellEdgeCore { start: c101, end: c111 }, CellEdgeCore { start: c011, end: c111 },
    ];
    CrystalSupercellCore {
        crystal: crystal.clone(),
        na, nb, nc, atoms, bonds, polyhedra, cell_edges,
        axes: CellAxesCore { origin: c000, a_vec: c100, b_vec: c010, c_vec: c001 },
        coordination_stats,
    }
}

fn invert_3x3(m: &[[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let (a, b, c) = (m[0][0], m[0][1], m[0][2]);
    let (d, e, f) = (m[1][0], m[1][1], m[1][2]);
    let (g, h, i) = (m[2][0], m[2][1], m[2][2]);
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    let inv = 1.0 / if det.abs() > 1e-12 { det } else { 1e-12 };
    [
        [(e * i - f * h) * inv, (c * h - b * i) * inv, (b * f - c * e) * inv],
        [(f * g - d * i) * inv, (a * i - c * g) * inv, (c * d - a * f) * inv],
        [(d * h - e * g) * inv, (b * g - a * h) * inv, (a * e - b * d) * inv],
    ]
}

pub fn simulate_powder_xrd_core(
    crystal: &ParsedCrystalCore,
    wavelength_a: f64,
    source_label: &str,
    tt_min: f64,
    tt_max: f64,
    fwhm_deg: f64,
) -> PowderXrdCore {
    let m = frac_to_cart_matrix(crystal.a, crystal.b, crystal.c, crystal.alpha, crystal.beta, crystal.gamma);
    let inv_m = invert_3x3(&m);
    let d_min = wavelength_a / (2.0 * (((tt_max + 1.0) * std::f64::consts::PI) / 360.0).sin().max(1e-6));
    let h_max = ((crystal.a / d_min.max(0.4)).ceil() as i32).clamp(2, 12);
    let k_max = ((crystal.b / d_min.max(0.4)).ceil() as i32).clamp(2, 12);
    let l_max = ((crystal.c / d_min.max(0.4)).ceil() as i32).clamp(2, 12);

    let mut raw: Vec<(i32, i32, i32, f64, f64, f64)> = Vec::new();
    for h in -h_max..=h_max {
        for k in -k_max..=k_max {
            for l in -l_max..=l_max {
                if h == 0 && k == 0 && l == 0 {
                    continue;
                }
                let qx = h as f64 * inv_m[0][0] + k as f64 * inv_m[1][0] + l as f64 * inv_m[2][0];
                let qy = h as f64 * inv_m[0][1] + k as f64 * inv_m[1][1] + l as f64 * inv_m[2][1];
                let qz = h as f64 * inv_m[0][2] + k as f64 * inv_m[1][2] + l as f64 * inv_m[2][2];
                let q_len = (qx * qx + qy * qy + qz * qz).sqrt();
                if q_len < 1e-8 {
                    continue;
                }
                let d = 1.0 / q_len;
                let sin_t = wavelength_a / (2.0 * d);
                if sin_t <= 0.0 || sin_t >= 0.999 {
                    continue;
                }
                let theta = sin_t.asin();
                let tt = 2.0 * theta * 180.0 / std::f64::consts::PI;
                if tt < tt_min - 1.0 || tt > tt_max + 1.0 {
                    continue;
                }
                let s = sin_t / wavelength_a;
                let s2 = s * s;
                let (mut re, mut im) = (0.0_f64, 0.0_f64);
                for at in &crystal.unit_cell_atoms {
                    let phase = 2.0 * std::f64::consts::PI * (h as f64 * at.fx + k as f64 * at.fy + l as f64 * at.fz);
                    let f = atomic_number(&at.element) * (0.62 * (-9.5 * s2).exp() + 0.38 * (-32.0 * s2).exp()) * at.occupancy;
                    re += f * phase.cos();
                    im += f * phase.sin();
                }
                let f2 = re * re + im * im;
                if f2 < 1e-4 {
                    continue;
                }
                let cos_t = theta.cos();
                let cos_2t = (2.0 * theta).cos();
                let lp = (1.0 + cos_2t * cos_2t) / (sin_t * sin_t * cos_t);
                raw.push((h, k, l, tt, d, f2 * lp));
            }
        }
    }
    raw.sort_by(|a, b| a.3.partial_cmp(&b.3).unwrap_or(std::cmp::Ordering::Equal));

    let hkl_score = |h: i32, k: i32, l: i32| {
        (if h >= 0 { 10.0 } else { 0.0 })
            + (if k >= 0 { 10.0 } else { 0.0 })
            + (if l >= 0 { 10.0 } else { 0.0 })
            + h as f64 * 0.1
            + k as f64 * 0.05
            + l as f64 * 0.01
    };
    let mut merged: Vec<(i32, i32, i32, f64, f64, f64, usize, f64)> = Vec::new();
    for (h, k, l, tt, d, inten) in raw {
        if let Some(prev) = merged.last_mut() {
            if (tt - prev.3).abs() <= 0.08 {
                prev.5 += inten;
                prev.6 += 1;
                let sc = hkl_score(h, k, l);
                if sc > prev.7 {
                    prev.0 = h;
                    prev.1 = k;
                    prev.2 = l;
                    prev.7 = sc;
                }
                continue;
            }
        }
        merged.push((h, k, l, tt, d, inten, 1, hkl_score(h, k, l)));
    }

    let max_int = merged.iter().map(|m| m.5).fold(1e-9_f64, f64::max);
    let reflections: Vec<XrdReflectionCore> = merged
        .into_iter()
        .filter(|m| (m.5 / max_int) * 100.0 >= 0.4)
        .map(|m| XrdReflectionCore {
            h: m.0, k: m.1, l: m.2,
            hkl_label: format!("({}{}{})", m.0, m.1, m.2),
            two_theta: (m.3 * 100.0).round() / 100.0,
            d_spacing_a: (m.4 * 1000.0).round() / 1000.0,
            rel_intensity: ((m.5 / max_int) * 1000.0).round() / 10.0,
            multiplicity: m.6,
        })
        .collect();

    let sigma = fwhm_deg / (2.0 * (2.0 * std::f64::consts::LN_2).sqrt());
    let gamma = fwhm_deg * 0.5;
    let mut curve = Vec::new();
    let mut tt = tt_min;
    while tt <= tt_max + 1e-6 {
        let mut val = 0.0_f64;
        for rf in &reflections {
            let dx = tt - rf.two_theta;
            if dx.abs() > fwhm_deg * 8.0 {
                continue;
            }
            let gauss = (-(dx * dx) / (2.0 * sigma * sigma)).exp();
            let lorentz = 1.0 / (1.0 + (dx / gamma) * (dx / gamma));
            val += rf.rel_intensity * (0.65 * gauss + 0.35 * lorentz);
        }
        curve.push(XrdCurvePointCore {
            two_theta: (tt * 100.0).round() / 100.0,
            intensity: (val.min(100.0) * 100.0).round() / 100.0,
        });
        tt += 0.2;
    }

    PowderXrdCore {
        wavelength_a,
        source_label: source_label.to_string(),
        reflections,
        curve,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nacl_cif_and_simulates_xrd() {
        let cif = "data_NaCl\n_cell_length_a 5.64\n_cell_length_b 5.64\n_cell_length_c 5.64\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_symmetry_equiv_pos_as_xyz\n'x,y,z'\n'x+1/2,y+1/2,z'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nNa1 Na 0 0 0\nCl1 Cl 0.5 0 0\n";
        let c = parse_cif_text_core(cif, "NaCl");
        assert!(c.unit_cell_atoms.len() >= 4);
        let sc = build_crystal_supercell_core(&c, 1, 1, 1);
        assert!(!sc.cell_edges.is_empty());
        let xrd = simulate_powder_xrd_core(&c, 1.5406, "CuKa", 10.0, 90.0, 0.35);
        assert!(!xrd.reflections.is_empty());
    }
}
