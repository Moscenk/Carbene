//! 纯 Rust 3D 构象生成与 UFF 风格通用力场能量最小化引擎（覆盖全周期表含过渡金属）
//!
//! 流程：
//! 1. 若分子尚未具备 2D 坐标，自动调用 `layout_2d::generate_2d_coords`；
//! 2. 根据杂化态（sp3 四面体交错、sp2/芳香共面、sp 线性）赋初值 `z` 起伏以打破平面简并；
//! 3. 执行 UFF 风格梯度下降最小化（谐振键伸缩 + 键角弯曲 + sp2/芳环共面约束 + 非键范德华排斥），
//!    直接写入 `atom.pos_3d`，供 3D 视图或 L3 xTB/ORCA 直接使用。

use std::f64::consts::PI;
use serde::{Deserialize, Serialize};

use crate::graph::ChemGraph;
use crate::layout_2d::generate_2d_coords;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conformer3DReport {
    pub initial_energy: f64,
    pub final_energy: f64,
    pub iterations: usize,
    pub converged: bool,
    pub atom_count: usize,
}

/// 为分子生成 3D 构象并用 UFF 风格力场执行能量最小化（原地填充 `atom.pos_3d`）
pub fn generate_3d_conformer(graph: &mut ChemGraph, max_iters: usize) -> Conformer3DReport {
    let n = graph.atoms.len();
    if n == 0 {
        return Conformer3DReport {
            initial_energy: 0.0,
            final_energy: 0.0,
            iterations: 0,
            converged: true,
            atom_count: 0,
        };
    }

    // 若 2D 坐标全为零或呈退化共线，先做 2D 自动排版作为高质量拓扑种子
    let has_spread = graph
        .atoms
        .iter()
        .any(|a| a.pos_2d[1].abs() > 1e-3);
    if !has_spread && n > 2 {
        generate_2d_coords(graph);
    }

    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);

    // 1. 初始化 3D 坐标：sp3 原子赋予确定性 z 起伏，芳香/sp2 原子保持近似平面
    let mut pos: Vec<[f64; 3]> = Vec::with_capacity(n);
    for (i, atom) in graph.atoms.iter().enumerate() {
        if let Some(p3) = atom.pos_3d {
            pos.push(p3);
        } else {
            let is_planar = rings.atom_is_aromatic[i] || topo.max_bond_order[i] >= 2;
            let z = if is_planar {
                0.0
            } else {
                // 按索引奇偶与度赋予四面体初始起伏，避免卡在平面鞍点
                let sign = if i % 2 == 0 { 1.0 } else { -1.0 };
                sign * 0.45 * ((i % 3 + 1) as f64 * 0.4)
            };
            pos.push([atom.pos_2d[0], atom.pos_2d[1], z]);
        }
    }

    // 2. 预计算键理想长度 r0、键角三元组 (i, center, k, theta0)、非键排除表
    let mut bond_terms: Vec<(usize, usize, f64, f64)> = Vec::with_capacity(graph.bonds.len());
    let mut bonded_pairs = vec![false; n * n];
    for b in &graph.bonds {
        if let (Some(u), Some(v)) = (topo.atom_index(b.from), topo.atom_index(b.to)) {
            if u == v {
                continue;
            }
            let r0 = ideal_bond_length(
                graph.atoms[u].atomic_num,
                graph.atoms[v].atomic_num,
                b.order,
                rings.atom_is_aromatic[u] && rings.atom_is_aromatic[v],
            );
            let kb = 300.0 * (b.order as f64).min(3.0);
            bond_terms.push((u, v, r0, kb));
            bonded_pairs[u * n + v] = true;
            bonded_pairs[v * n + u] = true;
        }
    }

    let mut angle_terms: Vec<(usize, usize, usize, f64, f64)> = Vec::new();
    let mut angle_13 = vec![false; n * n];
    for c in 0..n {
        let nbs = topo.neighbors(c);
        if nbs.len() < 2 {
            continue;
        }
        let theta0 = ideal_angle_rad(
            graph.atoms[c].atomic_num,
            topo.max_bond_order[c],
            rings.atom_is_aromatic[c],
            rings.atom_smallest_ring[c],
            nbs.len(),
        );
        for a in 0..nbs.len() {
            for b in (a + 1)..nbs.len() {
                let u = nbs[a].to;
                let v = nbs[b].to;
                angle_terms.push((u, c, v, theta0, 60.0));
                angle_13[u * n + v] = true;
                angle_13[v * n + u] = true;
            }
        }
    }

    // sp2 / 芳环中心共面约束（三配位平面中心：中心原子应落在三个邻居所确定的平面内）
    let mut planar_centers: Vec<(usize, usize, usize, usize)> = Vec::new();
    for c in 0..n {
        let nbs = topo.neighbors(c);
        if nbs.len() == 3 && (rings.atom_is_aromatic[c] || topo.max_bond_order[c] == 2) {
            planar_centers.push((c, nbs[0].to, nbs[1].to, nbs[2].to));
        }
    }

    let iters = max_iters.clamp(10, 400);
    let mut grad = vec![[0.0_f64; 3]; n];
    let initial_energy = eval_energy_and_grad(
        &pos,
        graph,
        &bond_terms,
        &angle_terms,
        &planar_centers,
        &bonded_pairs,
        &angle_13,
        &mut grad,
    );

    let mut step_size = 0.004_f64;
    let mut cur_energy = initial_energy;
    let mut done_iters = 0usize;
    let mut converged = false;

    for it in 0..iters {
        done_iters = it + 1;
        let max_g = grad
            .iter()
            .map(|g| (g[0] * g[0] + g[1] * g[1] + g[2] * g[2]).sqrt())
            .fold(0.0_f64, f64::max);
        if max_g < 0.05 {
            converged = true;
            break;
        }

        // 限制单步最大原子位移 <= 0.12 Å，保证数值绝对稳定
        let scale = step_size.min(0.12 / max_g.max(1e-6));
        let mut trial = pos.clone();
        for i in 0..n {
            trial[i][0] -= grad[i][0] * scale;
            trial[i][1] -= grad[i][1] * scale;
            trial[i][2] -= grad[i][2] * scale;
        }

        let mut trial_grad = vec![[0.0_f64; 3]; n];
        let trial_e = eval_energy_and_grad(
            &trial,
            graph,
            &bond_terms,
            &angle_terms,
            &planar_centers,
            &bonded_pairs,
            &angle_13,
            &mut trial_grad,
        );

        if trial_e <= cur_energy {
            pos = trial;
            grad = trial_grad;
            cur_energy = trial_e;
            step_size = (step_size * 1.15).min(0.02);
        } else {
            step_size *= 0.5;
            if step_size < 1e-6 {
                break;
            }
        }
    }

    // 质心归零并写回 atom.pos_3d
    let mut mean = [0.0_f64; 3];
    for p in &pos {
        mean[0] += p[0];
        mean[1] += p[1];
        mean[2] += p[2];
    }
    let inv_n = 1.0 / (n as f64);
    for (i, atom) in graph.atoms.iter_mut().enumerate() {
        atom.pos_3d = Some([
            ((pos[i][0] - mean[0] * inv_n) * 10000.0).round() / 10000.0,
            ((pos[i][1] - mean[1] * inv_n) * 10000.0).round() / 10000.0,
            ((pos[i][2] - mean[2] * inv_n) * 10000.0).round() / 10000.0,
        ]);
    }

    Conformer3DReport {
        initial_energy: (initial_energy * 100.0).round() / 100.0,
        final_energy: (cur_energy * 100.0).round() / 100.0,
        iterations: done_iters,
        converged,
        atom_count: n,
    }
}

