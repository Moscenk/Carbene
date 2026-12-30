//! Pure-Rust multi-reactant optimal solvent recommender.
//!
//! Strictly enforces `AGENTS.md` §1.3:
//! Strong oxidizing mineral acids / peroxide mixtures (piranha, aqua regia, nitrating mix, etc.)
//! NEVER recommend DCM or any organic solvent — fixed to `neat`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::descriptors::compute_summary;
use crate::graph::ChemGraph;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventRecRequest {
    pub titles: Vec<String>,
    pub graphs: Vec<ChemGraph>,
    #[serde(default = "default_temp")]
    pub temp_k: f64,
}

fn default_temp() -> f64 {
    298.15
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventRecCore {
    pub solvent: String,
    pub label: String,
    pub reason: String,
    pub avoid_solvents: Vec<String>,
    pub safety_warnings: Vec<String>,
}

fn solvent_label(code: &str) -> &'static str {
    match code {
        "water" => "水 H₂O",
        "dcm" => "二氯甲烷 DCM",
        "ccl4" => "四氯化碳 CCl₄",
        "anhydrous_thf" => "无水 THF",
        "toluene" => "甲苯 Toluene",
        "acetonitrile" => "乙腈 MeCN",
        "dmso" => "DMSO",
        "dmf" => "DMF",
        "protic_alcohol" => "乙醇/醇相 EtOH",
        "liquid_nh3" => "液氨 NH₃(l)",
        _ => "无溶剂",
    }
}

fn has_peroxide_bond(g: &ChemGraph) -> bool {
    g.bonds.iter().any(|b| {
        if b.order != 1 {
            return false;
        }
        let zf = g.atoms.iter().find(|a| a.id == b.from).map(|a| a.atomic_num).unwrap_or(0);
        let zt = g.atoms.iter().find(|a| a.id == b.to).map(|a| a.atomic_num).unwrap_or(0);
        zf == 8 && zt == 8
    })
}

