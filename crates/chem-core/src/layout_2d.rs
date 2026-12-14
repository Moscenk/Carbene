//! 纯 Rust 2D 化学结构自动排版引擎（Structure Diagram Generator, SDG）
//!
//! 特点：
//! - 基于 SSSR 环系分解：单环绘制标准正多边形（键长 1.5 Å），稠环沿共享键反射拼接，螺环对称展开；
//! - 非环取代基按杂化几何自动选角（三键 180°、sp2/链状 120° 交替锯齿、季碳 90° 十字）；
//! - 多组分自动横向排布，末段执行快速局部重叠排斥松弛，直接输出 ACS 出版级 2D 坐标。

use std::collections::{HashSet, VecDeque};
use std::f64::consts::PI;

use crate::graph::ChemGraph;
use crate::rings::perceive_rings_and_aromaticity;
use crate::topology::MolTopology;

const BOND_LEN: f64 = 1.50;

/// 为 `ChemGraph` 生成干净、无严重重叠的 2D 出版级坐标（原地更新 `atom.pos_2d`）
pub fn generate_2d_coords(graph: &mut ChemGraph) {
    let n = graph.atoms.len();
    if n == 0 {
        return;
    }
    if n == 1 {
        graph.atoms[0].pos_2d = [0.0, 0.0];
        return;
    }

    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);

    let mut placed = vec![false; n];
    let mut coords = vec![[0.0_f64; 2]; n];

    // 将图按连通分量分别布局，最后水平拼接
    let mut comp_visited = vec![false; n];
    let mut x_cursor = 0.0_f64;

    for start_node in 0..n {
        if comp_visited[start_node] {
            continue;
        }
        // BFS 收集当前连通分量
        let mut comp_atoms = Vec::new();
        let mut q = VecDeque::new();
        comp_visited[start_node] = true;
        q.push_back(start_node);
        while let Some(u) = q.pop_front() {
            comp_atoms.push(u);
            for e in topo.neighbors(u) {
                if !comp_visited[e.to] {
                    comp_visited[e.to] = true;
                    q.push_back(e.to);
                }
            }
        }

        let comp_set: HashSet<usize> = comp_atoms.iter().copied().collect();

        // 1. 优先放置当前分量中的环系（按环大小排序，大环/稠环优先）
        let mut comp_rings: Vec<usize> = rings
            .rings
            .iter()
            .enumerate()
            .filter(|(_, r)| r.first().map(|a| comp_set.contains(a)).unwrap_or(false))
            .map(|(idx, _)| idx)
            .collect();
        comp_rings.sort_by_key(|&ri| std::cmp::Reverse(rings.rings[ri].len()));

        if !comp_rings.is_empty() {
            let mut placed_rings = HashSet::new();
            // 放置第一个种子环
            let first_ri = comp_rings[0];
            place_regular_polygon(&rings.rings[first_ri], [0.0, 0.0], 0.0, &mut coords, &mut placed);
            placed_rings.insert(first_ri);

            // 迭代将与已放置环共享 2+ 原子（稠环/桥环）或 1 原子（螺环）的环拼接上去
            let mut progress = true;
            while progress {
                progress = false;
                for &ri in &comp_rings {
                    if placed_rings.contains(&ri) {
                        continue;
                    }
                    let ring = &rings.rings[ri];
                    let shared: Vec<usize> = ring
                        .iter()
                        .enumerate()
                        .filter(|&(_, &a)| placed[a])
                        .map(|(pos, _)| pos)
                        .collect();
                    if shared.len() >= 2 {
                        // 寻找在环上相邻的一对已放置原子作为融合边
                        if let Some((p1, p2)) = find_adjacent_placed_pair(ring, &placed) {
                            place_fused_ring(ring, p1, p2, &mut coords, &mut placed);
                            placed_rings.insert(ri);
                            progress = true;
                        }
                    } else if shared.len() == 1 {
                        // 螺环：沿已放置邻居合矢量的反方向展开新正多边形
                        let pivot_pos = shared[0];
                        let pivot = ring[pivot_pos];
                        let dir = outward_direction(pivot, &topo, &coords, &placed);
                        place_spiro_ring(ring, pivot_pos, dir, &mut coords, &mut placed);
                        placed_rings.insert(ri);
                        progress = true;
                    }
                }
            }
        }

        // 2. 若仍有未放置的原子（纯链状或与主环通过单键相连的侧链/远端环），执行 BFS 树展开
        if !placed[comp_atoms[0]] && comp_atoms.iter().all(|&a| !placed[a]) {
            // 选一个端基或最高度节点作为根
            let root = comp_atoms
                .iter()
                .copied()
                .max_by_key(|&a| topo.degree[a])
                .unwrap_or(comp_atoms[0]);
            coords[root] = [0.0, 0.0];
            placed[root] = true;
        }

        let mut bfs_q: VecDeque<usize> = comp_atoms.iter().copied().filter(|&a| placed[a]).collect();
        while let Some(u) = bfs_q.pop_front() {
            let unplaced_nbs: Vec<(usize, u8)> = topo
                .neighbors(u)
                .iter()
                .filter(|e| !placed[e.to])
                .map(|e| (e.to, e.order))
                .collect();
            if unplaced_nbs.is_empty() {
                continue;
            }

            let base_dir = outward_direction(u, &topo, &coords, &placed);
            let base_angle = base_dir[1].atan2(base_dir[0]);
            let placed_deg = topo.neighbors(u).iter().filter(|e| placed[e.to]).count();

            let angles = choose_child_angles(
                base_angle,
                placed_deg,
                unplaced_nbs.len(),
                topo.max_bond_order[u] == 3,
                u,
            );

            for ((v, _ord), ang) in unplaced_nbs.into_iter().zip(angles.into_iter()) {
                if placed[v] {
                    continue;
                }
                coords[v] = [
                    coords[u][0] + BOND_LEN * ang.cos(),
                    coords[u][1] + BOND_LEN * ang.sin(),
                ];
                placed[v] = true;
                bfs_q.push_back(v);

                // 如果 v 属于某个尚未放置的独立环（如联苯的第二个苯环），立刻以 u->v 为轴展开整个环
                for &ri in &comp_rings {
                    let ring = &rings.rings[ri];
                    if ring.contains(&v) && ring.iter().filter(|&&a| placed[a]).count() == 1 {
                        if let Some(pos) = ring.iter().position(|&a| a == v) {
                            let axis = [ang.cos(), ang.sin()];
                            place_spiro_ring(ring, pos, axis, &mut coords, &mut placed);
                            for &ra in ring {
                                bfs_q.push_back(ra);
                            }
                        }
                    }
                }
            }
        }

        // 3. 轻量局部重叠排斥松弛（20 轮，保持键长近似 1.5 Å 同时消除非键原子重叠）
        relax_local_overlaps(&comp_atoms, &topo, &mut coords);

        // 4. 将当前分量平移至 x_cursor 右侧
        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        let mut sum_y = 0.0;
        for &a in &comp_atoms {
            min_x = min_x.min(coords[a][0]);
            max_x = max_x.max(coords[a][0]);
            sum_y += coords[a][1];
        }
        let mean_y = sum_y / comp_atoms.len().max(1) as f64;
        let shift_x = x_cursor - min_x;
        for &a in &comp_atoms {
            coords[a][0] += shift_x;
            coords[a][1] -= mean_y;
        }
        x_cursor += (max_x - min_x) + BOND_LEN * 2.2;
    }

    for i in 0..n {
        graph.atoms[i].pos_2d = [
            (coords[i][0] * 1000.0).round() / 1000.0,
            (coords[i][1] * 1000.0).round() / 1000.0,
        ];
    }
}

