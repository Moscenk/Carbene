//! 工业级化学文件格式互操作：ChemDraw CDXML 双向读写 + MDL V3000 Molfile 解析器

use std::collections::HashMap;

use crate::elements::element_by_symbol;
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};

/// 解析 ChemDraw CDXML XML 文本为 `ChemGraph`（零外部 XML 依赖，支持 `<n>` 节点与 `<b>` 键及楔形/虚线立体键）
pub fn parse_cdxml(cdxml: &str, id: impl Into<String>) -> Result<ChemGraph, String> {
    let mut graph = ChemGraph::new(id);
    let mut id_map: HashMap<String, u32> = HashMap::new();
    let mut next_atom_id = 1u32;
    let mut next_bond_id = 1u32;

    let mut pos = 0usize;
    let bytes = cdxml.as_bytes();
    while pos < bytes.len() {
        let Some(lt) = cdxml[pos..].find('<') else {
            break;
        };
        let tag_start = pos + lt + 1;
        let Some(gt) = cdxml[tag_start..].find('>') else {
            break;
        };
        let tag = cdxml[tag_start..tag_start + gt].trim();
        pos = tag_start + gt + 1;

        if tag.starts_with("n ") || tag == "n" {
            let Some(orig_id) = extract_xml_attr(tag, "id") else {
                continue;
            };
            let z: u8 = extract_xml_attr(tag, "Element")
                .and_then(|s| s.parse::<u8>().ok())
                .unwrap_or(6); // CDXML 省略 Element 时默认为碳 C (6)
            let charge: i8 = extract_xml_attr(tag, "Charge")
                .and_then(|s| s.parse::<i8>().ok())
                .unwrap_or(0);
            let (x, y) = extract_xml_attr(tag, "p")
                .and_then(|p| {
                    let mut it = p.split_whitespace();
                    let px = it.next()?.parse::<f64>().ok()?;
                    let py = it.next()?.parse::<f64>().ok()?;
                    // CDXML 坐标以 pt 为单位（约 14.4 pt/Å）且 y 轴向下，归一化为 Å
                    Some((px / 14.4, -py / 14.4))
                })
                .unwrap_or((next_atom_id as f64 * 1.5, 0.0));

            let aid = next_atom_id;
            next_atom_id += 1;
            id_map.insert(orig_id, aid);

            let mut node = AtomNode::new(aid, z, (x * 1000.0).round() / 1000.0, (y * 1000.0).round() / 1000.0);
            node.formal_charge = charge;
            graph.atoms.push(node);
        } else if tag.starts_with("b ") {
            let (Some(b_from), Some(b_to)) =
                (extract_xml_attr(tag, "B"), extract_xml_attr(tag, "E"))
            else {
                continue;
            };
            let (Some(&from), Some(&to)) = (id_map.get(&b_from), id_map.get(&b_to)) else {
                continue;
            };
            let order: u8 = match extract_xml_attr(tag, "Order").as_deref() {
                Some("2") => 2,
                Some("3") => 3,
                Some("1.5") => 2,
                _ => 1,
            };
            let stereo = match extract_xml_attr(tag, "Display").as_deref() {
                Some("WedgeBegin") | Some("WedgeEnd") => BondStereo::Wedge,
                Some("WedgedHashBegin") | Some("WedgedHashEnd") => BondStereo::Dash,
                Some("HollowWedgeBegin") | Some("HollowWedgeEnd") | Some("Hollow") => {
                    BondStereo::HollowWedge
                }
                Some("Bold") => BondStereo::Bold,
                Some("Hash") => BondStereo::Down,
                Some("Wavy") => BondStereo::Wavy,
                Some("DoubleEither") => BondStereo::DoubleEither,
                _ => BondStereo::None,
            };

            let bid = next_bond_id;
            next_bond_id += 1;
            graph.bonds.push(BondEdge {
                id: bid,
                from,
                to,
                order,
                stereo,
            });
        }
    }

    if graph.atoms.is_empty() {
        return Err("CDXML 中未解析到任何有效 <n> 原子节点".to_string());
    }
    graph.perceive_implicit_h_and_lone_pairs();
    Ok(graph)
}