pub fn recommend_optimal_solvent_core(req: &SolventRecRequest) -> SolventRecCore {
    if req.graphs.is_empty() {
        return SolventRecCore {
            solvent: "neat".to_string(),
            label: solvent_label("neat").to_string(),
            reason: "未选中反应物，默认无溶剂体系".to_string(),
            avoid_solvents: vec![],
            safety_warnings: vec![],
        };
    }

    let mut avoid: BTreeSet<String> = BTreeSet::new();
    let mut warnings: Vec<String> = Vec::new();
    let mut has_peroxide = false;
    let mut has_strong_acid = false;
    let mut has_oxidizing_mineral = false;
    let mut has_hydride = false;
    let mut has_azide = false;
    let mut has_ionic = false;
    let mut has_halogen_el = false;
    let mut has_aromatic = false;
    let mut has_o2_o3 = false;

    for (idx, g) in req.graphs.iter().enumerate() {
        let sum = compute_summary(g);
        let f = sum.formula.as_str();
        let t = req.titles.get(idx).map(|s| s.to_lowercase()).unwrap_or_default();

        if has_peroxide_bond(g) || f == "H2O2" || t.contains("过氧化氢") || t.contains("双氧水") {
            has_peroxide = true;
        }
        if matches!(f, "H2O4S" | "H2SO4" | "HNO3" | "HClO4" | "ClHO4" | "ClH" | "HCl" | "BrH" | "HBr")
            || ["浓硫酸", "硫酸", "硝酸", "高氯酸", "盐酸", "王水", "食人鱼", "piranha", "aqua regia", "硝化混酸"].iter().any(|k| t.contains(k))
        {
            has_strong_acid = true;
        }
        if matches!(f, "H2O4S" | "H2SO4" | "HNO3" | "HClO4" | "ClHO4" | "KMnO4" | "MnO4K" | "CrO3")
            || ["食人鱼", "piranha", "王水", "aqua regia", "硝化混酸", "浓硫酸", "硝酸", "高锰酸钾", "重铬酸"].iter().any(|k| t.contains(k))
        {
            has_oxidizing_mineral = true;
        }
        if matches!(f, "AlH4Li" | "HNa" | "HK" | "HLi" | "CaH2" | "C8H19Al" | "BH4Na")
            || ["氢化铝锂", "氢化钠", "dibal", "硼氢化钠"].iter().any(|k| t.contains(k))
        {
            has_hydride = true;
        }
        if f.contains("N3") || t.contains("叠氮") {
            has_azide = true;
        }
        if matches!(f, "O2" | "O3") || t.contains("氧气") || t.contains("臭氧") {
            has_o2_o3 = true;
        }
        if matches!(f, "Br2" | "Cl2") || t.contains("液溴") || t.contains("氯气") {
            has_halogen_el = true;
        }
        if g.atoms.iter().any(|a| matches!(a.atomic_num, 3 | 11 | 19 | 12 | 20 | 47)) {
            has_ionic = true;
        }
        if g.bonds.iter().any(|b| b.order == 4) {
            has_aromatic = true;
        }
    }

    let is_aqua_or_piranha = (has_strong_acid && has_peroxide)
        || req.titles.iter().any(|t| {
            let l = t.to_lowercase();
            l.contains("食人鱼") || l.contains("piranha") || l.contains("王水") || l.contains("aqua regia") || l.contains("硝化混酸")
        });

    if has_azide {
        avoid.insert("dcm".to_string());
        avoid.insert("ccl4".to_string());
        warnings.push("叠氮化物严禁使用二氯甲烷/氯代烷烃（防 CH₂(N₃)₂ 爆炸）".to_string());
    }
    if has_hydride {
        avoid.insert("water".to_string());
        avoid.insert("protic_alcohol".to_string());
        avoid.insert("liquid_nh3".to_string());
    }
    if is_aqua_or_piranha || (has_oxidizing_mineral && (has_peroxide || has_strong_acid)) {
        for org in ["dcm", "ccl4", "anhydrous_thf", "toluene", "acetonitrile", "dmso", "dmf", "protic_alcohol"] {
            avoid.insert(org.to_string());
        }
        warnings.push("强氧化性无机酸/过氧化物混液严禁接触 DCM 或任何有机溶剂".to_string());
        return SolventRecCore {
            solvent: "neat".to_string(),
            label: solvent_label("neat").to_string(),
            reason: "强氧化性无机酸/过氧化物体系固定采用自身酸/水相（neat），避免有机溶剂剧烈副反应".to_string(),
            avoid_solvents: avoid.into_iter().collect(),
            safety_warnings: warnings,
        };
    }
    if has_o2_o3 {
        for org in ["anhydrous_thf", "protic_alcohol", "dmso", "dmf", "toluene"] {
            avoid.insert(org.to_string());
        }
        warnings.push("含氧气/臭氧体系避免使用易燃/易过氧化有机溶剂".to_string());
    }

    let (chosen, reason) = if has_hydride {
        ("anhydrous_thf", "强氢化物还原体系需无水非质子醚类溶剂（如无水 THF）")
    } else if has_halogen_el && has_aromatic {
        ("dcm", "芳烃卤代常用非配位低极性溶剂 DCM")
    } else if has_ionic && !has_aromatic {
        ("water", "无机离子/酸碱/沉淀体系优先选择水相以充分解离")
    } else if has_azide && has_ionic {
        ("dmso", "叠氮亲核取代推荐极性非质子溶剂 DMSO（严禁 DCM）")
    } else if has_o2_o3 {
        ("neat", "气相氧化/臭氧体系优先无溶剂或惰性介质")
    } else if req.temp_k >= 380.0 && has_aromatic {
        ("toluene", "高温芳烃反应推荐高沸点非极性甲苯")
    } else {
        ("neat", "常规兼容体系可采用无溶剂或按机理选择匹配溶剂")
    };

    SolventRecCore {
        solvent: chosen.to_string(),
        label: solvent_label(chosen).to_string(),
        reason: reason.to_string(),
        avoid_solvents: avoid.into_iter().collect(),
        safety_warnings: warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    #[test]
    fn piranha_never_recommends_dcm() {
        let h2so4 = parse_smiles("OS(=O)(=O)O", "a").expect("h2so4");
        let h2o2 = parse_smiles("OO", "b").expect("h2o2");
        let ether = parse_smiles("CCOCC", "c").expect("ether");
        let rec = recommend_optimal_solvent_core(&SolventRecRequest {
            titles: vec!["食人鱼洗液".into(), "过氧化氢".into(), "乙醚".into()],
            graphs: vec![h2so4, h2o2, ether],
            temp_k: 298.15,
        });
        assert_eq!(rec.solvent, "neat");
        assert!(rec.avoid_solvents.contains(&"dcm".to_string()));
    }
}