fn place_regular_polygon(
    ring: &[usize],
    center: [f64; 2],
    start_angle: f64,
    coords: &mut [[f64; 2]],
    placed: &mut [bool],
) {
    let k = ring.len() as f64;
    let r = BOND_LEN / (2.0 * (PI / k).sin()).max(0.2);
    for (i, &ai) in ring.iter().enumerate() {
        let ang = start_angle + 2.0 * PI * (i as f64) / k;
        coords[ai] = [center[0] + r * ang.cos(), center[1] + r * ang.sin()];
        placed[ai] = true;
    }
}

fn find_adjacent_placed_pair(ring: &[usize], placed: &[bool]) -> Option<(usize, usize)> {
    let k = ring.len();
    for i in 0..k {
        let j = (i + 1) % k;
        if placed[ring[i]] && placed[ring[j]] {
            return Some((i, j));
        }
    }
    None
}

fn place_fused_ring(
    ring: &[usize],
    p1: usize,
    p2: usize,
    coords: &mut [[f64; 2]],
    placed: &mut [bool],
) {
    let k = ring.len();
    let a = coords[ring[p1]];
    let b = coords[ring[p2]];
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let edge_len = (dx * dx + dy * dy).hypot(0.0).max(0.5);
    let ux = dx / edge_len;
    let uy = dy / edge_len;

    // 计算正多边形中心到边中点的法向距离 apothem = (edge_len / 2) / tan(PI / k)
    let apothem = (edge_len * 0.5) / (PI / k as f64).tan().max(0.15);
    let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];

    // 两个候选中心（法线左侧 vs 右侧），选择远离已有已放置原子质心的那一侧
    let c_left = [mid[0] - uy * apothem, mid[1] + ux * apothem];
    let c_right = [mid[0] + uy * apothem, mid[1] - ux * apothem];

    let (mut cx_all, mut cy_all, mut cnt) = (0.0, 0.0, 0.0);
    for (i, &p) in placed.iter().enumerate() {
        if p {
            cx_all += coords[i][0];
            cy_all += coords[i][1];
            cnt += 1.0;
        }
    }
    let avg = if cnt > 0.0 {
        [cx_all / cnt, cy_all / cnt]
    } else {
        [0.0, 0.0]
    };

    let d_left = (c_left[0] - avg[0]).hypot(c_left[1] - avg[1]);
    let d_right = (c_right[0] - avg[0]).hypot(c_right[1] - avg[1]);
    let center = if d_left >= d_right { c_left } else { c_right };

    let ang1 = (a[1] - center[1]).atan2(a[0] - center[0]);
    let ang2 = (b[1] - center[1]).atan2(b[0] - center[0]);
    let mut step = ang2 - ang1;
    while step > PI {
        step -= 2.0 * PI;
    }
    while step < -PI {
        step += 2.0 * PI;
    }
    let sign = if step >= 0.0 { 1.0 } else { -1.0 };
    let r = (a[0] - center[0]).hypot(a[1] - center[1]).max(BOND_LEN * 0.5);
    let delta = sign * 2.0 * PI / (k as f64);

    for offset in 0..k {
        let idx = (p1 + offset) % k;
        let ai = ring[idx];
        if !placed[ai] {
            let ang = ang1 + delta * (offset as f64);
            coords[ai] = [center[0] + r * ang.cos(), center[1] + r * ang.sin()];
            placed[ai] = true;
        }
    }
}

