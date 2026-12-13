use std::collections::{BTreeMap, BTreeSet, VecDeque};
use crate::elements::element_by_num;
use crate::graph::{BondStereo, ChemGraph};

const SMART_PNG_KEYWORD: &str = "CarbeneGraph";
const PNG_SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];

/// 生成出版级 ACS 风格矢量 SVG（内嵌 CarbeneGraph 元数据块，支持 Smart-SVG 本地拖回还原）
pub fn export_acs_svg(graph: &ChemGraph) -> String {
    if graph.atoms.is_empty() {
        return "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"120\"></svg>"
            .to_string();
    }

    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for a in &graph.atoms {
        min_x = min_x.min(a.pos_2d[0]);
        max_x = max_x.max(a.pos_2d[0]);
        min_y = min_y.min(a.pos_2d[1]);
        max_y = max_y.max(a.pos_2d[1]);
    }

    let pad = 42.0;
    let w = (max_x - min_x).max(60.0) + pad * 2.0;
    let h = (max_y - min_y).max(60.0) + pad * 2.0;
    let ox = min_x - pad;
    let oy = min_y - pad;

    let mut atom_map = BTreeMap::new();
    for a in &graph.atoms {
        atom_map.insert(a.id, a);
    }

    let mut adj: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for a in &graph.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &graph.bonds {
        if let Some(v) = adj.get_mut(&b.from) {
            v.push(b.to);
        }
        if let Some(v) = adj.get_mut(&b.to) {
            v.push(b.from);
        }
    }

    let mut body = String::new();
    // 1. 化学键（ACS 标准黑线 1.8px；环内双键严格采用居中主键 + 内侧内缩副键）
    for b in &graph.bonds {
        let (Some(a), Some(c)) = (atom_map.get(&b.from), atom_map.get(&b.to)) else {
            continue;
        };
        let x1 = a.pos_2d[0] - ox;
        let y1 = a.pos_2d[1] - oy;
        let x2 = c.pos_2d[0] - ox;
        let y2 = c.pos_2d[1] - oy;
        let dx = x2 - x1;
        let dy = y2 - y1;
        let len = dx.hypot(dy).max(1.0);
        let nx = -dy / len;
        let ny = dx / len;

        if b.order == 1 && b.stereo == BondStereo::Wedge {
            let wx = nx * 4.6;
            let wy = ny * 4.6;
            body.push_str(&format!(
                "<polygon points=\"{x1:.1},{y1:.1} {:.1},{:.1} {:.1},{:.1}\" fill=\"#111827\"/>",
                x2 + wx,
                y2 + wy,
                x2 - wx,
                y2 - wy
            ));
        } else if b.order == 1 && b.stereo == BondStereo::Dash {
            let steps = 6usize;
            for i in 0..steps {
                let t = (i + 1) as f64 / (steps + 1) as f64;
                let px = x1 + dx * t;
                let py = y1 + dy * t;
                let hw = 1.4 + t * 3.4;
                body.push_str(&format!(
                    "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"#111827\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>",
                    px + nx * hw, py + ny * hw, px - nx * hw, py - ny * hw
                ));
            }
        } else if b.order == 2 {
            // BFS 寻找包含 (b.from, b.to) 的最小环（3~8 元环）
            let mut queue: VecDeque<Vec<u32>> = VecDeque::new();
            let mut visited: BTreeSet<u32> = BTreeSet::new();
            queue.push_back(vec![b.from]);
            visited.insert(b.from);
            let mut shortest_ring: Option<Vec<u32>> = None;
            while let Some(path) = queue.pop_front() {
                if shortest_ring.is_some() {
                    break;
                }
                if path.len() >= 8 {
                    continue;
                }
                let last = *path.last().unwrap();
                if let Some(nbrs) = adj.get(&last) {
                    for &nbr in nbrs {
                        if path.len() == 1 && nbr == b.to {
                            continue;
                        }
                        if nbr == b.to {
                            let mut ring = path.clone();
                            ring.push(b.to);
                            shortest_ring = Some(ring);
                            break;
                        }
                        if visited.insert(nbr) {
                            let mut next_path = path.clone();
                            next_path.push(nbr);
                            queue.push_back(next_path);
                        }
                    }
                }
            }

            let mut use_inner = false;
            let mut side = 1.0_f64;
            let mut trim_start = 0.15_f64;
            let mut trim_end = 0.15_f64;

            if let Some(ring) = shortest_ring {
                if ring.len() >= 3 {
                    let mut cx = 0.0;
                    let mut cy = 0.0;
                    for id in &ring {
                        if let Some(pt) = atom_map.get(id) {
                            cx += pt.pos_2d[0];
                            cy += pt.pos_2d[1];
                        }
                    }
                    cx /= ring.len() as f64;
                    cy /= ring.len() as f64;
                    let mx = (a.pos_2d[0] + c.pos_2d[0]) * 0.5;
                    let my = (a.pos_2d[1] + c.pos_2d[1]) * 0.5;
                    let dot = (cx - mx) * nx + (cy - my) * ny;
                    use_inner = true;
                    side = if dot >= 0.0 { 1.0 } else { -1.0 };
                }
            } else {
                let deg_a = adj.get(&b.from).map(|v| v.len()).unwrap_or(0);
                let deg_b = adj.get(&b.to).map(|v| v.len()).unwrap_or(0);
                let is_terminal_hetero =
                    (deg_a == 1 && a.atomic_num != 6) || (deg_b == 1 && c.atomic_num != 6);
                if !is_terminal_hetero && !(deg_a <= 1 && deg_b <= 1) {
                    let mut sx = 0.0;
                    let mut sy = 0.0;
                    if let Some(nbrs) = adj.get(&b.from) {
                        for &nbr in nbrs {
                            if nbr != b.to {
                                if let Some(pt) = atom_map.get(&nbr) {
                                    sx += pt.pos_2d[0] - a.pos_2d[0];
                                    sy += pt.pos_2d[1] - a.pos_2d[1];
                                }
                            }
                        }
                    }
                    if let Some(nbrs) = adj.get(&b.to) {
                        for &nbr in nbrs {
                            if nbr != b.from {
                                if let Some(pt) = atom_map.get(&nbr) {
                                    sx += pt.pos_2d[0] - c.pos_2d[0];
                                    sy += pt.pos_2d[1] - c.pos_2d[1];
                                }
                            }
                        }
                    }
                    let dot = sx * nx + sy * ny;
                    use_inner = true;
                    side = if dot.abs() > 1e-2 {
                        if dot > 0.0 { 1.0 } else { -1.0 }
                    } else {
                        1.0
                    };
                    trim_start = if deg_a > 1 { 0.13 } else { 0.04 };
                    trim_end = if deg_b > 1 { 0.13 } else { 0.04 };
                }
            }

            if use_inner {
                let gap = 5.0 * side;
                let ix1 = x1 + dx * trim_start + nx * gap;
                let iy1 = y1 + dy * trim_start + ny * gap;
                let ix2 = x1 + dx * (1.0 - trim_end) + nx * gap;
                let iy2 = y1 + dy * (1.0 - trim_end) + ny * gap;
                body.push_str(&format!(
                    "<line x1=\"{x1:.1}\" y1=\"{y1:.1}\" x2=\"{x2:.1}\" y2=\"{y2:.1}\" stroke=\"#111827\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>"
                ));
                body.push_str(&format!(
                    "<line x1=\"{ix1:.1}\" y1=\"{iy1:.1}\" x2=\"{ix2:.1}\" y2=\"{iy2:.1}\" stroke=\"#111827\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>"
                ));
            } else {
                let off = 2.6;
                body.push_str(&format!(
                    "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"#111827\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>",
                    x1 + nx * off, y1 + ny * off, x2 + nx * off, y2 + ny * off
                ));
                body.push_str(&format!(
                    "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"#111827\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>",
                    x1 - nx * off, y1 - ny * off, x2 - nx * off, y2 - ny * off
                ));
            }
        } else if b.order == 3 {
            let off = 4.2;
            let sx1 = x1 + dx * 0.08;
            let sy1 = y1 + dy * 0.08;
            let sx2 = x1 + dx * 0.92;
            let sy2 = y1 + dy * 0.92;
            body.push_str(&format!(
                "<line x1=\"{x1:.1}\" y1=\"{y1:.1}\" x2=\"{x2:.1}\" y2=\"{y2:.1}\" stroke=\"#111827\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>"
            ));
            body.push_str(&format!(
                "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"#111827\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>",
                sx1 + nx * off, sy1 + ny * off, sx2 + nx * off, sy2 + ny * off
            ));
            body.push_str(&format!(
                "<line x1=\"{:.1}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"#111827\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>",
                sx1 - nx * off, sy1 - ny * off, sx2 - nx * off, sy2 - ny * off
            ));
        } else {
            body.push_str(&format!(
                "<line x1=\"{x1:.1}\" y1=\"{y1:.1}\" x2=\"{x2:.1}\" y2=\"{y2:.1}\" stroke=\"#111827\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>"
            ));
        }
    }

    // 2. 原子标签（白底遮罩 + HO/OH 朝向 + 化学下标 + 形式电荷与自由基）
    for a in &graph.atoms {
        let nbrs = adj.get(&a.id).cloned().unwrap_or_default();
        let has_bonds = !nbrs.is_empty();
        if a.atomic_num == 6 && has_bonds && a.formal_charge == 0 && a.radical_electrons == 0 {
            continue;
        }
        let x = a.pos_2d[0] - ox;
        let y = a.pos_2d[1] - oy;
        let sym = element_by_num(a.atomic_num).symbol;
        let avg_dx = if has_bonds {
            let sum: f64 = nbrs
                .iter()
                .filter_map(|id| atom_map.get(id))
                .map(|n| n.pos_2d[0] - a.pos_2d[0])
                .sum();
            sum / nbrs.len() as f64
        } else {
            0.0
        };
        let h_left = has_bonds && avg_dx > 2.0 && a.implicit_h > 0;
        let h_part = match a.implicit_h {
            0 => String::new(),
            1 => "H".to_string(),
            n => format!("H<tspan dy=\"3\" font-size=\"9\">{n}</tspan><tspan dy=\"-3\"></tspan>"),
        };
        let charge_str = match a.formal_charge {
            0 => String::new(),
            1 => "+".to_string(),
            -1 => "−".to_string(),
            q if q > 1 => format!("{q}+"),
            q => format!("{}−", q.abs()),
        };
        let rad_str = "•".repeat(a.radical_electrons as usize);
        let sup_part = if !charge_str.is_empty() || !rad_str.is_empty() {
            format!("<tspan dy=\"-5\" font-size=\"9\">{charge_str}{rad_str}</tspan>")
        } else {
            String::new()
        };
        let label_markup = if h_left {
            format!("{h_part}{sym}{sup_part}")
        } else {
            format!("{sym}{h_part}{sup_part}")
        };
        body.push_str(&format!(
            "<circle cx=\"{x:.1}\" cy=\"{y:.1}\" r=\"11.0\" fill=\"#ffffff\"/>"
        ));
        body.push_str(&format!(
            "<text x=\"{x:.1}\" y=\"{:.1}\" text-anchor=\"middle\" font-family=\"Helvetica, Arial, sans-serif\" font-size=\"13\" font-weight=\"600\" fill=\"#111827\">{label_markup}</text>",
            y + 4.5
        ));
    }

    let meta_json = serde_json::to_string(graph)
        .unwrap_or_default()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");

    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w:.0}\" height=\"{h:.0}\" viewBox=\"0 0 {w:.1} {h:.1}\"><metadata id=\"carbene-graph\">{meta_json}</metadata><rect width=\"100%\" height=\"100%\" fill=\"#ffffff\"/>{body}</svg>"
    )
}