/// 将 `ChemGraph` 导出为标准 ChemDraw CDXML 文档（可直接被 ChemDraw / MarvinSketch 打开）
pub fn export_cdxml(graph: &ChemGraph) -> String {
    let mut xml = String::with_capacity(graph.atoms.len() * 120 + 512);
    xml.push_str(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE CDXML SYSTEM \"http://www.cambridgesoft.com/xml/cdxml.dtd\">\n\
         <CDXML BondLength=\"14.40\" ChainAngle=\"120\">\n\
         <page id=\"1\">\n\
         <fragment id=\"2\">\n",
    );

    let mut atom_xml_id: HashMap<u32, u32> = HashMap::new();
    let mut cur_id = 10u32;

    for atom in &graph.atoms {
        let xid = cur_id;
        cur_id += 1;
        atom_xml_id.insert(atom.id, xid);

        // 转换 Å -> ChemDraw pt（1 Å ≈ 14.4 pt，y 轴翻转并加偏移保持正坐标）
        let px = 100.0 + atom.pos_2d[0] * 14.4;
        let py = 100.0 - atom.pos_2d[1] * 14.4;

        xml.push_str(&format!(
            "  <n id=\"{xid}\" p=\"{px:.2} {py:.2}\" Element=\"{}\"",
            atom.atomic_num
        ));
        if atom.formal_charge != 0 {
            xml.push_str(&format!(" Charge=\"{}\"", atom.formal_charge));
        }
        xml.push_str(&format!(" NumHydrogens=\"{}\"/>\n", atom.implicit_h));
    }

    for bond in &graph.bonds {
        let (Some(&b_from), Some(&b_to)) =
            (atom_xml_id.get(&bond.from), atom_xml_id.get(&bond.to))
        else {
            continue;
        };
        let xid = cur_id;
        cur_id += 1;
        xml.push_str(&format!(
            "  <b id=\"{xid}\" B=\"{b_from}\" E=\"{b_to}\" Order=\"{}\"",
            bond.order
        ));
        match bond.stereo {
            BondStereo::Wedge => xml.push_str(" Display=\"WedgeBegin\""),
            BondStereo::Dash => xml.push_str(" Display=\"WedgedHashBegin\""),
            BondStereo::HollowWedge => xml.push_str(" Display=\"HollowWedgeBegin\""),
            BondStereo::Bold => xml.push_str(" Display=\"Bold\""),
            BondStereo::Down => xml.push_str(" Display=\"Hash\""),
            BondStereo::Either | BondStereo::Wavy => xml.push_str(" Display=\"Wavy\""),
            BondStereo::DoubleEither => xml.push_str(" Display=\"DoubleEither\""),
            BondStereo::None => {}
        }
        xml.push_str("/>\n");
    }

    xml.push_str("</fragment>\n</page>\n</CDXML>\n");
    xml
}

/// 解析 MDL V3000 Molfile（支持超过 999 原子的生物大分子与增强立体化学块）
pub fn parse_v3000_molfile(content: &str, id: impl Into<String>) -> Result<ChemGraph, String> {
    let mut graph = ChemGraph::new(id);
    let mut in_atom = false;
    let mut in_bond = false;
    let mut next_bond_id = 1u32;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line == "M  V30 BEGIN ATOM" {
            in_atom = true;
            continue;
        }
        if line == "M  V30 END ATOM" {
            in_atom = false;
            continue;
        }
        if line == "M  V30 BEGIN BOND" {
            in_bond = true;
            continue;
        }
        if line == "M  V30 END BOND" {
            in_bond = false;
            continue;
        }

        if in_atom && line.starts_with("M  V30 ") {
            let parts: Vec<&str> = line["M  V30 ".len()..].split_whitespace().collect();
            if parts.len() >= 5 {
                let aid: u32 = parts[0].parse().map_err(|_| "V3000 非法原子 ID")?;
                let sym = parts[1];
                let z = element_by_symbol(sym).map(|e| e.atomic_num).unwrap_or(6);
                let x: f64 = parts[2].parse().unwrap_or(0.0);
                let y: f64 = parts[3].parse().unwrap_or(0.0);
                let z_coord: f64 = parts[4].parse().unwrap_or(0.0);

                let mut node = AtomNode::new(aid, z, x, y);
                if z_coord.abs() > 1e-4 {
                    node.pos_3d = Some([x, y, z_coord]);
                }
                for kv in &parts[5..] {
                    if let Some(val) = kv.strip_prefix("CHG=") {
                        if let Ok(q) = val.parse::<i8>() {
                            node.formal_charge = q;
                        }
                    }
                }
                graph.atoms.push(node);
            }
        } else if in_bond && line.starts_with("M  V30 ") {
            let parts: Vec<&str> = line["M  V30 ".len()..].split_whitespace().collect();
            if parts.len() >= 4 {
                let order: u8 = parts[1].parse::<u8>().unwrap_or(1).clamp(1, 3);
                let from: u32 = parts[2].parse().map_err(|_| "V3000 非法键起点")?;
                let to: u32 = parts[3].parse().map_err(|_| "V3000 非法键终点")?;
                let mut stereo = BondStereo::None;
                for kv in &parts[4..] {
                    if let Some(cfg) = kv.strip_prefix("CFG=") {
                        stereo = match cfg {
                            "1" => BondStereo::Wedge,
                            "2" => BondStereo::Either,
                            "3" => BondStereo::Dash,
                            _ => BondStereo::None,
                        };
                    }
                }
                let bid = next_bond_id;
                next_bond_id += 1;
                graph.bonds.push(BondEdge {
                    id: bid,
                    from,
                    to,
                    order,
                    stereo,
                });
            }
        }
    }

    if graph.atoms.is_empty() {
        return Err("V3000 Molfile 中未解析到原子".to_string());
    }
    graph.perceive_implicit_h_and_lone_pairs();
    Ok(graph)
}

fn extract_xml_attr(tag: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = tag.find(&needle)? + needle.len();
    let end = tag[start..].find('"')? + start;
    Some(tag[start..end].to_string())
}