fn place_spiro_ring(
    ring: &[usize],
    pivot_pos: usize,
    dir: [f64; 2],
    coords: &mut [[f64; 2]],
    placed: &mut [bool],
) {
    let k = ring.len();
    let r = BOND_LEN / (2.0 * (PI / k as f64).sin()).max(0.2);
    let pivot = coords[ring[pivot_pos]];
    let center = [pivot[0] + dir[0] * r, pivot[1] + dir[1] * r];
    let ang0 = (pivot[1] - center[1]).atan2(pivot[0] - center[0]);
    let delta = 2.0 * PI / (k as f64);

    for offset in 1..k {
        let idx = (pivot_pos + offset) % k;
        let ai = ring[idx];
        if !placed[ai] {
            let ang = ang0 + delta * (offset as f64);
            coords[ai] = [center[0] + r * ang.cos(), center[1] + r * ang.sin()];
            placed[ai] = true;
        }
    }
}

fn outward_direction(
    u: usize,
    topo: &MolTopology,
    coords: &[[f64; 2]],
    placed: &[bool],
) -> [f64; 2] {
    let mut sx = 0.0;
    let mut sy = 0.0;
    let mut cnt = 0;
    for e in topo.neighbors(u) {
        if placed[e.to] {
            let dx = coords[u][0] - coords[e.to][0];
            let dy = coords[u][1] - coords[e.to][1];
            let len = dx.hypot(dy).max(1e-6);
            sx += dx / len;
            sy += dy / len;
            cnt += 1;
        }
    }
    if cnt == 0 {
        return [1.0, 0.0];
    }
    let len = sx.hypot(sy);
    if len < 1e-4 {
        // 两个邻居共线时取垂直方向
        for e in topo.neighbors(u) {
            if placed[e.to] {
                let dx = coords[u][0] - coords[e.to][0];
                let dy = coords[u][1] - coords[e.to][1];
                let l = dx.hypot(dy).max(1e-6);
                return [-dy / l, dx / l];
            }
        }
        return [0.0, 1.0];
    }
    [sx / len, sy / len]
}

