//! Pure-Rust Green Chemistry metrics (AE, RME, PMI, E-factor, EHS hazard capping)
//! and Lab SOP card generator.
//!
//! Single source of truth for `src/kernel/greenChemMetrics.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use crate::descriptors::compute_summary;
use crate::stoich_dag::CanvasDocument;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepGreenMetrics {
    pub edge_id: String,
    pub step_index: usize,
    pub atom_economy_pct: f64,
    pub rme_pct: f64,
    pub pmi: f64,
    pub e_factor: f64,
    pub yield_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteGreenMetrics {
    pub step_count: usize,
    pub independent_route_count: usize,
    pub overall_yield_pct: f64,
    pub atom_economy_pct: f64,
    pub rme_pct: f64,
    pub pmi: f64,
    pub e_factor: f64,
    pub grade: String,
    pub hazard_penalties: Vec<String>,
    pub steps: Vec<StepGreenMetrics>,
    pub summary_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionSopCard {
    pub charging_order: String,
    pub temp_atmosphere: String,
    pub quench_and_scrubber: String,
    pub ehs_alerts: Vec<String>,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn partition_connected_routes(doc: &CanvasDocument) -> Vec<Vec<usize>> {
    let n = doc.edges.len();
    if n == 0 {
        return Vec::new();
    }
    if n == 1 {
        return vec![vec![0]];
    }
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for i in 0..n {
        let pset: HashSet<&str> = doc.edges[i].products.iter().map(|p| p.node_id.as_str()).collect();
        for j in 0..n {
            if i == j {
                continue;
            }
            if doc.edges[j].reactants.iter().any(|r| pset.contains(r.node_id.as_str())) {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
    }
    let mut visited = vec![false; n];
    let mut routes = Vec::new();
    for i in 0..n {
        if visited[i] {
            continue;
        }
        visited[i] = true;
        let mut comp = Vec::new();
        let mut q = VecDeque::from([i]);
        while let Some(cur) = q.pop_front() {
            comp.push(cur);
            for &nb in &adj[cur] {
                if !visited[nb] {
                    visited[nb] = true;
                    q.push_back(nb);
                }
            }
        }
        comp.sort_unstable();
        routes.push(comp);
    }
    routes
}

fn detect_route_hazard_penalties(
    doc: &CanvasDocument,
    edge_indices: &[usize],
    formula_map: &HashMap<String, String>,
) -> Vec<String> {
    let node_map: HashMap<&str, &str> = doc.nodes.iter().map(|n| (n.id.as_str(), n.title.as_str())).collect();
    let mut penalties: BTreeSet<String> = BTreeSet::new();

    let inspect = |node_id: &str, out: &mut BTreeSet<String>| {
        let f = formula_map.get(node_id).map(|s| s.as_str()).unwrap_or("");
        let t = node_map.get(node_id).copied().unwrap_or("").to_lowercase();
        if matches!(f, "Br2" | "Cl2" | "F2") || ["液溴", "氯气", "氟气", "bromine", "chlorine"].iter().any(|k| t.contains(k)) {
            out.insert("强腐蚀/剧毒卤素单质 (Br₂/Cl₂)".to_string());
        }
        if matches!(f, "BrH" | "HBr" | "ClH" | "HCl" | "FH" | "HF") || ["溴化氢", "氯化氢", "氟化氢"].iter().any(|k| t.contains(k)) {
            out.insert("强腐蚀性酸性尾气 (HBr/HCl/HF)".to_string());
        }
        if matches!(f, "AlH4Li" | "HNa" | "C8H19Al") || ["dibal", "氢化铝锂", "氢化钠", "二异丁基氢化铝", "lialh4"].iter().any(|k| t.contains(k)) {
            out.insert("易燃/自燃遇水剧烈放热氢化物".to_string());
        }
        if matches!(f, "N3Na" | "KN3" | "HN3" | "HCN" | "CHN" | "CNNa" | "CKN" | "COS" | "CCl2O") || ["叠氮", "氰化", "光气", "氧硫化碳", "氢叠氮"].iter().any(|k| t.contains(k)) {
            out.insert("剧毒/易爆气体或试剂 (HN₃/HCN/COS/叠氮/氰化物)".to_string());
        }
        if matches!(f, "ClHO4" | "HClO4") || t.contains("高氯酸") || t.contains("过氯酸") {
            out.insert("强氧化性爆炸风险酸 (HClO₄)".to_string());
        }
        if matches!(f, "O2S" | "SO2") || t.contains("二氧化硫") {
            out.insert("有毒刺激性尾气 (SO₂)".to_string());
        }
        if matches!(f, "FeCl3" | "Cl3Fe" | "FeBr3" | "Br3Fe" | "AlCl3" | "Cl3Al" | "AlBr3" | "Br3Al" | "CrO3" | "KMnO4" | "MnO4K")
            || ["三氯化铁", "三溴化铁", "三氯化铝", "高锰酸钾", "铬酸", "重铬酸"].iter().any(|k| t.contains(k))
        {
            out.insert("路易斯酸/金属盐废液处理负担".to_string());
        }
    };

    for &idx in edge_indices {
        let edge = &doc.edges[idx];
        for r in &edge.reactants {
            inspect(&r.node_id, &mut penalties);
        }
        for p in &edge.products {
            inspect(&p.node_id, &mut penalties);
        }
        for c in &edge.catalysts {
            inspect(&c.node_id, &mut penalties);
        }
    }
    let all_f: HashSet<&str> = formula_map.values().map(|s| s.as_str()).collect();
    if (all_f.contains("CKNS") || all_f.contains("CNNaS")) && (all_f.contains("H2O4S") || all_f.contains("H2SO4")) {
        penalties.insert("硫氰酸盐+浓硫酸放热分解风险 (COS↑/HCN↑/SO₂↑)".to_string());
    }
    if all_f.contains("C2H6OS") && (all_f.contains("H2O4S") || all_f.contains("H2SO4")) {
        penalties.insert("DMSO+浓硫酸高温 Pummerer 失控分解风险".to_string());
    }
    penalties.into_iter().collect()
}

pub fn evaluate_route_green_metrics(doc: &CanvasDocument, focus_edge_id: Option<&str>) -> Option<RouteGreenMetrics> {
    if doc.edges.is_empty() {
        return None;
    }
    let routes = partition_connected_routes(doc);
    let active_indices: Vec<usize> = focus_edge_id
        .and_then(|fid| routes.iter().find(|r| r.iter().any(|&i| doc.edges[i].id == fid)))
        .or_else(|| routes.first())
        .cloned()
        .unwrap_or_else(|| (0..doc.edges.len()).collect());

    let mut mw_map: HashMap<String, f64> = HashMap::new();
    let mut formula_map: HashMap<String, String> = HashMap::new();
    for n in &doc.nodes {
        let s = compute_summary(&n.graph);
        mw_map.insert(n.id.clone(), s.mol_weight.max(1.0));
        formula_map.insert(n.id.clone(), s.formula);
    }

    let produced_ids: HashSet<&str> = active_indices
        .iter()
        .flat_map(|&i| doc.edges[i].products.iter().map(|p| p.node_id.as_str()))
        .collect();
    let consumed_ids: HashSet<&str> = active_indices
        .iter()
        .flat_map(|&i| doc.edges[i].reactants.iter().map(|r| r.node_id.as_str()))
        .collect();

    let mut steps = Vec::with_capacity(active_indices.len());
    let mut overall_yield = 1.0_f64;
    let mut total_ext_input_mass = 0.0_f64;
    let mut total_final_prod_mass = 0.0_f64;
    let mut total_ext_stoich_mw = 0.0_f64;
    let mut total_final_stoich_mw = 0.0_f64;

    for (pos, &eidx) in active_indices.iter().enumerate() {
        let edge = &doc.edges[eidx];
        let r_stoich_mw: f64 = edge
            .reactants
            .iter()
            .map(|r| mw_map.get(&r.node_id).copied().unwrap_or(100.0) * r.coeff.max(0.01))
            .sum();
        let main_prod = edge.products.first();
        let p_stoich_mw = main_prod
            .map(|p| mw_map.get(&p.node_id).copied().unwrap_or(100.0) * p.coeff.max(0.01))
            .unwrap_or(0.0);
        let ae = if r_stoich_mw > 0.0 {
            ((p_stoich_mw / r_stoich_mw) * 100.0).min(100.0)
        } else {
            0.0
        };
        let r_mass: f64 = edge.reactants.iter().map(|r| r.mass_g.unwrap_or(0.0)).sum();
        let p_mass = main_prod.and_then(|p| p.mass_g).unwrap_or(0.0);
        let rme = if r_mass > 0.0 { ((p_mass / r_mass) * 100.0).min(100.0) } else { 0.0 };
        let pmi = if p_mass > 0.0 { r_mass / p_mass } else { 0.0 };
        let e_factor = (pmi - 1.0).max(0.0);
        overall_yield *= edge.yield_percent.clamp(0.0, 100.0) / 100.0;

        for r in &edge.reactants {
            if !produced_ids.contains(r.node_id.as_str()) {
                total_ext_input_mass += r.mass_g.unwrap_or(0.0);
                total_ext_stoich_mw += mw_map.get(&r.node_id).copied().unwrap_or(100.0) * r.coeff.max(0.01);
            }
        }
        for p in &edge.products {
            if !consumed_ids.contains(p.node_id.as_str()) && main_prod.map(|m| m.node_id == p.node_id).unwrap_or(false) {
                total_final_prod_mass += p.mass_g.unwrap_or(0.0);
                total_final_stoich_mw += mw_map.get(&p.node_id).copied().unwrap_or(100.0) * p.coeff.max(0.01);
            }
        }

        steps.push(StepGreenMetrics {
            edge_id: edge.id.clone(),
            step_index: pos + 1,
            atom_economy_pct: round1(ae),
            rme_pct: round1(rme),
            pmi: round2(pmi),
            e_factor: round2(e_factor),
            yield_pct: edge.yield_percent,
        });
    }

    if total_final_prod_mass <= 0.0 {
        if let Some(last_main) = active_indices.last().and_then(|&i| doc.edges[i].products.first()) {
            total_final_prod_mass = last_main.mass_g.unwrap_or(0.0);
            total_final_stoich_mw = mw_map.get(&last_main.node_id).copied().unwrap_or(100.0) * last_main.coeff.max(0.01);
        }
    }

    let route_ae = if total_ext_stoich_mw > 0.0 {
        ((total_final_stoich_mw / total_ext_stoich_mw) * 100.0).min(100.0)
    } else {
        steps.first().map(|s| s.atom_economy_pct).unwrap_or(0.0)
    };
    let route_rme = if total_ext_input_mass > 0.0 {
        ((total_final_prod_mass / total_ext_input_mass) * 100.0).min(100.0)
    } else {
        steps.first().map(|s| s.rme_pct).unwrap_or(0.0)
    };
    let route_pmi = if total_final_prod_mass > 0.0 {
        total_ext_input_mass / total_final_prod_mass
    } else {
        steps.first().map(|s| s.pmi).unwrap_or(1.0)
    };
    let route_e_factor = (route_pmi - 1.0).max(0.0);
    let overall_yield_pct = round1(overall_yield * 100.0);

    let hazard_penalties = detect_route_hazard_penalties(doc, &active_indices, &formula_map);
    let grades = ["A+", "A", "B", "C", "D"];
    let mut g_idx = 3usize;
    if route_ae >= 80.0 && route_rme >= 65.0 && route_e_factor <= 1.2 {
        g_idx = 0;
    } else if route_ae >= 65.0 && route_rme >= 45.0 && route_e_factor <= 3.0 {
        g_idx = 1;
    } else if route_ae >= 45.0 && route_rme >= 25.0 {
        g_idx = 2;
    }
    match hazard_penalties.len() {
        1 => g_idx = g_idx.max(2),
        2 => g_idx = g_idx.max(3),
        n if n >= 3 => g_idx = g_idx.max(4),
        _ => {}
    }
    let grade = grades[g_idx.min(grades.len() - 1)].to_string();

    let base_note = match grade.as_str() {
        "A+" => "高原子经济性、低废料排放且无显著高危试剂，接近理想绿色工艺",
        "A" => "绿色指标优良，收率与质量效率均衡",
        "B" => "存在一定副产物、过量投料或中等危险性试剂，可进一步优化工艺",
        _ => "E-因子偏高或涉及强腐蚀/剧毒/酸雾/废液风险，需重点关注安全与尾气处理",
    };
    let hazard_suffix = if hazard_penalties.is_empty() {
        String::new()
    } else {
        format!("；扣分项：{}", hazard_penalties.join("、"))
    };
    let route_suffix = if routes.len() > 1 {
        format!("；画布含 {} 条独立反应，当前仅统计聚焦链路（{} 步）", routes.len(), active_indices.len())
    } else {
        String::new()
    };

    Some(RouteGreenMetrics {
        step_count: active_indices.len(),
        independent_route_count: routes.len(),
        overall_yield_pct,
        atom_economy_pct: round1(route_ae),
        rme_pct: round1(route_rme),
        pmi: round2(route_pmi),
        e_factor: round2(route_e_factor),
        grade,
        hazard_penalties,
        steps,
        summary_note: format!("{base_note}{hazard_suffix}{route_suffix}（注：PMI/E-因子仅计入计量反应物，暂未计入催化剂、溶剂与后处理废液）"),
    })
}

pub fn build_reaction_sop_card(
    doc: &CanvasDocument,
    focus_edge_id: Option<&str>,
    temp_k: f64,
    pressure_bar: f64,
    solvent: &str,
) -> Option<ReactionSopCard> {
    if doc.edges.is_empty() {
        return None;
    }
    let routes = partition_connected_routes(doc);
    let active_indices: Vec<usize> = focus_edge_id
        .and_then(|fid| routes.iter().find(|r| r.iter().any(|&i| doc.edges[i].id == fid)))
        .or_else(|| routes.first())
        .cloned()
        .unwrap_or_else(|| (0..doc.edges.len()).collect());

    let node_map: HashMap<&str, (&str, String)> = doc
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), (n.title.as_str(), compute_summary(&n.graph).formula)))
        .collect();
    let formula_map: HashMap<String, String> = node_map
        .iter()
        .map(|(k, (_, f))| ((*k).to_string(), f.clone()))
        .collect();

    let mut fset: HashSet<&str> = HashSet::new();
    let mut titles: Vec<String> = Vec::new();
    for &idx in &active_indices {
        let e = &doc.edges[idx];
        for item in e.reactants.iter().chain(e.products.iter()).chain(e.catalysts.iter()) {
            if let Some((t, f)) = node_map.get(item.node_id.as_str()) {
                fset.insert(f.as_str());
                titles.push(t.to_lowercase());
            }
        }
    }
    let joined = titles.join(" ");
    let solv = solvent.to_lowercase();

    let has_br2 = fset.contains("Br2") || joined.contains("液溴") || joined.contains("溴素") || joined.contains("bromine");
    let has_cl2 = fset.contains("Cl2") || joined.contains("氯气") || joined.contains("chlorine");
    let has_acid_gas = has_br2 || has_cl2 || fset.contains("BrH") || fset.contains("HBr") || fset.contains("ClH") || fset.contains("HCl");
    let has_hydride = fset.contains("AlH4Li") || fset.contains("HNa") || fset.contains("C8H19Al") || joined.contains("dibal") || joined.contains("氢化铝锂") || joined.contains("氢化钠") || joined.contains("二异丁基氢化铝");
    let has_azide_cn = fset.contains("N3Na") || fset.contains("HN3") || fset.contains("HCN") || fset.contains("CHN") || fset.contains("CKNS") || joined.contains("叠氮") || joined.contains("氰化") || joined.contains("硫氰酸");
    let has_strong_acid = fset.contains("H2O4S") || fset.contains("H2SO4") || fset.contains("HNO3") || fset.contains("ClHO4");
    let has_peroxide = fset.contains("H2O2") || joined.contains("过氧化氢") || joined.contains("双氧水") || joined.contains("过氧");

    let charging_order = if has_br2 {
        "反应瓶先加底物（过量芳烃或 DCM 稀释）与催化量 FeBr₃/铁屑 (5 mol% cat.)，恒压滴液漏斗缓慢滴加液溴（抑制放热冲料与二溴代副产物）。"
    } else if has_hydride {
        "无水无氧 Schlenk 瓶内先置入干燥溶剂（THF/甲苯）与强氢化物，冰浴/低温下缓慢滴加底物溶液；严禁反向将氢化物一次性投入质子试剂。"
    } else if has_strong_acid && solv == "water" {
        "遵循“酸入水、慢滴加、强搅拌”原则，严禁将水直接倒入浓硫酸/高氯酸中。"
    } else if has_peroxide {
        "先置入催化剂或底物悬浮液，控速滴加过氧化氢溶液，随时监测气泡与温升防止爆沸。"
    } else {
        "先加入主底物与反应溶剂（若有催化剂按 1–10 mol% cat. 加入），搅拌均匀后再分批/缓慢滴加第二反应物。"
    }
    .to_string();

    let temp_atmosphere = if has_hydride {
        "必须全程 N₂ / Ar 惰性气氛保护，推荐 0 °C 冰浴或 -78 °C 干冰-丙酮浴控温，严禁接触水汽与明火。".to_string()
    } else if has_br2 || has_cl2 {
        "避光操作（防自由基侧链卤代），0–25 °C 水浴/冰水浴控温，全程在通风橱内密闭导气。".to_string()
    } else if pressure_bar > 2.0 {
        format!("需高压釜/耐压反应器（目标 {pressure_bar} bar · {:.0} K），升温前用惰性气体置换并检漏。", temp_k)
    } else if temp_k >= 350.0 {
        format!("配置回流冷凝管与油浴控温（目标 {:.0} K / {:.0} °C），避免局部过热。", temp_k, temp_k - 273.15)
    } else {
        format!("常规室温或水浴控温（{:.0} K / {:.0} °C），保持良好机械/磁力搅拌。", temp_k, temp_k - 273.15)
    };

    let quench_and_scrubber = if has_acid_gas {
        "尾气经防倒吸漏斗通入 10% NaOH 或饱和 Na₂CO₃ 碱液吸收（吸收 HBr/HCl/Br₂ 酸雾）；后处理用亚硫酸氢钠溶液洗去残余溴，再水洗干燥。"
    } else if has_hydride {
        "冰浴慢速滴加乙酸乙酯或 Fieser 法（n mL H₂O → n mL 15% NaOH → 3n mL H₂O）温和淬灭残余 Al–H，实时排空 H₂↑ 远离火源。"
    } else if has_azide_cn {
        "全程通风橱负压操作并配 NaOH / 次氯酸钠尾气吸收装置；严禁使用重金属盐或酸化浓缩叠氮化物（防 HN₃ 剧毒气体与冲击爆炸）。"
    } else {
        "反应结束后先冷却至室温，按常规分液/过滤/浓缩进行后处理，含金属盐废液分类回收。"
    }
    .to_string();

    Some(ReactionSopCard {
        charging_order,
        temp_atmosphere,
        quench_and_scrubber,
        ehs_alerts: detect_route_hazard_penalties(doc, &active_indices, &formula_map),
    })
}