#[allow(clippy::too_many_arguments)]
fn eval_energy_and_grad(
    pos: &[[f64; 3]],
    graph: &ChemGraph,
    bond_terms: &[(usize, usize, f64, f64)],
    angle_terms: &[(usize, usize, usize, f64, f64)],
    planar_centers: &[(usize, usize, usize, usize)],
    bonded_pairs: &[bool],
    angle_13: &[bool],
    grad: &mut [[f64; 3]],
) -> f64 {
    let n = pos.len();
    for g in grad.iter_mut() {
        *g = [0.0, 0.0, 0.0];
    }
    let mut energy = 0.0_f64;

    // 1. 键伸缩能 E = 0.5 * kb * (r - r0)^2
    for &(u, v, r0, kb) in bond_terms {
        let dx = pos[v][0] - pos[u][0];
        let dy = pos[v][1] - pos[u][1];
        let dz = pos[v][2] - pos[u][2];
        let r = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-5);
        let dr = r - r0;
        energy += 0.5 * kb * dr * dr;
        let coeff = kb * dr / r;
        grad[u][0] -= coeff * dx;
        grad[u][1] -= coeff * dy;
        grad[u][2] -= coeff * dz;
        grad[v][0] += coeff * dx;
        grad[v][1] += coeff * dy;
        grad[v][2] += coeff * dz;
    }

    // 2. 键角弯曲能（采用余弦势 E = 0.5 * ka * (cos(theta) - cos(theta0))^2，梯度处处光滑）
    for &(u, c, v, theta0, ka) in angle_terms {
        let ux = pos[u][0] - pos[c][0];
        let uy = pos[u][1] - pos[c][1];
        let uz = pos[u][2] - pos[c][2];
        let vx = pos[v][0] - pos[c][0];
        let vy = pos[v][1] - pos[c][1];
        let vz = pos[v][2] - pos[c][2];
        let ru = (ux * ux + uy * uy + uz * uz).sqrt().max(1e-5);
        let rv = (vx * vx + vy * vy + vz * vz).sqrt().max(1e-5);
        let dot = ux * vx + uy * vy + uz * vz;
        let cos_t = (dot / (ru * rv)).clamp(-0.9999, 0.9999);
        let diff = cos_t - theta0.cos();
        energy += 0.5 * ka * diff * diff;

        let d_e_dcos = ka * diff;
        let inv_ru_rv = 1.0 / (ru * rv);
        let g_ux = d_e_dcos * (vx * inv_ru_rv - cos_t * ux / (ru * ru));
        let g_uy = d_e_dcos * (vy * inv_ru_rv - cos_t * uy / (ru * ru));
        let g_uz = d_e_dcos * (vz * inv_ru_rv - cos_t * uz / (ru * ru));

        let g_vx = d_e_dcos * (ux * inv_ru_rv - cos_t * vx / (rv * rv));
        let g_vy = d_e_dcos * (uy * inv_ru_rv - cos_t * vy / (rv * rv));
        let g_vz = d_e_dcos * (uz * inv_ru_rv - cos_t * vz / (rv * rv));

        grad[u][0] += g_ux;
        grad[u][1] += g_uy;
        grad[u][2] += g_uz;
        grad[v][0] += g_vx;
        grad[v][1] += g_vy;
        grad[v][2] += g_vz;
        grad[c][0] -= g_ux + g_vx;
        grad[c][1] -= g_uy + g_vy;
        grad[c][2] -= g_uz + g_vz;
    }

    // 3. sp2/芳香三配位中心共面约束（拉向三个邻居质心的法向投影为 0）
    let kp = 45.0;
    for &(c, n1, n2, n3) in planar_centers {
        let v1 = [pos[n2][0] - pos[n1][0], pos[n2][1] - pos[n1][1], pos[n2][2] - pos[n1][2]];
        let v2 = [pos[n3][0] - pos[n1][0], pos[n3][1] - pos[n1][1], pos[n3][2] - pos[n1][2]];
        let nx = v1[1] * v2[2] - v1[2] * v2[1];
        let ny = v1[2] * v2[0] - v1[0] * v2[2];
        let nz = v1[0] * v2[1] - v1[1] * v2[0];
        let nlen = (nx * nx + ny * ny + nz * nz).sqrt();
        if nlen < 1e-4 {
            continue;
        }
        let ux = nx / nlen;
        let uy = ny / nlen;
        let uz = nz / nlen;
        let d = (pos[c][0] - pos[n1][0]) * ux
            + (pos[c][1] - pos[n1][1]) * uy
            + (pos[c][2] - pos[n1][2]) * uz;
        energy += 0.5 * kp * d * d;
        let f = kp * d;
        grad[c][0] += f * ux;
        grad[c][1] += f * uy;
        grad[c][2] += f * uz;
    }

    // 4. 非键范德华排斥（排除 1-2 键连与 1-3 键角对，防止空间穿模）
    if n <= 180 {
        for i in 0..n {
            let ri = vdw_radius(graph.atoms[i].atomic_num);
            for j in (i + 1)..n {
                if bonded_pairs[i * n + j] || angle_13[i * n + j] {
                    continue;
                }
                let rmin = (ri + vdw_radius(graph.atoms[j].atomic_num)) * 0.72;
                let dx = pos[j][0] - pos[i][0];
                let dy = pos[j][1] - pos[i][1];
                let dz = pos[j][2] - pos[i][2];
                let r2 = dx * dx + dy * dy + dz * dz;
                if r2 < rmin * rmin {
                    let r = r2.sqrt().max(0.1);
                    let overlap = rmin - r;
                    let kv = 25.0;
                    energy += 0.5 * kv * overlap * overlap;
                    let coeff = -kv * overlap / r;
                    grad[i][0] -= coeff * dx;
                    grad[i][1] -= coeff * dy;
                    grad[i][2] -= coeff * dz;
                    grad[j][0] += coeff * dx;
                    grad[j][1] += coeff * dy;
                    grad[j][2] += coeff * dz;
                }
            }
        }
    }

    energy
}

