//! Pure-Rust 4-stage optimal solvent recommender & solvent-reagent compatibility inspector.
//!
//! Strictly enforces `AGENTS.md` §1.3:
//! Strong oxidizing mineral acids / peroxide mixtures (piranha, aqua regia, nitrating mix, etc.)
//! NEVER recommend DCM or any organic solvent — fixed to `neat`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::graph::ChemGraph;
use crate::reaction_pipeline::byproducts::has_transition_metal_coordination_complex;
use crate::reaction_pipeline::species_profiler::{
    compute_lewis_electrophile_score_core, profile_species_full_core, ProfilerNodeInput,
    SpeciesReactivityProfileCore,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventRecRequest {
    pub titles: Vec<String>,
    pub graphs: Vec<ChemGraph>,
    #[serde(default = "default_temp")]
    pub temp_k: f64,
    #[serde(default = "default_pressure")]
    pub pressure_bar: f64,
    #[serde(default)]
    pub wavelength_nm: Option<f64>,
    #[serde(default)]
    pub light_mode: Option<String>,
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub medium_hints: Vec<Option<String>>,
}

fn default_temp() -> f64 {
    298.15
}

fn default_pressure() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventAlternativeCore {
    pub solvent: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventRecCore {
    pub solvent: String,
    pub label: String,
    pub reason: String,
    pub avoid_solvents: Vec<String>,
    #[serde(default)]
    pub alternatives: Vec<SolventAlternativeCore>,
    pub safety_warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventConflictRequest {
    pub nodes: Vec<ProfilerNodeInput>,
    pub solvent: String,
    #[serde(default = "default_temp")]
    pub temp_k: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolventConflictReportCore {
    pub severity: String, // "fatal" | "warning"
    pub kind: String,
    pub solvent: String,
    pub solvent_label: String,
    pub title: String,
    pub short_reason: String,
    pub mechanism: String,
    pub safety_notes: Vec<String>,
    pub offending_node_ids: Vec<String>,
    pub offending_titles: Vec<String>,
    pub recommended_solvent: String,
    pub recommended_solvent_label: String,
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
        "protic_alcohol" => "醇相 ROH",
        "liquid_nh3" => "液氨 NH₃(l)",
        "acetic_acid" => "乙酸 AcOH",
        "formic_acid" => "甲酸 HCOOH",
        "acetone" => "丙酮 Acetone",
        "ethyl_acetate" => "乙酸乙酯 EtOAc",
        "diethyl_ether" => "乙醚 Et₂O",
        _ => "无溶剂",
    }
}

struct SolventPhysProp {
    code: &'static str,
    mp_k: f64,
    bp_1atm_k: f64,
    dhvap_kj_mol: f64,
    uv_cutoff_nm: f64,
    solves_ionic: f64,
    solves_polar_org: f64,
    solves_nonpolar: f64,
    polar_aprotic: bool,
}

const SOLVENT_PROPS: [SolventPhysProp; 10] = [
    SolventPhysProp { code: "water", mp_k: 273.15, bp_1atm_k: 373.15, dhvap_kj_mol: 40.65, uv_cutoff_nm: 190.0, solves_ionic: 10.0, solves_polar_org: 5.0, solves_nonpolar: 0.0, polar_aprotic: false },
    SolventPhysProp { code: "protic_alcohol", mp_k: 159.05, bp_1atm_k: 351.44, dhvap_kj_mol: 38.56, uv_cutoff_nm: 205.0, solves_ionic: 5.0, solves_polar_org: 9.0, solves_nonpolar: 4.0, polar_aprotic: false },
    SolventPhysProp { code: "acetonitrile", mp_k: 229.35, bp_1atm_k: 354.75, dhvap_kj_mol: 33.23, uv_cutoff_nm: 190.0, solves_ionic: 6.0, solves_polar_org: 9.0, solves_nonpolar: 5.0, polar_aprotic: true },
    SolventPhysProp { code: "dmf", mp_k: 212.15, bp_1atm_k: 426.15, dhvap_kj_mol: 46.89, uv_cutoff_nm: 268.0, solves_ionic: 8.0, solves_polar_org: 10.0, solves_nonpolar: 5.0, polar_aprotic: true },
    SolventPhysProp { code: "dmso", mp_k: 291.67, bp_1atm_k: 462.15, dhvap_kj_mol: 52.89, uv_cutoff_nm: 268.0, solves_ionic: 9.0, solves_polar_org: 10.0, solves_nonpolar: 4.0, polar_aprotic: true },
    SolventPhysProp { code: "anhydrous_thf", mp_k: 164.65, bp_1atm_k: 339.15, dhvap_kj_mol: 31.99, uv_cutoff_nm: 212.0, solves_ionic: 4.0, solves_polar_org: 9.0, solves_nonpolar: 8.0, polar_aprotic: true },
    SolventPhysProp { code: "dcm", mp_k: 176.45, bp_1atm_k: 312.75, dhvap_kj_mol: 28.06, uv_cutoff_nm: 233.0, solves_ionic: 1.0, solves_polar_org: 9.0, solves_nonpolar: 9.0, polar_aprotic: false },
    SolventPhysProp { code: "toluene", mp_k: 178.15, bp_1atm_k: 383.75, dhvap_kj_mol: 38.01, uv_cutoff_nm: 285.0, solves_ionic: 0.0, solves_polar_org: 7.0, solves_nonpolar: 10.0, polar_aprotic: false },
    SolventPhysProp { code: "ccl4", mp_k: 250.25, bp_1atm_k: 349.85, dhvap_kj_mol: 30.00, uv_cutoff_nm: 265.0, solves_ionic: 0.0, solves_polar_org: 6.0, solves_nonpolar: 10.0, polar_aprotic: false },
    SolventPhysProp { code: "liquid_nh3", mp_k: 195.42, bp_1atm_k: 239.81, dhvap_kj_mol: 23.35, uv_cutoff_nm: 195.0, solves_ionic: 7.0, solves_polar_org: 5.0, solves_nonpolar: 2.0, polar_aprotic: false },
];

fn boiling_point_at_pressure_k(prop: &SolventPhysProp, pressure_bar: f64) -> f64 {
    let p = if pressure_bar.is_finite() {
        pressure_bar.clamp(1e-4, 1e4)
    } else {
        1.0
    };
    if (p - 1.0).abs() < 1e-4 {
        return prop.bp_1atm_k;
    }
    let inv_t = 1.0 / prop.bp_1atm_k - (8.314_46e-3 * p.ln()) / prop.dhvap_kj_mol;
    if inv_t <= 1e-4 {
        2000.0
    } else {
        1.0 / inv_t
    }
}

fn gutmann_dn(solvent: &str) -> (f64, bool) {
    match solvent {
        "dmso" => (29.8, true),
        "dmf" => (26.6, true),
        "water" => (18.0, true),
        "protic_alcohol" => (19.0, true),
        "anhydrous_thf" | "thf" => (20.0, false),
        "diethyl_ether" => (19.2, false),
        "acetic_acid" => (20.0, true),
        "formic_acid" => (19.0, true),
        "ethyl_acetate" => (17.1, false),
        "acetone" => (17.0, false),
        "acetonitrile" => (14.1, false),
        "dcm" => (1.0, false),
        "toluene" => (0.1, false),
        _ => (5.0, false),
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

pub fn inspect_solvent_reagent_conflicts_with_profiles(
    nodes: &[ProfilerNodeInput],
    profiles: &[SpeciesReactivityProfileCore],
    solvent: &str,
    temp_k: f64,
) -> Option<SolventConflictReportCore> {
    if nodes.is_empty() || solvent == "neat" {
        return None;
    }
    let solv_label = solvent_label(solvent);
    let (dn, nuc_donor) = gutmann_dn(solvent);
    let scores: Vec<(f64, String)> = nodes
        .iter()
        .zip(profiles.iter())
        .map(|(n, p)| compute_lewis_electrophile_score_core(&n.graph, p))
        .collect();
    let is_strong_el = |idx: usize| scores.get(idx).map(|(s, _)| *s >= 0.78).unwrap_or(false);

    // 1) Strong Lewis acid / electrophile × high Gutmann DN donor solvent (DMSO/DMF)
    if nuc_donor && dn >= 25.0 {
        let offender_idxs: Vec<usize> = (0..profiles.len()).filter(|&i| is_strong_el(i)).collect();
        if !offender_idxs.is_empty() {
            let has_activated_arene = profiles.iter().enumerate().any(|(i, p)| {
                let tl = p.title.to_lowercase();
                p.has_aromatic_ring
                    && !["硝基", "蒽醌", "苯甲酸", "苯甲醛", "nitro", "anthraquinone"]
                        .iter()
                        .any(|k| tl.contains(k))
                    && !is_strong_el(i)
            });
            let has_alcohol = profiles
                .iter()
                .enumerate()
                .any(|(i, p)| p.has_alcohol_oh && !is_strong_el(i));
            let has_pocl3_or_oxalyl = offender_idxs.iter().any(|&i| {
                let p = &profiles[i];
                let tl = p.title.to_lowercase();
                matches!(p.formula.as_str(), "Cl3OP" | "C2Cl2O2")
                    || ["三氯氧磷", "草酰氯", "pocl3", "oxalyl"].iter().any(|k| tl.contains(k))
            });
            let has_oxalyl = offender_idxs.iter().any(|&i| {
                let p = &profiles[i];
                let tl = p.title.to_lowercase();
                p.formula == "C2Cl2O2" || tl.contains("草酰氯") || tl.contains("oxalyl")
            });
            let is_vilsmeier = solvent == "dmf" && has_pocl3_or_oxalyl && has_activated_arene;
            let is_swern = solvent == "dmso" && has_oxalyl && has_alcohol && temp_k <= 235.0;
            if !is_vilsmeier && !is_swern {
                let has_tf2o = offender_idxs.iter().any(|&i| {
                    let p = &profiles[i];
                    let tl = p.title.to_lowercase();
                    p.formula == "C2F6O5S2"
                        || tl.contains("三氟甲磺酸酐")
                        || tl.contains("tf2o")
                        || tl.contains("triflic")
                });
                let has_cyano_complex = nodes.iter().zip(profiles.iter()).any(|(n, p)| {
                    let tl = p.title.to_lowercase();
                    ["铁氰化钾", "亚铁氰化钾", "氰化", "ferricyanide", "ferrocyanide", "cyanide"]
                        .iter()
                        .any(|k| tl.contains(k))
                        || (has_transition_metal_coordination_complex(std::slice::from_ref(&n.graph))
                            && n.graph.atoms.iter().any(|a| a.atomic_num == 6)
                            && n.graph.atoms.iter().any(|a| a.atomic_num == 7))
                });
                let off_names: Vec<String> = offender_idxs.iter().map(|&i| profiles[i].title.clone()).collect();
                let off_ids: Vec<String> = offender_idxs.iter().map(|&i| profiles[i].id.clone()).collect();
                let top_reason = scores
                    .get(offender_idxs[0])
                    .map(|(_, r)| r.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("强路易斯酸/亲电中心");
                let mut safety_notes = Vec::new();
                if has_tf2o && solvent == "dmf" {
                    safety_notes.push("若 DMF 含微量水分，Tf₂O 会迅速水解放出 2 当量超强酸 TfOH（三氟甲磺酸）并伴随显著放热。".to_string());
                }
                if has_cyano_complex {
                    safety_notes.push("铁氰化钾等过渡金属配合物在无水 DMF 中溶解度极低且 6 个 CN⁻ 配位惰性；若体系遇水产酸叠加放热，强酸接触氰配合物存在分解并释出剧毒 HCN↑ 的安全风险。".to_string());
                }
                let t_r = temp_k.round() as i64;
                let mechanism = if has_tf2o && solvent == "dmf" {
                    format!("强亲电试剂 Tf₂O 与亲核酰胺溶剂 DMF（Gutmann DN = {dn}）在 {t_r} K 下会迅速放热反应，生成高活性 Vilsmeier 型亚胺鎓盐 [Me₂N=CH–OTf]⁺ TfO⁻，直接消耗试剂，不能将 DMF 当作惰性介质。")
                } else if solvent == "dmf" {
                    format!("{}（{top_reason}）与高给体数亲核酰胺溶剂 DMF（Gutmann DN = {dn}）在 {t_r} K 下易放热配位或生成 Vilsmeier 型亚胺鎓盐，消耗亲电试剂并干扰主反应。", off_names.join(" / "))
                } else {
                    format!("{}（{top_reason}）与高给体数强氧供体溶剂 DMSO（Gutmann DN = {dn}）在 {t_r} K 下极易发生强烈放热的路易斯酸碱配位淬灭或 Swern/Pummerer 型分解副反应，常温存在失控风险。", off_names.join(" / "))
                };
                return Some(SolventConflictReportCore {
                    severity: "fatal".to_string(),
                    kind: "electrophile_amide_sulfoxide".to_string(),
                    solvent: solvent.to_string(),
                    solvent_label: solv_label.to_string(),
                    title: format!("试剂与溶剂不相容（{} + {solv_label} 放热配位/副反应）", off_names[0]),
                    short_reason: format!("{} 与高给体数溶剂 {solv_label}（DN={dn}）不相容，建议改用非亲核介质（如无溶剂 / DCM）", off_names.join(" / ")),
                    mechanism,
                    safety_notes,
                    offending_node_ids: off_ids,
                    offending_titles: off_names,
                    recommended_solvent: "dcm".to_string(),
                    recommended_solvent_label: solvent_label("dcm").to_string(),
                });
            }
        }
    }

    // 2) Strong hydride / Tf2O × water or protic alcohol
    if matches!(solvent, "water" | "protic_alcohol" | "meoh" | "etoh") {
        let hydrides: Vec<&SpeciesReactivityProfileCore> = profiles.iter().filter(|p| p.is_strong_hydride).collect();
        if !hydrides.is_empty() {
            let names: Vec<String> = hydrides.iter().map(|p| p.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "fatal".to_string(),
                kind: "hydride_protic_quench".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("试剂与溶剂不相容（{} + {solv_label} 剧烈淬灭）", names[0]),
                short_reason: format!("强氢负离子试剂（{}）遇 {solv_label} 会剧烈放热并析出易燃 H₂↑", names.join(" / ")),
                mechanism: format!("{} 在 {solv_label} 中会瞬间发生不可逆质子淬灭并剧烈放热析出 H₂↑，请改用严格无水非质子溶剂（如无水 THF）。", names.join(" / ")),
                safety_notes: vec!["严禁在敞口或未控温条件下将强氢负离子试剂直接加入水/醇相介质，存在起火爆炸风险。".to_string()],
                offending_node_ids: hydrides.iter().map(|p| p.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "anhydrous_thf".to_string(),
                recommended_solvent_label: solvent_label("anhydrous_thf").to_string(),
            });
        }
        let moisture: Vec<&SpeciesReactivityProfileCore> = profiles
            .iter()
            .filter(|p| {
                let tl = p.title.to_lowercase();
                p.formula == "C2F6O5S2"
                    || tl.contains("三氟甲磺酸酐")
                    || tl.contains("tf2o")
                    || (tl.contains("triflic") && tl.contains("anhydride"))
            })
            .collect();
        if !moisture.is_empty() {
            let names: Vec<String> = moisture.iter().map(|p| p.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "fatal".to_string(),
                kind: "anhydride_halide_hydrolysis".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("试剂与溶剂不相容（{} 在 {solv_label} 中剧烈水解）", names[0]),
                short_reason: format!("{} 遇 {solv_label} 会迅速放热分解生成超强酸 TfOH / 磺酸酯", names.join(" / ")),
                mechanism: format!("{} 对质子溶剂高度敏感，在 {solv_label} 中会迅速放热消耗并释放强酸 TfOH，应改用无水二氯甲烷（DCM）等非亲核溶剂。", names.join(" / ")),
                safety_notes: vec!["Tf₂O 水解放热剧烈且生成强腐蚀性超强酸 TfOH。".to_string()],
                offending_node_ids: moisture.iter().map(|p| p.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "dcm".to_string(),
                recommended_solvent_label: solvent_label("dcm").to_string(),
            });
        }
    }

    // 4) Strong oxidant × anhydrous THF
    if solvent == "anhydrous_thf" {
        let strong_ox: Vec<&SpeciesReactivityProfileCore> = profiles
            .iter()
            .filter(|p| p.oxidant_e0_v.unwrap_or(0.0) >= 0.9 && !p.is_dioxygen)
            .collect();
        if !strong_ox.is_empty() {
            let names: Vec<String> = strong_ox.iter().map(|p| p.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "fatal".to_string(),
                kind: "oxidant_ether_peroxide".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("试剂与溶剂不相容（强氧化剂 + {solv_label} 氧化失控风险）"),
                short_reason: format!("强氧化剂（{}）与醚类溶剂 {solv_label} 共存易引发剧烈氧化开环与过氧化风险", names.join(" / ")),
                mechanism: format!("{} 与醚类溶剂 THF 的 α-C–H 键极易发生剧烈氧化副反应甚至形成过氧化物，建议改用乙腈或水相介质。", names.join(" / ")),
                safety_notes: vec!["强氧化剂与醚类溶剂混合存在放热失控与过氧化物爆炸风险。".to_string()],
                offending_node_ids: strong_ox.iter().map(|p| p.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "acetonitrile".to_string(),
                recommended_solvent_label: solvent_label("acetonitrile").to_string(),
            });
        }
    }

    // 5) Organolithium (C-Li) × halomethane (DCM/CCl4/CHCl3) at T > 208 K
    if matches!(solvent, "dcm" | "ccl4" | "chcl3") && temp_k > 208.0 {
        let rlis: Vec<&ProfilerNodeInput> = nodes
            .iter()
            .filter(|n| {
                n.graph.bonds.iter().any(|b| {
                    let z1 = n.graph.atoms.iter().find(|a| a.id == b.from).map(|a| a.atomic_num).unwrap_or(0);
                    let z2 = n.graph.atoms.iter().find(|a| a.id == b.to).map(|a| a.atomic_num).unwrap_or(0);
                    (z1 == 6 && z2 == 3) || (z1 == 3 && z2 == 6)
                })
            })
            .collect();
        if !rlis.is_empty() {
            let names: Vec<String> = rlis.iter().map(|n| n.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "fatal".to_string(),
                kind: "organolithium_halomethane_carbene".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("试剂与溶剂不相容（{} + {solv_label} 爆炸性卡宾分解）", names[0]),
                short_reason: format!("有机锂在 {solv_label}（>208 K）中会迅速夺质子生成 LiCHCl₂ 并分解为 :CHCl 卡宾引发失控爆炸"),
                mechanism: format!("{} 在 {} K 的 {solv_label} 中会剧烈放热去质子化生成不稳定卤代甲基锂（如 LiCHCl₂，-65 °C 以上即分解为 :CHCl 卡宾与 LiCl），请改用无水正己烷/环己烷或低温 (-78 °C) 无水 THF。", names.join(" / "), temp_k.round() as i64),
                safety_notes: vec!["严禁在室温下将正丁基锂等有机锂加入二氯甲烷或四氯化碳中，存在喷料与爆炸风险。".to_string()],
                offending_node_ids: rlis.iter().map(|n| n.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "anhydrous_thf".to_string(),
                recommended_solvent_label: solvent_label("anhydrous_thf").to_string(),
            });
        }
    }

    // 6) Hypervalent oxidizing fluorides (AsF5/SbF5/XeF2) × arene solvents at T > 240 K
    if matches!(solvent, "toluene" | "benzene") && temp_k > 240.0 {
        let ox_f: Vec<&ProfilerNodeInput> = nodes
            .iter()
            .filter(|n| {
                n.graph.atoms.iter().any(|a| {
                    if !matches!(a.atomic_num, 33 | 51 | 53 | 54) {
                        return false;
                    }
                    let f_cnt = n
                        .graph
                        .bonds
                        .iter()
                        .filter(|b| {
                            let other = if b.from == a.id {
                                Some(b.to)
                            } else if b.to == a.id {
                                Some(b.from)
                            } else {
                                None
                            };
                            other
                                .and_then(|oid| n.graph.atoms.iter().find(|x| x.id == oid))
                                .map(|x| x.atomic_num == 9)
                                .unwrap_or(false)
                        })
                        .count();
                    (matches!(a.atomic_num, 33 | 51 | 53) && f_cnt >= 4) || (a.atomic_num == 54 && f_cnt >= 2)
                })
            })
            .collect();
        if !ox_f.is_empty() {
            let names: Vec<String> = ox_f.iter().map(|n| n.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "fatal".to_string(),
                kind: "hypervalent_fluoride_arene".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("试剂与溶剂不相容（{} + {solv_label} 亲电砷化/氧化聚合）", names[0]),
                short_reason: format!("高价强氧化氟化物（{}）会直接氧化/芳基化 {solv_label} 并生成 HF 超强酸", names.join(" / ")),
                mechanism: format!("{} 在 {} K 下会与芳烃溶剂 {solv_label} 发生竞争性亲电取代/单电子氧化及阳离子聚合，同时释放 HF。建议改用无溶剂/液态 SO₂/SO₂ClF 或全氟代烃介质。", names.join(" / "), temp_k.round() as i64),
                safety_notes: vec!["严禁忽视 HF 腐蚀性气体与放热副反应风险；普通玻璃仪器会被迅速腐蚀。".to_string()],
                offending_node_ids: ox_f.iter().map(|n| n.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "neat".to_string(),
                recommended_solvent_label: solvent_label("neat").to_string(),
            });
        }
    }

    // 7) N-haloimide (NBS/NCS) × anhydrous THF
    if solvent == "anhydrous_thf"
        && temp_k >= 285.0
        && !nodes.iter().any(|n| {
            n.graph.atoms.len() == 1 && n.graph.atoms[0].atomic_num == 8 && n.graph.atoms[0].implicit_h >= 2
        })
    {
        let haloimides: Vec<&ProfilerNodeInput> = nodes
            .iter()
            .filter(|n| {
                n.graph.bonds.iter().any(|b| {
                    let a1 = n.graph.atoms.iter().find(|a| a.id == b.from);
                    let a2 = n.graph.atoms.iter().find(|a| a.id == b.to);
                    let n_atom = match (a1, a2) {
                        (Some(x), Some(y)) if x.atomic_num == 7 && matches!(y.atomic_num, 17 | 35) => Some(x),
                        (Some(x), Some(y)) if y.atomic_num == 7 && matches!(x.atomic_num, 17 | 35) => Some(y),
                        _ => None,
                    };
                    let Some(na) = n_atom else { return false; };
                    let co_cnt = n
                        .graph
                        .bonds
                        .iter()
                        .filter(|nb| {
                            let cid = if nb.from == na.id {
                                Some(nb.to)
                            } else if nb.to == na.id {
                                Some(nb.from)
                            } else {
                                None
                            };
                            let Some(cid) = cid else { return false; };
                            n.graph.atoms.iter().any(|ca| ca.id == cid && ca.atomic_num == 6)
                                && n.graph.bonds.iter().any(|cb| {
                                    (cb.from == cid || cb.to == cid)
                                        && cb.order == 2
                                        && n.graph.atoms.iter().any(|oa| {
                                            (oa.id == cb.from || oa.id == cb.to) && oa.atomic_num == 8
                                        })
                                })
                        })
                        .count();
                    co_cnt >= 2
                })
            })
            .collect();
        if !haloimides.is_empty() {
            let names: Vec<String> = haloimides.iter().map(|n| n.title.clone()).collect();
            return Some(SolventConflictReportCore {
                severity: "warning".to_string(),
                kind: "haloimide_anhydrous_thf".to_string(),
                solvent: solvent.to_string(),
                solvent_label: solv_label.to_string(),
                title: format!("条件提示：{} 在严格无水 THF 中缺乏捕手", names[0]),
                short_reason: "无水 THF 无法提供水相开环捕手生成溴代醇，且 α-醚位 C–H 易发生竞争副反应".to_string(),
                mechanism: format!("{} 与烯烃制备溴代醇需使用含水 THF（如 THF/H₂O 4:1）；烯丙位溴代需改用 CCl₄/环己烷 + 引发剂或光照。", names.join(" / ")),
                safety_notes: vec![],
                offending_node_ids: haloimides.iter().map(|n| n.id.clone()).collect(),
                offending_titles: names,
                recommended_solvent: "water".to_string(),
                recommended_solvent_label: solvent_label("water").to_string(),
            });
        }
    }
    None
}

pub fn inspect_solvent_reagent_conflicts_core(req: &SolventConflictRequest) -> Option<SolventConflictReportCore> {
    let profiles: Vec<_> = req.nodes.iter().map(profile_species_full_core).collect();
    inspect_solvent_reagent_conflicts_with_profiles(&req.nodes, &profiles, &req.solvent, req.temp_k)
}

fn has_covalent_azide_motif(g: &ChemGraph) -> bool {
    let zmap: std::collections::HashMap<u32, u8> = g.atoms.iter().map(|a| (a.id, a.atomic_num)).collect();
    g.atoms.iter().any(|a| {
        if a.atomic_num != 7 || a.formal_charge != 1 {
            return false;
        }
        let mut n_cnt = 0usize;
        let mut bo_sum = 0u8;
        for b in &g.bonds {
            let other = if b.from == a.id { b.to } else if b.to == a.id { b.from } else { continue };
            if zmap.get(&other) == Some(&7) {
                n_cnt += 1;
                bo_sum = bo_sum.saturating_add(b.order);
            }
        }
        n_cnt == 2 && bo_sum >= 4
    })
}

pub fn recommend_optimal_solvent_core(req: &SolventRecRequest) -> SolventRecCore {
    if req.graphs.is_empty() {
        return SolventRecCore {
            solvent: "neat".to_string(),
            label: solvent_label("neat").to_string(),
            reason: "未选中反应物，默认无溶剂体系".to_string(),
            avoid_solvents: vec![],
            alternatives: vec![],
            safety_warnings: vec![],
        };
    }

    let nodes: Vec<ProfilerNodeInput> = req
        .graphs
        .iter()
        .enumerate()
        .map(|(i, g)| ProfilerNodeInput {
            id: req.ids.get(i).cloned().unwrap_or_else(|| format!("r{i}")),
            title: req.titles.get(i).cloned().unwrap_or_default(),
            graph: g.clone(),
            medium_hint: req.medium_hints.get(i).cloned().unwrap_or(None),
        })
        .collect();
    let profiles: Vec<_> = nodes.iter().map(profile_species_full_core).collect();

    let temp_k = if req.temp_k.is_finite() { req.temp_k } else { 298.15 };
    let pressure_bar = if req.pressure_bar.is_finite() && req.pressure_bar > 0.0 {
        req.pressure_bar
    } else {
        1.0
    };
    let raw_wave: Option<f64> = match req.wavelength_nm {
        Some(w) if w.is_finite() && w > 0.0 => Some(w),
        _ => match req.light_mode.as_deref() {
            Some("uvc") => Some(254.0),
            Some("uvb") => Some(302.0),
            Some("uva") | Some("uv") => Some(365.0),
            Some("vis") => Some(450.0),
            _ => None,
        },
    };

    let has_hydride = profiles.iter().any(|p| p.is_strong_hydride);
    let has_grignard = profiles.iter().any(|p| p.is_grignard_reagent);
    let has_halide = profiles.iter().any(|p| p.water_sensitive_halide);
    let has_peroxide = req.graphs.iter().any(has_peroxide_bond);
    let has_strong_ox = has_peroxide || profiles.iter().any(|p| p.oxidant_e0_v.unwrap_or(0.0) >= 0.9 && !p.is_dioxygen);
    let has_dioxygen = profiles.iter().any(|p| p.is_dioxygen || p.formula == "O2");
    let has_ozone = profiles.iter().any(|p| p.formula == "O3");
    let has_organo_al_only = has_hydride
        && nodes.iter().zip(profiles.iter()).any(|(n, p)| {
            p.is_strong_hydride
                && n.graph.atoms.iter().any(|a| a.atomic_num == 13)
                && n.graph.atoms.iter().any(|a| a.atomic_num == 6)
                && !n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 3 | 11 | 19))
        });
    let has_halogen = profiles.iter().any(|p| matches!(p.formula.as_str(), "Br2" | "Cl2"));
    let has_alkane = profiles.iter().any(|p| p.is_flammable_hydrocarbon);
    let has_ionic = profiles.iter().any(|p| p.is_ionic_salt);
    let has_charged_ion = req.graphs.iter().any(|g| {
        g.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() != 0
    });
    let has_bare_carbocation = req.graphs.iter().any(|g| {
        let net_q: i32 = g.atoms.iter().map(|a| a.formal_charge as i32).sum();
        net_q > 0 && g.atoms.iter().any(|a| a.atomic_num == 6)
    });
    let has_azide = profiles.iter().any(|p| p.is_azide) || req.graphs.iter().any(has_covalent_azide_motif);
    let has_cyanide_or_sulfide = profiles.iter().any(|p| p.is_cyanide_or_sulfide);
    let has_strong_acid = profiles.iter().any(|p| p.is_strong_acid);
    let has_aq_mineral_ox = nodes.iter().any(|n| {
        let tl = n.title.to_lowercase();
        ["食人鱼", "piranha", "王水", "aqua regia", "硝化混酸"].iter().any(|k| tl.contains(k))
    }) || (has_strong_acid && has_peroxide);
    let has_strong_el = nodes
        .iter()
        .zip(profiles.iter())
        .any(|(n, p)| compute_lewis_electrophile_score_core(&n.graph, p).0 >= 0.78);
    let has_org = profiles.iter().any(|p| p.is_organic_substrate);
    let has_sn2_sub = profiles.iter().any(|p| p.has_sn2_alkyl_halide);
    let has_sn2_nu = profiles.iter().any(|p| p.is_sn2_nucleophile);
    let has_hindered_base = profiles.iter().any(|p| p.is_sterically_hindered_base);
    let has_aromatic = profiles.iter().any(|p| p.has_aromatic_ring);
    let has_diene = profiles.iter().any(|p| p.has_conjugated_diene);
    let has_dienophile = profiles.iter().any(|p| p.has_enone_dienophile);
    let has_ox_mineral_acid = profiles.iter().any(|p| {
        let tl = p.title.to_lowercase();
        matches!(p.formula.as_str(), "HNO3" | "H2O4S" | "HClO4" | "H2O2")
            || ["硝酸", "浓硫酸", "高氯酸", "双氧水", "过氧化氢"].iter().any(|k| tl.contains(k))
    });
    let has_water_node = profiles.iter().any(|p| matches!(p.formula.as_str(), "H2O" | "OH2"));

    // Stage 1: Reactive exclusions
    let mut avoid: BTreeSet<String> = BTreeSet::new();
    let mut warnings: Vec<String> = Vec::new();
    if has_azide {
        avoid.insert("dcm".to_string());
        avoid.insert("ccl4".to_string());
        warnings.push("叠氮化物严禁使用二氯甲烷/氯代烷烃（可能生成极易震爆的二叠氮甲烷 CH₂(N₃)₂）".to_string());
        if has_strong_acid {
            warnings.push("叠氮盐遇强酸会逸出剧毒且易爆的叠氮酸气体 HN₃".to_string());
        }
    }
    if has_cyanide_or_sulfide && has_strong_acid {
        warnings.push("氰化物/硫化物遇酸会快速逸出剧毒气体 HCN / H₂S".to_string());
    }
    if has_strong_ox || has_dioxygen || has_ozone {
        for s in ["anhydrous_thf", "protic_alcohol", "dmso", "dmf", "toluene"] {
            avoid.insert(s.to_string());
        }
        if has_strong_ox && has_strong_acid {
            avoid.insert("dcm".to_string());
            avoid.insert("ccl4".to_string());
        }
        if has_dioxygen || has_ozone {
            warnings.push("含氧气/臭氧体系严禁使用甲苯、THF、醇类或 DMSO/DMF 等易燃/易过氧化有机溶剂".to_string());
        }
    }
    if has_hydride || has_grignard || has_halide {
        for s in ["water", "protic_alcohol", "liquid_nh3"] {
            avoid.insert(s.to_string());
        }
    }
    if has_halogen && has_aromatic {
        for s in ["water", "anhydrous_thf", "protic_alcohol", "dmso", "dmf", "liquid_nh3"] {
            avoid.insert(s.to_string());
        }
    }
    if has_hindered_base {
        for s in ["water", "dcm", "ccl4"] {
            avoid.insert(s.to_string());
        }
    }
    if has_org && has_sn2_sub && (has_azide || has_sn2_nu || has_ionic) {
        for s in ["water", "ccl4", "toluene"] {
            avoid.insert(s.to_string());
        }
    }
    // Stage 1b: Full conflict scan
    for prop in &SOLVENT_PROPS {
        if avoid.contains(prop.code) {
            continue;
        }
        if let Some(conf) = inspect_solvent_reagent_conflicts_with_profiles(&nodes, &profiles, prop.code, temp_k) {
            if conf.severity == "fatal" {
                avoid.insert(prop.code.to_string());
                if !warnings.contains(&conf.short_reason) {
                    warnings.push(conf.short_reason);
                }
            }
        }
    }
    if has_charged_ion {
        for s in ["toluene", "hexane", "ccl4"] {
            avoid.insert(s.to_string());
        }
        if has_bare_carbocation {
            warnings.push("体系含裸有机碳正离子（无抗衡阴离子），非极性烃类（甲苯/正己烷）无法溶解且甲苯具亲核性易发生傅-克烷基化副反应；建议配对弱配位阴离子（如 BF₄⁻/PF₆⁻/SbF₆⁻）并使用弱配位非亲核极性溶剂（如 DCM/无水乙腈）或无溶剂".to_string());
        } else {
            warnings.push("体系含带电有机离子，已排除无法有效溶剂化离子的非极性烃类（甲苯/正己烷/CCl₄）".to_string());
        }
    }
    if has_strong_el {
        avoid.insert("water".to_string());
        avoid.insert("protic_alcohol".to_string());
        if !warnings.iter().any(|w| w.contains("水解") || w.contains("质子性")) {
            warnings.push("强亲电/路易斯酸体系遇水/醇相易发生水解或醇解，溶剂推荐已排除水与醇相".to_string());
        }
    }

    let make_rec = |solv: &str, lbl: &str, reason: &str, extra_avoid: &[&str], alts: &[&str], av: &mut BTreeSet<String>| {
        for s in extra_avoid {
            av.insert((*s).to_string());
        }
        let alt_vec: Vec<SolventAlternativeCore> = alts
            .iter()
            .filter(|&&s| s != solv && !av.contains(s))
            .take(2)
            .map(|&s| SolventAlternativeCore {
                solvent: s.to_string(),
                label: solvent_label(s).to_string(),
            })
            .collect();
        let full_reason = if warnings.is_empty() {
            reason.to_string()
        } else {
            format!("{reason}（安全注意：{}）", warnings.join("；"))
        };
        SolventRecCore {
            solvent: solv.to_string(),
            label: lbl.to_string(),
            reason: full_reason,
            avoid_solvents: av.iter().cloned().collect(),
            alternatives: alt_vec,
            safety_warnings: warnings.clone(),
        }
    };

    // Stage 0: neat regimes (strong oxidizing mineral acids / peroxides strictly neat!)
    if has_aq_mineral_ox {
        return make_rec(
            "neat",
            "无溶剂（试剂自身酸/水相）",
            "强氧化性无机酸/过氧化物混液（如食人鱼洗液、王水、混酸）严禁加入二氯甲烷等任何有机溶剂，直接按自身酸/水相推演",
            &["dcm", "ccl4", "toluene", "anhydrous_thf", "protic_alcohol", "dmso", "dmf", "acetonitrile", "liquid_nh3"],
            &["water"],
            &mut avoid,
        );
    }
    if has_strong_ox && has_hydride {
        return make_rec(
            "neat",
            "无兼容溶剂（严禁同锅）",
            "强氧化剂与强氢负离子同锅存在剧烈氧化还原与燃爆风险，且严禁使用 THF/乙醚、DMSO/DMF 或醇类，须分步操作",
            &["anhydrous_thf", "water", "protic_alcohol", "dmso", "dmf"],
            &[],
            &mut avoid,
        );
    }

    let is_perm_gas = |f: &str| {
        matches!(
            f,
            "H2" | "N2" | "O2" | "CO" | "CO2" | "CH4" | "NH3" | "NO" | "N2O" | "NO2"
                | "SO2" | "H2S" | "C2H4" | "C2H2" | "C2H6" | "Ar" | "He"
        )
    };
    let is_solid_cat = |f: &str| {
        matches!(
            f,
            "MnO2" | "O2Mn" | "Fe2O3" | "O3Fe2" | "Fe3O4" | "O4Fe3" | "CuO" | "OCu"
                | "V2O5" | "O5V2" | "Al2O3" | "O3Al2" | "SiO2" | "O2Si" | "CaO" | "OCa"
                | "MgO" | "OMg" | "TiO2" | "O2Ti" | "ZnO" | "OZn"
                | "Fe" | "Al" | "Cu" | "Zn" | "Ni" | "Pt" | "Pd" | "Ag" | "C"
        )
    };
    let is_thermal_salt = |f: &str| {
        matches!(
            f,
            "ClKO3" | "KClO3" | "ClNaO3" | "NaClO3" | "ClKO4" | "KClO4" | "CaCO3" | "CCaO3"
                | "NaHCO3" | "CHNaO3" | "KHCO3" | "CHKO3" | "Ag2O" | "OAg2" | "HgO" | "OHg"
                | "NH4NO3" | "H4N2O3" | "NH4Cl" | "ClH4N" | "CuCO3" | "CCuO3" | "MgCO3" | "CMgO3"
        )
    };
    let has_perm_gas = profiles.iter().any(|p| is_perm_gas(&p.formula));
    let has_thermal_salt = profiles.iter().any(|p| is_thermal_salt(&p.formula));
    let all_dry_inorg = !has_org
        && !has_strong_acid
        && !has_ox_mineral_acid
        && !has_water_node
        && !has_perm_gas
        && profiles.iter().all(|p| is_thermal_salt(&p.formula) || is_solid_cat(&p.formula));
    if all_dry_inorg && (has_thermal_salt || profiles.iter().any(|p| is_solid_cat(&p.formula))) {
        let msg = if has_thermal_salt {
            "固态无机盐热分解/固-固多相催化体系（如氯酸盐 + 金属氧化物、碳酸盐煅烧）直接在干态固相加热进行，无需液相溶剂（加水会阻止固相热裂解并限制温度至 373 K）"
        } else {
            "纯无机固-固反应体系（金属/难溶氧化物）在干态固相中直接反应，无需液相溶剂"
        };
        return make_rec("neat", "无溶剂（固相反应）", msg, &["water", "anhydrous_thf", "dcm", "ccl4", "protic_alcohol"], &[], &mut avoid);
    }

    let has_solid_metal_or_ox = req.graphs.iter().any(|g| {
        g.atoms.iter().any(|a| {
            (21..=30).contains(&a.atomic_num)
                || (39..=48).contains(&a.atomic_num)
                || (72..=79).contains(&a.atomic_num)
                || matches!(a.atomic_num, 13 | 14)
        })
    });
    let water_bp = boiling_point_at_pressure_k(&SOLVENT_PROPS[0], pressure_bar);
    let above_water_bp = temp_k >= water_bp;

    if has_dioxygen && has_org && !has_ionic && !has_strong_acid && !has_ox_mineral_acid && !has_water_node && (has_alkane || has_aromatic || above_water_bp) {
        return make_rec(
            "neat",
            "无溶剂（气-液/气相本体）",
            "烃类/有机底物与气态 O₂ 属于气-液或气相多相燃烧/本体氧化体系，无需额外液相溶剂，且严禁加入甲苯、THF、醇类等易燃溶剂",
            &["toluene", "anhydrous_thf", "protic_alcohol", "dmso", "dmf"],
            &[],
            &mut avoid,
        );
    }
    if (!has_org && (has_perm_gas || above_water_bp))
        || (has_perm_gas && has_solid_metal_or_ox && (above_water_bp || !has_org))
        || (has_perm_gas && has_alkane && !has_ionic && !has_strong_acid && above_water_bp)
    {
        let msg = if has_perm_gas {
            "含气相反应物（如 N₂/H₂/O₂/CO/CH₄ 等）的气相或气-固多相催化体系无需液相溶剂，直接按无溶剂推演".to_string()
        } else {
            format!("当前温度（{} K）已达到或高于该压力下常规水相沸点（{} K），纯无机体系宜采用无溶剂固相/气相推演", temp_k.round() as i64, water_bp.round() as i64)
        };
        return make_rec("neat", "无溶剂（气相/高温固相）", &msg, &["water", "anhydrous_thf", "dcm", "ccl4", "protic_alcohol"], &[], &mut avoid);
    }
    if has_aromatic && has_strong_acid && !has_ionic && !has_halogen {
        return make_rec(
            "neat",
            "无溶剂（浓酸自身液相）",
            "浓强酸直接参与芳环亲电取代时宜在无额外稀释水相下进行（过量水会降低亲电体活度）",
            &["water", "anhydrous_thf"],
            &["dcm"],
            &mut avoid,
        );
    }

    // Stage 2 & 3: physical window filter + solubility/mechanism scoring
    let needs_ionic = has_ionic || has_charged_ion || has_ox_mineral_acid || (has_strong_acid && !has_org);
    let needs_org = has_org || has_aromatic || has_diene || has_dienophile || has_sn2_sub;
    let needs_nonpolar = has_alkane || (has_halogen && (has_aromatic || has_alkane)) || has_organo_al_only;
    let prefers_pa = (has_org && (has_sn2_sub || has_azide || has_sn2_nu || has_ionic)) || has_hindered_base;

    let mut scored: Vec<(&'static str, f64, f64, String)> = Vec::new();
    for prop in &SOLVENT_PROPS {
        if avoid.contains(prop.code) {
            continue;
        }
        let bp = boiling_point_at_pressure_k(prop, pressure_bar);
        if temp_k < prop.mp_k || temp_k > bp + 2.0 {
            continue;
        }
        if let Some(w) = raw_wave {
            if w < prop.uv_cutoff_nm {
                continue;
            }
        }
        let mut score = 0.0_f64;
        let mut reason = String::new();
        if needs_ionic && !needs_org {
            score += prop.solves_ionic * 3.0;
            if prop.code == "water" {
                score += 12.0;
                reason = if has_ox_mineral_acid {
                    "水相可稳定电离无机酸/盐并控温散热（已排除易被氧化的有机溶剂）"
                } else {
                    "纯无机离子体系在水中电离溶解度最高且化学惰性"
                }
                .to_string();
            }
        } else if needs_ionic && needs_org {
            score += prop.solves_ionic.min(prop.solves_polar_org) * 3.2;
            if prefers_pa && prop.polar_aprotic {
                score += 15.0;
                if prop.code == "dmf" {
                    score += 5.0;
                }
                reason = "极性非质子溶剂可同时溶解有机底物与离子试剂，并避免氢键包裹削弱亲核活性".to_string();
            }
        } else if needs_nonpolar {
            score += prop.solves_nonpolar * 3.0;
            if has_halogen && has_aromatic && prop.code == "dcm" {
                score += 12.0;
                reason = "惰性氯代溶剂（DCM）对芳烃与卤素溶解度高、不与路易斯酸配位失活且便于控温".to_string();
            } else if has_halogen && has_alkane && prop.code == "ccl4" {
                score += 12.0;
                reason = "惰性无氢非极性溶剂对烃类与卤素共溶且不参与自由基夺氢副反应".to_string();
            } else if has_organo_al_only && prop.code == "toluene" {
                score += 14.0;
                reason = "非配位惰性烃类对有机铝氢化物溶解佳且低温选择性好".to_string();
            }
        } else if needs_org {
            score += prop.solves_polar_org * 2.5 + prop.solves_nonpolar;
        } else {
            score += prop.solves_polar_org + prop.solves_ionic;
        }

        if (has_hydride || has_grignard) && !has_organo_al_only && prop.code == "anhydrous_thf" {
            score += 22.0;
            reason = "无水配位醚类（THF）可稳定溶剂化氢负离子/格氏试剂，已排除水与醇类".to_string();
        }
        if has_halide && !has_azide && prop.code == "dcm" {
            score += 14.0;
            reason = "无水惰性溶剂可溶解水敏酰卤/无机卤化物并防止水解".to_string();
        }
        if has_halide && has_azide && prop.code == "acetonitrile" {
            score += 18.0;
            reason = "无水乙腈兼顾溶解性与安全性，已排除水/醇及氯代溶剂".to_string();
        }
        if has_strong_ox && needs_org && matches!(prop.code, "dcm" | "acetonitrile") {
            score += 14.0;
            reason = "耐氧化惰性介质，已排除易氧化/过氧化的醚、醇、DMSO/DMF 与甲苯".to_string();
        }
        if has_hindered_base && has_sn2_sub && prop.code == "anhydrous_thf" {
            score += 16.0;
            reason = "无水非质子醚类有助于高空间位阻碱驱动 E2 消除并防止水相失活".to_string();
        }
        if has_diene && has_dienophile && prop.code == "toluene" {
            score += 14.0;
            reason = "甲苯高沸点且非极性惰性，适合 Diels–Alder 协同环加成加热推进".to_string();
        }
        if has_bare_carbocation && prop.code == "dcm" {
            score += 20.0;
            reason = "弱配位极性非亲核溶剂（DCM）可稳定含碳正离子体系并避免甲苯等芳烃溶剂发生亲电取代副反应（注意：建议补充弱配位抗衡阴离子如 BF₄⁻/PF₆⁻）".to_string();
        }
        if has_strong_el {
            if matches!(prop.code, "acetonitrile" | "anhydrous_thf" | "liquid_nh3") {
                score -= 26.0;
            }
            if matches!(prop.code, "dcm" | "ccl4") || (!has_charged_ion && prop.code == "toluene") {
                score += 8.0;
            }
        }
        if prop.code == "liquid_nh3" && temp_k > 245.0 && pressure_bar < 8.0 {
            score -= 20.0;
        }
        if reason.is_empty() {
            let uv_txt = raw_wave.map(|w| format!(" / {} nm", w.round() as i64)).unwrap_or_default();
            reason = format!("在 {} K / {pressure_bar} bar{uv_txt} 条件下保持液相且透光，化学惰性且对反应物溶解度匹配", temp_k.round() as i64);
        }
        scored.push((prop.code, score, bp, reason));
    }

    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    if let Some((best_code, _, best_bp, best_reason)) = scored.first() {
        let alts: Vec<&str> = scored.iter().skip(1).take(2).map(|x| x.0).collect();
        let uv_note = raw_wave.map(|w| format!("（{} nm 透光）", w.round() as i64)).unwrap_or_default();
        let phys_note = format!("当前 {} K / {pressure_bar} bar 下沸点约 {} K{uv_note}", temp_k.round() as i64, best_bp.round() as i64);
        let lbl = if *best_code == "water" && has_ox_mineral_acid {
            "水 H₂O（或浓酸自身液相）"
        } else {
            solvent_label(best_code)
        };
        return make_rec(best_code, lbl, &format!("{best_reason}（{phys_note}）"), &[], &alts, &mut avoid);
    }

    let uv_txt = raw_wave.map(|w| format!(" · {} nm", w.round() as i64)).unwrap_or_default();
    make_rec(
        "neat",
        "无溶剂（当前条件无兼容液相溶剂）",
        &format!("在当前温压光条件（{} K · {pressure_bar} bar{uv_txt}）下，排除反应性冲突与超出液相温区/UV 吸收截止的溶剂后无合适液相介质，建议采用无溶剂（neat）或调整温度/压力", temp_k.round() as i64),
        &[],
        &[],
        &mut avoid,
    )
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
            pressure_bar: 1.0,
            wavelength_nm: None,
            light_mode: None,
            ids: vec![],
            medium_hints: vec![],
        });
        assert_eq!(rec.solvent, "neat");
        assert!(rec.avoid_solvents.contains(&"dcm".to_string()));
    }

    #[test]
    fn organic_azide_avoids_dcm_and_ccl4() {
        let az = parse_smiles("[N-]=[N+]=NCC(O)CCOc1cccc(CN2CCCCC2)c1", "org_az").expect("azide");
        let rec = recommend_optimal_solvent_core(&SolventRecRequest {
            titles: vec!["有机叠氮".into()],
            graphs: vec![az],
            temp_k: 298.15,
            pressure_bar: 1.0,
            wavelength_nm: None,
            light_mode: None,
            ids: vec![],
            medium_hints: vec![],
        });
        assert_ne!(rec.solvent, "dcm", "organic azide must never recommend DCM");
        assert_ne!(rec.solvent, "ccl4", "organic azide must never recommend CCl4");
        assert!(rec.avoid_solvents.contains(&"dcm".to_string()));
    }

    #[test]
    fn azulene_cyclopropenylium_avoids_toluene() {
        let az = parse_smiles("c1ccc2cccc2cc1", "az").expect("az");
        let cp = parse_smiles("C1=C[CH+]1", "cp").expect("cp");
        let rec = recommend_optimal_solvent_core(&SolventRecRequest {
            titles: vec!["薁".into(), "环丙-2-烯-1-基阳离子".into()],
            graphs: vec![az, cp],
            temp_k: 298.15,
            pressure_bar: 1.0,
            wavelength_nm: None,
            light_mode: None,
            ids: vec![],
            medium_hints: vec![],
        });
        assert_ne!(rec.solvent, "toluene", "must not recommend toluene for bare carbocation");
        assert_ne!(rec.solvent, "hexane", "must not recommend hexane for bare carbocation");
        assert!(rec.avoid_solvents.contains(&"toluene".to_string()));
    }
}