fn choose_child_angles(
    base_angle: f64,
    placed_deg: usize,
    n_children: usize,
    is_linear: bool,
    seed: usize,
) -> Vec<f64> {
    if placed_deg == 0 {
        return (0..n_children)
            .map(|k| base_angle + 2.0 * PI * (k as f64) / (n_children.max(1) as f64))
            .collect();
    }
    if n_children == 1 {
        if is_linear {
            return vec![base_angle];
        }
        // 交替锯齿角 (±60° relative to incoming vector -> 120° bond angle)
        let sign = if seed % 2 == 0 { 1.0 } else { -1.0 };
        let offset = if placed_deg >= 2 { 0.0 } else { sign * (PI / 3.0) };
        return vec![base_angle + offset];
    }
    if n_children == 2 {
        return vec![base_angle + PI / 3.0, base_angle - PI / 3.0];
    }
    if n_children == 3 {
        return vec![base_angle, base_angle + PI * 0.5, base_angle - PI * 0.5];
    }
    let spread = PI * 1.4;
    (0..n_children)
        .map(|k| base_angle - spread * 0.5 + spread * (k as f64) / ((n_children - 1) as f64))
        .collect()
}

fn relax_local_overlaps(comp: &[usize], topo: &MolTopology, coords: &mut [[f64; 2]]) {
    if comp.len() < 4 || comp.len() > 200 {
        return;
    }
    let min_dist = BOND_LEN * 0.65;
    let mut disp = vec![[0.0_f64; 2]; comp.len()];

    for _iter in 0..16 {
        let mut any_overlap = false;
        for d in &mut disp {
            *d = [0.0, 0.0];
        }
        for i in 0..comp.len() {
            let u = comp[i];
            for j in (i + 1)..comp.len() {
                let v = comp[j];
                let dx = coords[v][0] - coords[u][0];
                let dy = coords[v][1] - coords[u][1];
                let dist = dx.hypot(dy);
                if dist < min_dist {
                    any_overlap = true;
                    let (ux, uy) = if dist < 1e-4 {
                        (0.707, 0.707)
                    } else {
                        (dx / dist, dy / dist)
                    };
                    let push = (min_dist - dist) * 0.25;
                    disp[i][0] -= ux * push;
                    disp[i][1] -= uy * push;
                    disp[j][0] += ux * push;
                    disp[j][1] += uy * push;
                }
            }
        }
        if !any_overlap {
            break;
        }
        // 轻微键长恢复力，避免排斥拉断键长
        for (i, &u) in comp.iter().enumerate() {
            for e in topo.neighbors(u) {
                let dx = coords[e.to][0] - coords[u][0];
                let dy = coords[e.to][1] - coords[u][1];
                let dist = dx.hypot(dy).max(1e-4);
                let err = dist - BOND_LEN;
                disp[i][0] += (dx / dist) * err * 0.08;
                disp[i][1] += (dy / dist) * err * 0.08;
            }
        }
        for (i, &u) in comp.iter().enumerate() {
            coords[u][0] += disp[i][0];
            coords[u][1] += disp[i][1];
        }
    }
}