fn covalent_radius(z: u8) -> f64 {
    match z {
        1 => 0.31,
        5 => 0.84,
        6 => 0.76,
        7 => 0.71,
        8 => 0.66,
        9 => 0.57,
        14 => 1.11,
        15 => 1.07,
        16 => 1.05,
        17 => 1.02,
        26 => 1.32, // Fe
        28 => 1.24, // Ni
        29 => 1.32, // Cu
        30 => 1.22, // Zn
        35 => 1.20,
        46 => 1.39, // Pd
        53 => 1.39,
        78 => 1.36, // Pt
        79 => 1.36, // Au
        _ => 1.25,
    }
}

fn vdw_radius(z: u8) -> f64 {
    match z {
        1 => 1.20,
        6 => 1.70,
        7 => 1.55,
        8 => 1.52,
        9 => 1.47,
        15 => 1.80,
        16 => 1.80,
        17 => 1.75,
        35 => 1.85,
        53 => 1.98,
        _ => 1.85,
    }
}

fn ideal_bond_length(z1: u8, z2: u8, order: u8, both_arom: bool) -> f64 {
    let base = covalent_radius(z1) + covalent_radius(z2);
    if both_arom {
        base * 0.91
    } else {
        match order {
            2 => base * 0.88,
            3 => base * 0.79,
            _ => base,
        }
    }
}

fn ideal_angle_rad(z: u8, max_order: u8, is_arom: bool, smallest_ring: u8, deg: usize) -> f64 {
    if smallest_ring == 3 {
        return 60.0_f64.to_radians();
    }
    if smallest_ring == 4 {
        return 90.0_f64.to_radians();
    }
    if smallest_ring == 5 && (is_arom || max_order == 2) {
        return 108.0_f64.to_radians();
    }
    if max_order == 3 || (deg == 2 && max_order == 2 && z == 6) {
        return PI; // 180°
    }
    if is_arom || max_order == 2 {
        return 120.0_f64.to_radians();
    }
    match z {
        8 | 16 => 104.5_f64.to_radians(),
        7 => 107.0_f64.to_radians(),
        _ => 109.47_f64.to_radians(),
    }
}