/// 纯离线将 ChemGraph 导出为可直接编译的 LaTeX \chemfig{...} 代码
pub fn export_latex_chemfig(graph: &ChemGraph) -> String {
    if graph.atoms.is_empty() {
        return "% 空结构".to_string();
    }

    let n = graph.atoms.len();
    let mut id_to_idx = BTreeMap::new();
    for (idx, a) in graph.atoms.iter().enumerate() {
        id_to_idx.insert(a.id, idx);
    }

    let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    for b in &graph.bonds {
        if let (Some(&u), Some(&v)) = (id_to_idx.get(&b.from), id_to_idx.get(&b.to)) {
            adj[u].push((v, b.order));
            adj[v].push((u, b.order));
        }
    }

    let mut visited = BTreeSet::new();
    let mut back_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    let mut atom_hooks: BTreeMap<usize, Vec<String>> = BTreeMap::new();
    let mut ring_idx = 0usize;

    fn find_back_edges(
        u: usize,
        parent: Option<usize>,
        adj: &[Vec<(usize, u8)>],
        visited: &mut BTreeSet<usize>,
        back_edges: &mut BTreeSet<(usize, usize)>,
    ) {
        visited.insert(u);
        for &(v, _) in &adj[u] {
            if Some(v) == parent {
                continue;
            }
            if visited.contains(&v) {
                let key = if u < v { (u, v) } else { (v, u) };
                back_edges.insert(key);
            } else {
                find_back_edges(v, Some(u), adj, visited, back_edges);
            }
        }
    }

    for start in 0..n {
        if !visited.contains(&start) {
            find_back_edges(start, None, &adj, &mut visited, &mut back_edges);
        }
    }
    for &(u, v) in &back_edges {
        ring_idx += 1;
        let hook = format!("?[r{ring_idx}]");
        atom_hooks.entry(u).or_default().push(hook.clone());
        atom_hooks.entry(v).or_default().push(hook);
    }

    fn dfs_build(
        u: usize,
        parent: Option<usize>,
        graph: &ChemGraph,
        adj: &[Vec<(usize, u8)>],
        back_edges: &BTreeSet<(usize, usize)>,
        atom_hooks: &BTreeMap<usize, Vec<String>>,
        visited: &mut BTreeSet<usize>,
    ) -> String {
        visited.insert(u);
        let atom = &graph.atoms[u];
        let sym = element_by_num(atom.atomic_num).symbol;
        let label = if atom.atomic_num == 6 && !adj[u].is_empty() {
            ""
        } else {
            sym
        };
        let hooks = atom_hooks
            .get(&u)
            .map(|v| v.join(""))
            .unwrap_or_default();

        let children: Vec<(usize, u8)> = adj[u]
            .iter()
            .copied()
            .filter(|&(v, _)| {
                if Some(v) == parent || visited.contains(&v) {
                    return false;
                }
                let key = if u < v { (u, v) } else { (v, u) };
                !back_edges.contains(&key)
            })
            .collect();

        let mut out = format!("{label}{hooks}");
        for (i, (v, order)) in children.iter().enumerate() {
            let target = &graph.atoms[*v];
            let dx = target.pos_2d[0] - atom.pos_2d[0];
            // SVG Y 向下，LaTeX Y 向上，取反 dy
            let dy = -(target.pos_2d[1] - atom.pos_2d[1]);
            let angle = (dy.atan2(dx).to_degrees().round() as i32).rem_euclid(360);
            let bond_sym = match order {
                2 => "=",
                3 => "~",
                _ => "-",
            };
            let sub = dfs_build(*v, Some(u), graph, adj, back_edges, atom_hooks, visited);
            if i + 1 < children.len() {
                out.push_str(&format!("({bond_sym}[:{angle}]{sub})"));
            } else {
                out.push_str(&format!("{bond_sym}[:{angle}]{sub}"));
            }
        }
        out
    }

    visited.clear();
    let mut components = Vec::new();
    for start in 0..n {
        if !visited.contains(&start) {
            let body = dfs_build(start, None, graph, &adj, &back_edges, &atom_hooks, &mut visited);
            components.push(format!("\\chemfig{{{body}}}"));
        }
    }
    format!(
        "% 需在 LaTeX 导言区引入 \\usepackage{{chemfig}}\n{}",
        components.join(" + ")
    )
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

/// 将 ChemGraph JSON 写入 PNG `tEXt` 元数据块（置于 IEND 之前），实现 Smart-PNG 本地回溯
pub fn embed_smart_png_metadata(png_bytes: &[u8], graph_json: &str) -> Result<Vec<u8>, String> {
    if png_bytes.len() < 20 || png_bytes[0..8] != PNG_SIGNATURE {
        return Err("无效的 PNG 字节流".to_string());
    }

    // 定位 IEND chunk 起始偏移
    let mut offset = 8usize;
    let mut iend_pos = None;
    while offset + 12 <= png_bytes.len() {
        let len = u32::from_be_bytes(png_bytes[offset..offset + 4].try_into().unwrap()) as usize;
        let chunk_type = &png_bytes[offset + 4..offset + 8];
        if chunk_type == b"IEND" {
            iend_pos = Some(offset);
            break;
        }
        offset += 12 + len;
    }

    let insert_at = iend_pos.ok_or_else(|| "PNG 缺少 IEND 块".to_string())?;
    let mut payload = Vec::with_capacity(SMART_PNG_KEYWORD.len() + 1 + graph_json.len());
    payload.extend_from_slice(SMART_PNG_KEYWORD.as_bytes());
    payload.push(0u8);
    payload.extend_from_slice(graph_json.as_bytes());

    let mut crc_input = Vec::with_capacity(4 + payload.len());
    crc_input.extend_from_slice(b"tEXt");
    crc_input.extend_from_slice(&payload);
    let crc = crc32_ieee(&crc_input);

    let mut out = Vec::with_capacity(png_bytes.len() + 12 + payload.len());
    out.extend_from_slice(&png_bytes[..insert_at]);
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(b"tEXt");
    out.extend_from_slice(&payload);
    out.extend_from_slice(&crc.to_be_bytes());
    out.extend_from_slice(&png_bytes[insert_at..]);
    Ok(out)
}

/// 从本地 Smart-PNG 提取内嵌的 CarbeneGraph JSON 源码
pub fn extract_smart_png_metadata(png_bytes: &[u8]) -> Option<String> {
    if png_bytes.len() < 20 || png_bytes[0..8] != PNG_SIGNATURE {
        return None;
    }
    let mut offset = 8usize;
    while offset + 12 <= png_bytes.len() {
        let len = u32::from_be_bytes(png_bytes[offset..offset + 4].try_into().ok()?) as usize;
        if offset + 12 + len > png_bytes.len() {
            break;
        }
        let chunk_type = &png_bytes[offset + 4..offset + 8];
        if chunk_type == b"tEXt" {
            let data = &png_bytes[offset + 8..offset + 8 + len];
            if let Some(nul) = data.iter().position(|&b| b == 0) {
                if &data[..nul] == SMART_PNG_KEYWORD.as_bytes() {
                    return String::from_utf8(data[nul + 1..].to_vec()).ok();
                }
            }
        }
        offset += 12 + len;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::{AtomNode, BondEdge};

    #[test]
    fn test_smart_png_roundtrip() {
        // 最小合法 PNG 头 + IEND
        let mut fake_png = PNG_SIGNATURE.to_vec();
        fake_png.extend_from_slice(&0u32.to_be_bytes());
        fake_png.extend_from_slice(b"IEND");
        fake_png.extend_from_slice(&crc32_ieee(b"IEND").to_be_bytes());

        let mut g = ChemGraph::new("smart-test");
        g.atoms.push(AtomNode::new(1, 6, 100.0, 100.0));
        g.atoms.push(AtomNode::new(2, 8, 164.0, 100.0));
        g.bonds.push(BondEdge {
            id: 1,
            from: 1,
            to: 2,
            order: 2,
            stereo: BondStereo::None,
        });
        let json = serde_json::to_string(&g).unwrap();
        let smart = embed_smart_png_metadata(&fake_png, &json).unwrap();
        let extracted = extract_smart_png_metadata(&smart).unwrap();
        assert_eq!(extracted, json);
    }
}
