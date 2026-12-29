//! Pure-Rust inorganic equilibrium solver (NASA9 GEM + aqueous speciation/redox/Ksp + T/P sweep).
//! Shared by Desktop (SQLite `InorganicDataProvider`) & Web/WASM (`BuiltinInorganicProvider`).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use super::{
    is_water_unstable_product, parse_formula_elements, solve_gem_lp_simplex,
    synthesize_inorganic_smiles, R_KJ_MOL_K,
};

const FARADAY_KJ_V_MOL: f64 = 96.485332;

/// Row shape returned by an `InorganicDataProvider` for NASA9 thermodynamic species.
#[derive(Debug, Clone)]
pub struct Nasa9SpeciesRow {
    pub cea_name: String,
    pub formula_ascii: String,
    pub phase: String,
    pub hf_298_kj: Option<f64>,
    pub s_298_j: Option<f64>,
    pub t_min_k: Option<f64>,
    pub t_max_k: Option<f64>,
    pub nasa9_json: String,
}

/// Platform-agnostic lookup boundary for inorganic equilibrium data (SQLite on Desktop, builtin on Web/WASM).
pub trait InorganicDataProvider {
    fn has_nasa9_db(&self) -> bool {
        false
    }
    fn query_nasa9_species(&self) -> Result<Vec<Nasa9SpeciesRow>, String> {
        Ok(Vec::new())
    }
    fn query_metal_e0(&self, _metal: &str) -> Option<(f64, u8)> {
        None
    }
    fn query_ksp(&self, _salt_hill: &str) -> Option<(f64, String)> {
        None
    }
    fn query_substance_meta(&self, _hill: &str) -> Option<(String, String, String)> {
        None
    }
}

/// Zero-dependency builtin provider used on Web/WASM and when Desktop has no SQLite DB mounted.
pub struct BuiltinInorganicProvider;
impl InorganicDataProvider for BuiltinInorganicProvider {}


#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct InorganicReactantInput {
    pub formula: String,
    #[serde(default)]
    pub smiles: String,
    #[serde(default = "default_one")]
    pub moles: f64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub is_excess: bool,
}

fn default_one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct InorganicEquilibriumRequest {
    pub reactants: Vec<InorganicReactantInput>,
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_solvent")]
    pub solvent: String,
    #[serde(default)]
    pub pressure_bar: Option<f64>,
}

fn default_temp_k() -> f64 {
    298.15
}

fn default_solvent() -> String {
    "neat".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicProductOutput {
    pub formula: String,
    pub display_formula: String,
    pub smiles: String,
    pub name_zh: String,
    pub phase: String,
    pub moles: f64,
    pub delta_gf_kj: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicSubReaction {
    pub equation_text: String,
    pub reactant_formulas: Vec<String>,
    pub reactant_coeffs: Vec<f64>,
    pub products: Vec<InorganicProductOutput>,
    pub delta_g_kj: f64,
    pub delta_h_kj: f64,
    pub has_gas_product: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicEquilibriumResult {
    pub mode: String,
    pub reacted: bool,
    pub delta_g_kj: f64,
    pub delta_h_kj: f64,
    pub temp_k: f64,
    pub summary_zh: String,
    pub equation_text: String,
    pub products: Vec<InorganicProductOutput>,
    pub diagnostics: Vec<String>,
    #[serde(default)]
    pub sub_reactions: Vec<InorganicSubReaction>,
    #[serde(default)]
    pub spectator_formulas: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicSweepRequest {
    pub reactants: Vec<InorganicReactantInput>,
    #[serde(default = "default_sweep_min")]
    pub t_min_k: f64,
    #[serde(default = "default_sweep_max")]
    pub t_max_k: f64,
    #[serde(default = "default_sweep_steps")]
    pub steps: usize,
    #[serde(default)]
    pub pressure_bar: Option<f64>,
    #[serde(default = "default_solvent")]
    pub solvent: String,
}

fn default_sweep_min() -> f64 {
    298.15
}

fn default_sweep_max() -> f64 {
    1500.0
}

fn default_sweep_steps() -> usize {
    21
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicSweepSpeciesPoint {
    pub formula: String,
    pub display_formula: String,
    pub name_zh: String,
    pub phase: String,
    pub moles: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicSweepPoint {
    pub temp_k: f64,
    pub delta_g_kj: f64,
    pub delta_h_kj: f64,
    pub gas_moles: f64,
    pub reacted: bool,
    pub species: Vec<InorganicSweepSpeciesPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InorganicSweepResult {
    pub mode: String,
    pub pressure_bar: f64,
    pub transition_temp_k: Option<f64>,
    pub species_keys: Vec<String>,
    pub points: Vec<InorganicSweepPoint>,
    pub summary_zh: String,
}

#[derive(Debug, Clone, Deserialize)]
struct Nasa9Interval {
    t_low: f64,
    t_high: f64,
    coeffs: Vec<f64>,
}

#[derive(Debug, Clone)]
struct CeaSpecies {
    formula_ascii: String,
    phase: String,
    elements: BTreeMap<String, f64>,
    h_kj: f64,
    g_kj: f64,
}

/// 解析化学式（支持括号如 `Ca(OH)2`, `Al2(SO4)3`）为元素计量 map。
/// 自动跳过含 `+` / `-` / `e-` 的等离子态离子。

pub fn canonical_hill_formula(elems: &BTreeMap<String, f64>) -> String {
    let mut out = String::new();
    let push_el = |buf: &mut String, sym: &str, cnt: f64| {
        buf.push_str(sym);
        let r = cnt.round();
        if (cnt - r).abs() < 1e-6 {
            let n = r as i64;
            if n > 1 {
                buf.push_str(&n.to_string());
            }
        } else {
            buf.push_str(&format!("{cnt:.2}"));
        }
    };
    if let Some(&c) = elems.get("C") {
        push_el(&mut out, "C", c);
        if let Some(&h) = elems.get("H") {
            push_el(&mut out, "H", h);
        }
        for (k, &v) in elems {
            if k != "C" && k != "H" {
                push_el(&mut out, k, v);
            }
        }
    } else {
        for (k, &v) in elems {
            push_el(&mut out, k, v);
        }
    }
    out
}

/// 使用 NASA Glenn 9 系数多项式精确计算指定温度 T(K) 下的 `(H(T) kJ/mol, S(T) J/(mol·K), G(T) kJ/mol)`

pub fn eval_nasa9_thermo(
    nasa9_json: &str,
    hf_298_kj: Option<f64>,
    s_298_j: Option<f64>,
    t_k: f64,
) -> Option<(f64, f64, f64)> {
    let t = t_k.clamp(50.0, 9999.0);
    let intervals: Vec<Nasa9Interval> = serde_json::from_str(nasa9_json).unwrap_or_default();
    if !intervals.is_empty() {
        let chosen = intervals
            .iter()
            .find(|seg| t >= seg.t_low - 1e-3 && t <= seg.t_high + 1e-3)
            .or_else(|| {
                intervals.iter().min_by(|a, b| {
                    let da = if t < a.t_low { a.t_low - t } else { t - a.t_high };
                    let db = if t < b.t_low { b.t_low - t } else { t - b.t_high };
                    da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
                })
            });
        if let Some(seg) = chosen {
            // 若偏离有效区间超过 250 K，避免高温液相区间倒推到常温出错
            let dist = if t < seg.t_low {
                seg.t_low - t
            } else if t > seg.t_high {
                t - seg.t_high
            } else {
                0.0
            };
            if dist <= 250.0 && seg.coeffs.len() == 9 {
                let c = &seg.coeffs;
                let (a1, a2, a3, a4, a5, a6, a7, b1, b2) =
                    (c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8]);
                let ln_t = t.ln();
                let t2 = t * t;
                let t3 = t2 * t;
                let t4 = t3 * t;
                let h_rt = -a1 / t2 + a2 * ln_t / t + a3 + a4 * t / 2.0
                    + a5 * t2 / 3.0
                    + a6 * t3 / 4.0
                    + a7 * t4 / 5.0
                    + b1 / t;
                let s_r = -a1 / (2.0 * t2) - a2 / t + a3 * ln_t
                    + a4 * t
                    + a5 * t2 / 2.0
                    + a6 * t3 / 3.0
                    + a7 * t4 / 4.0
                    + b2;
                let h = h_rt * R_KJ_MOL_K * t;
                let s_j = s_r * R_KJ_MOL_K * 1000.0;
                let g = h - t * (s_j / 1000.0);
                if h.is_finite() && g.is_finite() {
                    return Some((h, s_j, g));
                }
            }
        }
    }
    if let Some(hf) = hf_298_kj {
        let s = s_298_j.unwrap_or(40.0);
        let g = hf - t * (s / 1000.0);
        return Some((hf, s, g));
    }
    None
}

/// 对线性约束 `A * x = b` 做行简化剔除线性相关元素约束行，确保行满秩且 b ≥ 0

fn lookup_builtin_inorganic_meta(hill: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match hill {
        "CaO" => Some(("CaO", "[Ca+2].[O-2]", "氧化钙")),
        "CO2" => Some(("CO2", "O=C=O", "二氧化碳")),
        "CO" => Some(("CO", "[C-]#[O+]", "一氧化碳")),
        "CCaO3" => Some(("CaCO3", "[Ca+2].[O-]C(=O)[O-]", "碳酸钙")),
        "CMgO3" => Some(("MgCO3", "[Mg+2].[O-]C(=O)[O-]", "碳酸镁")),
        "MgO" => Some(("MgO", "[Mg+2].[O-2]", "氧化镁")),
        "H3N" => Some(("NH3", "N", "氨气")),
        "ClH" => Some(("HCl", "Cl", "氯化氢")),
        "BrH" => Some(("HBr", "Br", "溴化氢")),
        "HI" => Some(("HI", "I", "碘化氢")),
        "ClH4N" => Some(("NH4Cl", "[NH4+].[Cl-]", "氯化铵")),
        "H2O" => Some(("H2O", "O", "水")),
        "H2" => Some(("H2", "[H][H]", "氢气")),
        "O2" => Some(("O2", "O=O", "氧气")),
        "N2" => Some(("N2", "N#N", "氮气")),
        "O2S" => Some(("SO2", "O=S=O", "二氧化硫")),
        "O3S" => Some(("SO3", "O=S(=O)=O", "三氧化硫")),
        "H2S" => Some(("H2S", "S", "硫化氢")),
        "NO" => Some(("NO", "[N]=O", "一氧化氮")),
        "NO2" => Some(("NO2", "[O-][N+]=O", "二氧化氮")),
        "N2O" => Some(("N2O", "[N-]=[N+]=O", "一氧化二氮")),
        "ClNa" => Some(("NaCl", "[Na+].[Cl-]", "氯化钠")),
        "ClK" => Some(("KCl", "[K+].[Cl-]", "氯化钾")),
        "AgCl" => Some(("AgCl", "[Ag]Cl", "氯化银")),
        "AgBr" => Some(("AgBr", "[Ag]Br", "溴化银")),
        "AgI" => Some(("AgI", "[Ag]I", "碘化银")),
        "BaO4S" => Some(("BaSO4", "[Ba+2].[O-]S(=O)(=O)[O-]", "硫酸钡")),
        "AgNO3" => Some(("AgNO3", "[Ag+].[O-][N+](=O)[O-]", "硝酸银")),
        "NaNO3" => Some(("NaNO3", "[Na+].[O-][N+](=O)[O-]", "硝酸钠")),
        "NNaO3" => Some(("NaNO3", "[Na+].[O-][N+](=O)[O-]", "硝酸钠")),
        "Fe" => Some(("Fe", "[Fe]", "铁单质")),
        "Cu" => Some(("Cu", "[Cu]", "铜单质")),
        "Zn" => Some(("Zn", "[Zn]", "锌单质")),
        "Ag" => Some(("Ag", "[Ag]", "银单质")),
        "Al" => Some(("Al", "[Al]", "铝单质")),
        "C" => Some(("C", "[C]", "碳（石墨）")),
        "FeO4S" => Some(("FeSO4", "[Fe+2].[O-]S(=O)(=O)[O-]", "硫酸亚铁")),
        "CuO4S" => Some(("CuSO4", "[Cu+2].[O-]S(=O)(=O)[O-]", "硫酸铜")),
        "O4SZn" => Some(("ZnSO4", "[Zn+2].[O-]S(=O)(=O)[O-]", "硫酸锌")),
        "Fe2O3" => Some(("Fe2O3", "O=[Fe]O[Fe]=O", "氧化铁")),
        "Fe3O4" => Some(("Fe3O4", "[Fe+2].[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[O-2]", "四氧化三铁")),
        "CuO" => Some(("CuO", "[Cu]=O", "氧化铜")),
        "Cu2O" => Some(("Cu2O", "[Cu]O[Cu]", "氧化亚铜")),
        "CuN2O6" => Some(("Cu(NO3)2", "[Cu+2].[O-][N+](=O)[O-].[O-][N+](=O)[O-]", "硝酸铜")),
        "Cl2Zn" => Some(("ZnCl2", "Cl[Zn]Cl", "氯化锌")),
        "Cl2Fe" => Some(("FeCl2", "Cl[Fe]Cl", "氯化亚铁")),
        "Cl3Fe" => Some(("FeCl3", "Cl[Fe](Cl)Cl", "氯化铁")),
        "Cl2Mg" => Some(("MgCl2", "[Mg+2].[Cl-].[Cl-]", "氯化镁")),
        "Cl2Ca" => Some(("CaCl2", "[Ca+2].[Cl-].[Cl-]", "氯化钙")),
        "H2O4S" => Some(("H2SO4", "OS(=O)(=O)O", "硫酸")),
        "HNO3" => Some(("HNO3", "O[N+](=O)[O-]", "硝酸")),
        "H3O4P" => Some(("H3PO4", "OP(=O)(O)O", "磷酸")),
        "AsH3O4" => Some(("H3AsO4", "O[As](=O)(O)O", "砷酸")),
        "P4S3" => Some(("P4S3", "", "三硫化四磷")),
        "N2O4" => Some(("N2O4", "[O-][N+](=O)[N+](=O)[O-]", "四氧化二氮")),
        "CuH2O2" => Some(("Cu(OH)2", "[Cu+2].[OH-].[OH-]", "氢氧化铜")),
        "FeH3O3" => Some(("Fe(OH)3", "O[Fe](O)O", "氢氧化铁")),
        "I2Pb" => Some(("PbI2", "[Pb+2].[I-].[I-]", "碘化铅(II)")),
        "Cl2Pb" => Some(("PbCl2", "[Pb+2].[Cl-].[Cl-]", "氯化铅(II)")),
        "SZn" => Some(("ZnS", "[Zn+2].[S-2]", "硫化锌")),
        "CuS" => Some(("CuS", "[Cu+2].[S-2]", "硫化铜")),
        "Ag2S" => Some(("Ag2S", "[Ag+].[Ag+].[S-2]", "硫化银")),
        "CKNS" => Some(("KSCN", "[K+].[S-]C#N", "硫氰酸钾")),
        "CNNaS" => Some(("NaSCN", "[Na+].[S-]C#N", "硫氰酸钠")),
        "CHNS" => Some(("HSCN", "SC#N", "硫氰酸")),
        "HKO4S" => Some(("KHSO4", "[K+].OS(=O)(=O)[O-]", "硫酸氢钾")),
        "HNaO4S" => Some(("NaHSO4", "[Na+].OS(=O)(=O)[O-]", "硫酸氢钠")),
        "COS" => Some(("COS", "O=C=S", "羰基硫")),
        "Br2" => Some(("Br2", "BrBr", "溴单质")),
        "Cl2" => Some(("Cl2", "ClCl", "氯单质")),
        "I2" => Some(("I2", "II", "碘单质")),
        "F2" => Some(("F2", "FF", "氟单质")),
        "BrNa" | "NaBr" => Some(("NaBr", "[Na+].[Br-]", "溴化钠")),
        "BrK" | "KBr" => Some(("KBr", "[K+].[Br-]", "溴化钾")),
        "BrLi" | "LiBr" => Some(("LiBr", "[Li+].[Br-]", "溴化锂")),
        "ClLi" | "LiCl" => Some(("LiCl", "[Li+].[Cl-]", "氯化锂")),
        "INa" | "NaI" => Some(("NaI", "[Na+].[I-]", "碘化钠")),
        "IK" | "KI" => Some(("KI", "[K+].[I-]", "碘化钾")),
        "ILi" | "LiI" => Some(("LiI", "[Li+].[I-]", "碘化锂")),
        "N3Na" | "NaN3" => Some(("NaN3", "[Na+].[N-]=[N+]=[N-]", "叠氮化钠")),
        "KN3" => Some(("KN3", "[K+].[N-]=[N+]=[N-]", "叠氮化钾")),
        "LiN3" => Some(("LiN3", "[Li+].[N-]=[N+]=[N-]", "叠氮化锂")),
        "BrN3" => Some(("BrN3", "BrN=[N+]=[N-]", "溴化叠氮")),
        "ClN3" => Some(("ClN3", "ClN=[N+]=[N-]", "氯化叠氮")),
        "IN3" => Some(("IN3", "IN=[N+]=[N-]", "碘化叠氮")),
        _ => None,
    }
}

#[derive(Debug, Clone, Deserialize)]
struct ThermoSupplementFile {
    crystal_water_increment: CrystalWaterIncrement,
    species: Vec<ThermoSupplementSpecies>,
    aqueous_ions: Vec<ThermoAqueousIon>,
}

#[derive(Debug, Clone, Deserialize)]
struct CrystalWaterIncrement {
    hf_298_kj: f64,
    s_298_j: f64,
    cp_298_j: f64,
    #[allow(dead_code)]
    gf_298_kj: f64,
}

#[derive(Debug, Clone, Deserialize)]
struct ThermoSupplementSpecies {
    hill: String,
    #[serde(default)]
    aliases: Vec<String>,
    phase: String,
    gf_298_kj: f64,
    hf_298_kj: f64,
    s_298_j: f64,
    cp_298_j: f64,
    #[serde(default)]
    ambient_candidate: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct ThermoAqueousIon {
    #[allow(dead_code)]
    formula: String,
    elements: HashMap<String, f64>,
    charge: i32,
    hf_298_kj: f64,
    s_298_j: f64,
    #[allow(dead_code)]
    gf_298_kj: f64,
}

struct ThermoSupplementDb {
    by_formula: HashMap<String, ThermoSupplementSpecies>,
    ambient_species: Vec<(String, String)>,
    aqueous_ions: Vec<ThermoAqueousIon>,
    crystal_water: CrystalWaterIncrement,
}

fn thermo_supplement_db() -> &'static ThermoSupplementDb {
    static DB: OnceLock<ThermoSupplementDb> = OnceLock::new();
    DB.get_or_init(|| {
        let raw = include_str!("../../../../public/data/kb/thermo_supplement.json");
        let parsed: ThermoSupplementFile = serde_json::from_str(raw).unwrap_or(ThermoSupplementFile {
            crystal_water_increment: CrystalWaterIncrement {
                hf_298_kj: -292.0,
                s_298_j: 42.0,
                cp_298_j: 40.0,
                gf_298_kj: -242.0,
            },
            species: Vec::new(),
            aqueous_ions: Vec::new(),
        });
        let mut by_formula = HashMap::new();
        let mut ambient_species = Vec::new();
        for sp in parsed.species {
            if sp.ambient_candidate {
                ambient_species.push((sp.hill.clone(), sp.phase.clone()));
            }
            for alias in &sp.aliases {
                by_formula.insert(alias.clone(), sp.clone());
            }
            by_formula.insert(sp.hill.clone(), sp);
        }
        ThermoSupplementDb {
            by_formula,
            ambient_species,
            aqueous_ions: parsed.aqueous_ions,
            crystal_water: parsed.crystal_water_increment,
        }
    })
}

/// 从外部数据文件 public/data/kb/thermo_supplement.json 查询标准 ΔGf°(298) / ΔHf°(298) (kJ/mol)
fn fallback_standard_thermo_kj(hill: &str) -> Option<(f64, f64)> {
    let sp = thermo_supplement_db().by_formula.get(hill)?;
    Some((sp.gf_298_kj, sp.hf_298_kj))
}

/// 从外部数据文件 public/data/kb/thermo_supplement.json 查询第三定律参数 (ΔHf°(298), S°(298), Cp(298))
fn fallback_third_law_thermo(hill: &str) -> Option<(f64, f64, f64)> {
    let sp = thermo_supplement_db().by_formula.get(hill)?;
    Some((sp.hf_298_kj, sp.s_298_j, sp.cp_298_j))
}

fn format_hill_from_map(elems: &BTreeMap<String, f64>) -> String {
    let mut keys: Vec<&String> = elems
        .iter()
        .filter(|(_, v)| **v > 1e-6)
        .map(|(k, _)| k)
        .collect();
    let has_c = keys.iter().any(|k| k.as_str() == "C");
    keys.sort_by(|a, b| {
        if has_c {
            let rank = |s: &str| match s {
                "C" => 0,
                "H" => 1,
                _ => 2,
            };
            rank(a).cmp(&rank(b)).then_with(|| a.cmp(b))
        } else {
            a.cmp(b)
        }
    });
    let mut out = String::new();
    for k in keys {
        let cnt = elems[k].round() as i64;
        if cnt <= 0 {
            continue;
        }
        out.push_str(k);
        if cnt > 1 {
            out.push_str(&cnt.to_string());
        }
    }
    out
}

/// 通用无机盐/水合物第三定律热力学估算器（无硬编码单化合物）：
/// 1) 结晶水剥离：若剥离 n·H2O (n = 1..24) 后无水核命中 NASA9 或补充数据表，按 Glasser-Jenkins 结晶水增量累加；
/// 2) 离子加和分解：若无水盐仍未命中，按 NBS/Wagman 水相离子表搜索满足元素守恒与电中性的阳/阴离子组合估算第三定律 (H(T), G_abs(T))。
fn estimate_inorganic_third_law_thermo(
    elems: &BTreeMap<String, f64>,
    candidates: &[CeaSpecies],
    temp_k: f64,
) -> Option<(f64, f64)> {
    let db = thermo_supplement_db();
    let h_cnt = elems.get("H").copied().unwrap_or(0.0);
    let o_cnt = elems.get("O").copied().unwrap_or(0.0);
    let max_waters = ((h_cnt / 2.0).floor().min(o_cnt.floor()) as i32).min(24);

    // 1) 优先尝试剥离结晶水 n·H2O 并查询无水核
    for n_w in 1..=max_waters {
        let mut core = elems.clone();
        let nh = h_cnt - 2.0 * (n_w as f64);
        let no = o_cnt - (n_w as f64);
        if nh < -1e-6 || no < -1e-6 {
            continue;
        }
        if nh <= 1e-6 {
            core.remove("H");
        } else {
            core.insert("H".to_string(), nh);
        }
        if no <= 1e-6 {
            core.remove("O");
        } else {
            core.insert("O".to_string(), no);
        }
        if core.is_empty() {
            continue;
        }
        let core_hill = format_hill_from_map(&core);
        let (wh, wg) = eval_third_law_approx(
            db.crystal_water.hf_298_kj,
            db.crystal_water.s_298_j,
            db.crystal_water.cp_298_j,
            temp_k,
        );
        if let Some(sp) = candidates
            .iter()
            .filter(|c| c.formula_ascii == core_hill)
            .min_by(|a, b| a.g_kj.partial_cmp(&b.g_kj).unwrap_or(std::cmp::Ordering::Equal))
        {
            return Some((sp.h_kj + wh * (n_w as f64), sp.g_kj + wg * (n_w as f64)));
        }
        if let Some((hf, s298, cp)) = fallback_third_law_thermo(&core_hill) {
            let (ch, cg) = eval_third_law_approx(hf, s298, cp, temp_k);
            return Some((ch + wh * (n_w as f64), cg + wg * (n_w as f64)));
        }
    }

    // 2) 通用阳离子 + 阴离子电中性加和估算（支持单盐、复盐、氢氧化物及水合盐）
    for n_w in 0..=max_waters {
        let mut core = elems.clone();
        if n_w > 0 {
            let nh = h_cnt - 2.0 * (n_w as f64);
            let no = o_cnt - (n_w as f64);
            if nh < -1e-6 || no < -1e-6 {
                continue;
            }
            if nh <= 1e-6 {
                core.remove("H");
            } else {
                core.insert("H".to_string(), nh);
            }
            if no <= 1e-6 {
                core.remove("O");
            } else {
                core.insert("O".to_string(), no);
            }
        }
        if core.is_empty() {
            continue;
        }
        let cations: Vec<&ThermoAqueousIon> = db
            .aqueous_ions
            .iter()
            .filter(|ion| {
                ion.charge > 0
                    && ion.elements.iter().all(|(el, cnt)| core.get(el).copied().unwrap_or(0.0) + 1e-6 >= *cnt)
            })
            .collect();
        let anions: Vec<&ThermoAqueousIon> = db
            .aqueous_ions
            .iter()
            .filter(|ion| {
                ion.charge < 0
                    && ion.elements.iter().all(|(el, cnt)| core.get(el).copied().unwrap_or(0.0) + 1e-6 >= *cnt)
            })
            .collect();
        if cations.is_empty() || anions.is_empty() {
            continue;
        }
        // 贪心扣减唯一金属阳离子与特征含氧酸根/卤离子
        let mut rem = core.clone();
        let mut total_charge: i32 = 0;
        let mut hf_sum = 0.0;
        let mut s_sum = 0.0;
        let mut matched_ions = 0usize;

        for cat in &cations {
            if cat.elements.len() == 1 && !cat.elements.contains_key("H") {
                let Some((el, _)) = cat.elements.iter().next() else {
                    continue;
                };
                let cnt = rem.get(el).copied().unwrap_or(0.0).round() as i32;
                if cnt > 0 {
                    rem.remove(el);
                    total_charge += cat.charge * cnt;
                    hf_sum += cat.hf_298_kj * (cnt as f64);
                    s_sum += cat.s_298_j * (cnt as f64);
                    matched_ions += 1;
                }
            }
        }
        if total_charge <= 0 {
            continue;
        }
        // 匹配阴离子（优先多原子含氧酸根，如 SO4 2- / CO3 2- / NO3- / PO4 3- / OH-）
        let mut sorted_anions = anions.clone();
        sorted_anions.sort_by(|a, b| b.elements.len().cmp(&a.elements.len()));
        for an in sorted_anions {
            let max_times = an
                .elements
                .iter()
                .map(|(el, c)| (rem.get(el).copied().unwrap_or(0.0) / *c).floor() as i32)
                .min()
                .unwrap_or(0);
            let need = total_charge / (-an.charge);
            let take = max_times.min(need);
            if take > 0 {
                for (el, c) in &an.elements {
                    let next_v = rem.get(el).copied().unwrap_or(0.0) - *c * (take as f64);
                    if next_v <= 1e-6 {
                        rem.remove(el);
                    } else {
                        rem.insert(el.clone(), next_v);
                    }
                }
                total_charge += an.charge * take;
                hf_sum += an.hf_298_kj * (take as f64);
                s_sum += an.s_298_j * (take as f64);
                matched_ions += 1;
            }
        }
        if total_charge == 0 && rem.is_empty() && matched_ions >= 2 {
            // 固相近似热容按每重原子 ~25 J/(mol·K) 估算（Dulong-Petit / Neumann-Kopp 定律）
            let atom_total: f64 = core.values().sum();
            let cp_est = (atom_total * 24.0).clamp(40.0, 450.0);
            let s_pos = s_sum.max(atom_total * 18.0);
            let (mut h_t, mut g_t) = eval_third_law_approx(hf_sum, s_pos, cp_est, temp_k);
            if n_w > 0 {
                let (wh, wg) = eval_third_law_approx(
                    db.crystal_water.hf_298_kj,
                    db.crystal_water.s_298_j,
                    db.crystal_water.cp_298_j,
                    temp_k,
                );
                h_t += wh * (n_w as f64);
                g_t += wg * (n_w as f64);
            }
            return Some((h_t, g_t));
        }
    }

    // 3) 通用共价无机分子 Pauling 电负性键能加和估算（覆盖 P4S3/P4S7/Sb2S3/Si3N4 等表外共价分子）
    if elems.len() >= 2 {
        let pauling_en = |el: &str| -> Option<f64> {
            match el {
                "H" => Some(2.20),
                "B" => Some(2.04),
                "C" => Some(2.55),
                "N" => Some(3.04),
                "O" => Some(3.44),
                "F" => Some(3.98),
                "Si" => Some(1.90),
                "P" => Some(2.19),
                "S" => Some(2.58),
                "Cl" => Some(3.16),
                "As" => Some(2.18),
                "Se" => Some(2.55),
                "Br" => Some(2.96),
                "Sb" => Some(2.05),
                "Te" => Some(2.10),
                "I" => Some(2.66),
                _ => None,
            }
        };
        let mut pairs: Vec<(f64, f64)> = Vec::new();
        let mut all_covalent = true;
        for (el, &cnt) in elems {
            if let Some(en) = pauling_en(el) {
                pairs.push((en, cnt));
            } else {
                all_covalent = false;
                break;
            }
        }
        if all_covalent && pairs.len() >= 2 {
            let min_en = pairs.iter().map(|(e, _)| *e).fold(f64::INFINITY, f64::min);
            let max_en = pairs.iter().map(|(e, _)| *e).fold(f64::NEG_INFINITY, f64::max);
            let delta_en = (max_en - min_en).abs();
            let atom_total: f64 = elems.values().sum();
            // 异核键数目按较高电负性原子的近似键数估计，每异核键稳定性贡献 ~ -96.5 * (Δχ)^2 kJ/mol
            let high_en_atoms: f64 = pairs
                .iter()
                .filter(|(e, _)| (*e - max_en).abs() < 0.25)
                .map(|(_, c)| *c)
                .sum();
            let est_bonds = (high_en_atoms * 2.0).min(atom_total * 1.5);
            let hf_est = (-96.5 * est_bonds * delta_en * delta_en).clamp(-3000.0, 200.0);
            let s_est = (atom_total * 28.0).clamp(50.0, 500.0);
            let cp_est = (atom_total * 24.0).clamp(40.0, 450.0);
            return Some(eval_third_law_approx(hf_est, s_est, cp_est, temp_k));
        }
    }

    None
}

/// 按第三定律绝对基准近似计算 H(T) 与 G_abs(T) = H(T) - T·S(T) (kJ/mol)，与 eval_nasa9_thermo 完全同尺度
fn eval_third_law_approx(hf_298: f64, s298_j: f64, cp_j: f64, temp_k: f64) -> (f64, f64) {
    let t = temp_k.clamp(0.0, 9999.0);
    let cp_kj = cp_j / 1000.0;
    let s298_kj = s298_j / 1000.0;
    let h_t = hf_298 + cp_kj * (t - 298.15);
    if t <= 1e-3 {
        return (h_t, h_t);
    }
    let s_t = (s298_kj + cp_kj * (t / 298.15).ln()).max(0.0);
    let g_t = h_t - t * s_t;
    (h_t, g_t)
}

/// 卤素单质 (Cl2/Br2/I2) + 碱金属叠氮盐 (NaN3/KN3/LiN3)：
/// 室温稀释介质中生成极易爆卤化叠氮 XN3 + MX↓（Hassner 反应），
/// 热力学终点为自发爆炸分解 X2 + 2 MN3 -> 2 MX(s) + 3 N2(g)（规避 NASA CEA 缺固态 NaN3 导致 ΔrG=+0.0 的失真）。
fn try_solve_halogen_azide_redox(
    provider: &dyn InorganicDataProvider,
    reactant_elems: &[(String, BTreeMap<String, f64>, f64)],
    temp_k: f64,
) -> Option<InorganicEquilibriumResult> {
    let hal_sym = reactant_elems.iter().find_map(|(h, _, _)| match h.as_str() {
        "Br2" => Some("Br"),
        "Cl2" => Some("Cl"),
        "I2" => Some("I"),
        _ => None,
    })?;
    let metal_sym = reactant_elems.iter().find_map(|(h, _, _)| match h.as_str() {
        "N3Na" | "NaN3" => Some("Na"),
        "KN3" => Some("K"),
        "LiN3" => Some("Li"),
        _ => None,
    })?;

    let salt_hill = match (hal_sym, metal_sym) {
        ("Br", "Na") => "BrNa",
        ("Br", "K") => "BrK",
        ("Br", "Li") => "BrLi",
        ("Cl", "Na") => "ClNa",
        ("Cl", "K") => "ClK",
        ("Cl", "Li") => "ClLi",
        ("I", "Na") => "INa",
        ("I", "K") => "IK",
        ("I", "Li") => "ILi",
        _ => return None,
    };
    let azide_hill = if metal_sym == "Na" {
        "N3Na"
    } else if metal_sym == "K" {
        "KN3"
    } else {
        "LiN3"
    };
    let x2_hill = format!("{hal_sym}2");

    let (gf_x2, hf_x2) = match hal_sym {
        "Br" => (0.0, 0.0),
        "Cl" => (0.0, 0.0),
        "I" => (0.0, 0.0),
        _ => (0.0, 0.0),
    };
    let (gf_mn3, hf_mn3) = fallback_standard_thermo_kj(azide_hill)?;
    let (gf_mx, hf_mx) = fallback_standard_thermo_kj(salt_hill)?;
    let t_factor = temp_k / 298.15;
    // ΔrH° = 2 ΔHf(MX) - 2 ΔHf(MN3) - ΔHf(X2); scale T*ΔS contribution mildly for 2 MN3(s) -> 2 MX(s) + 3 N2(g)
    let dh_298 = 2.0 * hf_mx - 2.0 * hf_mn3 - hf_x2;
    let dg_298 = 2.0 * gf_mx - 2.0 * gf_mn3 - gf_x2;
    let ds_298 = (dh_298 - dg_298) / 298.15;
    let dg_kj = ((dh_298 - temp_k * ds_298 * t_factor.min(1.5).max(0.5)) * 10.0).round() / 10.0;
    let dh_kj = (dh_298 * 10.0).round() / 10.0;

    let (df_salt, smi_salt, zh_salt) = enrich_species_meta(provider, salt_hill, "solid");
    let (df_n2, smi_n2, zh_n2) = enrich_species_meta(provider, "N2", "gas");
    let (df_az, _, _) = enrich_species_meta(provider, azide_hill, "solid");
    let (df_x2, _, _) = enrich_species_meta(provider, &x2_hill, "liquid");
    let xn3_disp = format!("{hal_sym}N₃");

    Some(InorganicEquilibriumResult {
        mode: "redox_thermodynamic".to_string(),
        reacted: true,
        delta_g_kj: dg_kj,
        delta_h_kj: dh_kj,
        temp_k,
        summary_zh: format!(
            "非水稀释介质中先生成极易爆 {xn3_disp}（{xn3_disp} + {df_salt}↓，Hassner 反应）；无捕获剂或受热/浓缩时自发爆炸分解为 2 {df_salt} + 3 N₂↑（ΔrG° ≈ {dg_kj:+.1} kJ/mol，严禁分离纯 {xn3_disp}）"
        ),
        equation_text: format!("{df_x2} + 2 {df_az} -> 2 {df_salt}(s) + 3 N₂(g)"),
        products: vec![
            InorganicProductOutput {
                formula: salt_hill.to_string(),
                display_formula: df_salt,
                smiles: smi_salt,
                name_zh: zh_salt,
                phase: "solid".to_string(),
                moles: 2.0,
                delta_gf_kj: gf_mx,
            },
            InorganicProductOutput {
                formula: "N2".to_string(),
                display_formula: df_n2,
                smiles: smi_n2,
                name_zh: zh_n2,
                phase: "gas".to_string(),
                moles: 3.0,
                delta_gf_kj: 0.0,
            },
        ],
        diagnostics: vec![
            format!("卤素–叠氮氧化还原与 Hassner 爆炸分解热力学解（ΔrG° ≈ {dg_kj:+.1} kJ/mol，基于 298 K 标准 ΔGf° 基线）"),
            format!("高危爆炸警告：反应中间体 {xn3_disp} 极度敏感易爆"),
        ],
        ..Default::default()
    })
}

fn enrich_species_meta(
    provider: &dyn InorganicDataProvider,
    hill: &str,
    default_phase: &str,
) -> (String, String, String) {
    if let Some((disp, smi, name_zh)) = lookup_builtin_inorganic_meta(hill) {
        return (disp.to_string(), smi.to_string(), name_zh.to_string());
    }
    if let Some((name_zh, smiles, _)) = provider.query_substance_meta(hill) {
        let title = if name_zh.trim().is_empty() {
            hill.to_string()
        } else {
            name_zh
        };
        return (hill.to_string(), smiles, title);
    }
    if let Some(synth_smi) = synthesize_inorganic_smiles(hill) {
        return (hill.to_string(), synth_smi, format!("{hill} ({default_phase})"));
    }
    (
        hill.to_string(),
        String::new(),
        format!("{hill} ({default_phase})"),
    )
}

/// 生成干净可配平的小整数/清晰系数缩放因子
fn nice_stoich_scale(vals: &[f64]) -> f64 {
    let positives: Vec<f64> = vals.iter().copied().filter(|&v| v > 1e-6).collect();
    if positives.is_empty() {
        return 1.0;
    }
    for mult in 1..=6 {
        let f = mult as f64;
        if positives
            .iter()
            .all(|v| (v * f - (v * f).round()).abs() < 2e-3)
        {
            return f;
        }
    }
    1.0
}

#[derive(Debug, Clone)]
struct ParsedIonSpecies {
    cation: Option<(String, u8)>, // (sym, charge)
    anion: Option<(String, u8)>,  // (sym, charge)
    metal: Option<String>,
    is_acid: bool,
    acid_anion: Option<(String, u8)>,
    is_base: bool,
}

fn classify_aqueous_species(hill: &str) -> Option<ParsedIonSpecies> {
    let mut sp = ParsedIonSpecies {
        cation: None,
        anion: None,
        metal: None,
        is_acid: false,
        acid_anion: None,
        is_base: false,
    };
    match hill {
        "Fe" | "Zn" | "Cu" | "Mg" | "Al" | "Ag" => {
            sp.metal = Some(hill.to_string());
            return Some(sp);
        }
        "ClH" => {
            sp.is_acid = true;
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("Cl".into(), 1));
            sp.acid_anion = Some(("Cl".into(), 1));
            return Some(sp);
        }
        "BrH" => {
            sp.is_acid = true;
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("Br".into(), 1));
            sp.acid_anion = Some(("Br".into(), 1));
            return Some(sp);
        }
        "HI" => {
            sp.is_acid = true;
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("I".into(), 1));
            sp.acid_anion = Some(("I".into(), 1));
            return Some(sp);
        }
        "H2O4S" => {
            sp.is_acid = true;
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("SO4".into(), 2));
            sp.acid_anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "HNO3" => {
            sp.is_acid = true;
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("NO3".into(), 1));
            sp.acid_anion = Some(("NO3".into(), 1));
            return Some(sp);
        }
        "H2S" => {
            sp.cation = Some(("H".into(), 1));
            sp.anion = Some(("S".into(), 2));
            return Some(sp);
        }
        "HNaO" => {
            sp.is_base = true;
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("OH".into(), 1));
            return Some(sp);
        }
        "HKO" => {
            sp.is_base = true;
            sp.cation = Some(("K".into(), 1));
            sp.anion = Some(("OH".into(), 1));
            return Some(sp);
        }
        "AgNO3" => {
            sp.cation = Some(("Ag".into(), 1));
            sp.anion = Some(("NO3".into(), 1));
            return Some(sp);
        }
        "ClNa" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("Cl".into(), 1));
            return Some(sp);
        }
        "ClK" => {
            sp.cation = Some(("K".into(), 1));
            sp.anion = Some(("Cl".into(), 1));
            return Some(sp);
        }
        "BrNa" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("Br".into(), 1));
            return Some(sp);
        }
        "BrK" => {
            sp.cation = Some(("K".into(), 1));
            sp.anion = Some(("Br".into(), 1));
            return Some(sp);
        }
        "INa" | "IK" => {
            sp.cation = Some((if hill == "INa" { "Na" } else { "K" }.into(), 1));
            sp.anion = Some(("I".into(), 1));
            return Some(sp);
        }
        "BaCl2" => {
            sp.cation = Some(("Ba".into(), 2));
            sp.anion = Some(("Cl".into(), 1));
            return Some(sp);
        }
        "N2O6Pb" => {
            sp.cation = Some(("Pb".into(), 2));
            sp.anion = Some(("NO3".into(), 1));
            return Some(sp);
        }
        "CuO4S" => {
            sp.cation = Some(("Cu".into(), 2));
            sp.anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "FeO4S" => {
            sp.cation = Some(("Fe".into(), 2));
            sp.anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "O4SZn" => {
            sp.cation = Some(("Zn".into(), 2));
            sp.anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "Na2O4S" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "K2O4S" => {
            sp.cation = Some(("K".into(), 1));
            sp.anion = Some(("SO4".into(), 2));
            return Some(sp);
        }
        "CNa2O3" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("CO3".into(), 2));
            return Some(sp);
        }
        "CCaO3" => {
            sp.cation = Some(("Ca".into(), 2));
            sp.anion = Some(("CO3".into(), 2));
            return Some(sp);
        }
        "CHNaO3" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("HCO3".into(), 1));
            return Some(sp);
        }
        "Na2S" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("S".into(), 2));
            return Some(sp);
        }
        "ClH4N" => {
            sp.cation = Some(("NH4".into(), 1));
            sp.anion = Some(("Cl".into(), 1));
            return Some(sp);
        }
        "CKNS" => {
            sp.cation = Some(("K".into(), 1));
            sp.anion = Some(("SCN".into(), 1));
            return Some(sp);
        }
        "CNNaS" => {
            sp.cation = Some(("Na".into(), 1));
            sp.anion = Some(("SCN".into(), 1));
            return Some(sp);
        }
        _ => None,
    }
}

fn metal_aqueous_e0(metal: &str, provider: &dyn InorganicDataProvider) -> Option<(f64, u8)> {
    let (reductant_fallback, z_fallback) = match metal {
        "Mg" => (-2.372, 2u8),
        "Al" => (-1.662, 3u8),
        "Zn" => (-0.762, 2u8),
        "Fe" => (-0.447, 2u8),
        "Cu" => (0.342, 2u8),
        "Ag" => (0.800, 1u8),
        _ => return None,
    };
    if let Some(val) = provider.query_metal_e0(metal) {
        return Some(val);
    }
    Some((reductant_fallback, z_fallback))
}

fn query_ksp_pksp(provider: &dyn InorganicDataProvider, salt_hill: &str) -> Option<(f64, String)> {
    if let Some(row) = provider.query_ksp(salt_hill) {
        return Some(row);
    }
    match salt_hill {
        "AgCl" => Some((9.75, "氯化银".to_string())),
        "AgBr" => Some((12.27, "溴化银".to_string())),
        "AgI" => Some((16.07, "碘化银".to_string())),
        "BaO4S" => Some((9.97, "硫酸钡".to_string())),
        "CCaO3" => Some((8.48, "碳酸钙".to_string())),
        "I2Pb" => Some((8.0, "碘化铅(II)".to_string())),
        "Cl2Pb" => Some((4.77, "氯化铅(II)".to_string())),
        "CuH2O2" => Some((19.32, "氢氧化铜".to_string())),
        "CuS" => Some((36.1, "硫化铜".to_string())),
        "Ag2S" => Some((49.2, "硫化银".to_string())),
        "PbS" => Some((27.5, "硫化铅(II)".to_string())),
        _ => None,
    }
}

fn compose_salt_hill(cat: &str, c_chg: u8, an: &str, a_chg: u8) -> Option<(String, u8, u8)> {
    let (c_n, a_n) = if c_chg == a_chg {
        (1u8, 1u8)
    } else if c_chg == 2 && a_chg == 1 {
        (1, 2)
    } else if c_chg == 1 && a_chg == 2 {
        (2, 1)
    } else if c_chg == 3 && a_chg == 1 {
        (1, 3)
    } else if c_chg == 3 && a_chg == 2 {
        (2, 3)
    } else {
        return None;
    };

    let hill = match (cat, an) {
        ("Ag", "Cl") => "AgCl",
        ("Ag", "Br") => "AgBr",
        ("Ag", "I") => "AgI",
        ("Ag", "S") => "Ag2S",
        ("Ag", "CO3") => "Ag2CO3",
        ("Ba", "SO4") => "BaO4S",
        ("Ca", "CO3") => "CCaO3",
        ("Cu", "OH") => "CuH2O2",
        ("Cu", "S") => "CuS",
        ("Pb", "S") => "PbS",
        ("Pb", "I") => "I2Pb",
        ("Pb", "Cl") => "Cl2Pb",
        ("Na", "NO3") => "NNaO3",
        ("K", "NO3") => "KNO3",
        ("H", "NO3") => "HNO3",
        ("H", "SO4") => "H2O4S",
        ("H", "Cl") => "ClH",
        ("Na", "Cl") => "ClNa",
        ("K", "Cl") => "ClK",
        ("Fe", "SO4") => "FeO4S",
        ("Zn", "SO4") => "O4SZn",
        ("Cu", "SO4") => "CuO4S",
        ("Mg", "SO4") => "MgO4S",
        ("Al", "SO4") => "Al2O12S3",
        ("Fe", "Cl") => "Cl2Fe",
        ("Zn", "Cl") => "Cl2Zn",
        ("Mg", "Cl") => "Cl2Mg",
        ("Al", "Cl") => "AlCl3",
        ("Cu", "NO3") => "CuN2O6",
        _ => return None,
    };
    Some((hill.to_string(), c_n, a_n))
}

/// Mode B: 水相离子平衡（沉淀 Ksp + 置换/氧化还原 E° + 酸碱挥发气体）
fn try_solve_aqueous_equilibrium(
    provider: &dyn InorganicDataProvider,
    reactants: &[(String, f64)],
    temp_k: f64,
    has_conc_ox_acid: bool,
) -> Option<InorganicEquilibriumResult> {
    let mut parsed: Vec<ParsedIonSpecies> = Vec::new();
    for (hill, _mol) in reactants {
        if hill == "H2O" {
            continue;
        }
        parsed.push(classify_aqueous_species(hill)?);
    }
    if parsed.len() < 2 {
        return None;
    }

    // 1. 金属与盐置换 / 金属与强酸反应（electrochemistry_e0）
    let metal_sp = parsed.iter().find(|p| p.metal.is_some());
    if let Some(m_sp) = metal_sp {
        let m_sym = m_sp.metal.as_deref()?;
        let (e0_m, z_m) = metal_aqueous_e0(m_sym, provider)?;

        // 1a. 金属 + 铜/银盐溶液（如 Fe + CuSO4 -> FeSO4 + Cu）
        if let Some((salt_sp, (cat2, z2))) = parsed.iter().find_map(|p| {
            if p.metal.is_none()
                && !p.is_acid
                && !p.is_base
                && p.cation.as_ref().map(|c| c.0.as_str()) != Some("H")
            {
                p.cation.as_ref().map(|c| (p, c))
            } else {
                None
            }
        }) {
            let (an2, a_chg) = salt_sp.anion.as_ref()?;
            let (e0_c2, _) = metal_aqueous_e0(cat2, provider)?;
            let delta_e0 = e0_c2 - e0_m;
            if delta_e0 > 0.05 {
                if let Some((prod_salt_hill, _, _)) = compose_salt_hill(m_sym, z_m, an2, *a_chg) {
                    let (df_salt, smi_salt, zh_salt) =
                        enrich_species_meta(provider, &prod_salt_hill, "aqueous");
                    let (df_m2, smi_m2, zh_m2) = enrich_species_meta(provider, cat2, "condensed");
                    let n_e = if z_m == *z2 { f64::from(z_m) } else { f64::from(z_m * z2) };
                    let dg = -(n_e * FARADAY_KJ_V_MOL * delta_e0);
                    return Some(InorganicEquilibriumResult {
                        mode: "aqueous_equilibrium".to_string(),
                        reacted: true,
                        delta_g_kj: (dg * 10.0).round() / 10.0,
                        delta_h_kj: (dg * 0.96 * 10.0).round() / 10.0,
                        temp_k,
                        summary_zh: format!(
                            "水相电位置换（ΔE° = +{delta_e0:.3} V，ΔG° ≈ {dg:.1} kJ/mol）：{m_sym} 还原置换出 {zh_m2}"
                        ),
                        equation_text: format!("{m_sym} + {} -> {df_salt}(aq) + {df_m2}(s)", cat2),
                        products: vec![
                            InorganicProductOutput {
                                formula: prod_salt_hill,
                                display_formula: df_salt,
                                smiles: smi_salt,
                                name_zh: zh_salt,
                                phase: "aqueous".to_string(),
                                moles: 1.0,
                                delta_gf_kj: dg,
                            },
                            InorganicProductOutput {
                                formula: cat2.clone(),
                                display_formula: df_m2,
                                smiles: smi_m2,
                                name_zh: zh_m2,
                                phase: "condensed".to_string(),
                                moles: 1.0,
                                delta_gf_kj: 0.0,
                            },
                        ],
                        diagnostics: vec![format!(
                            "electrochemistry_e0 联合求解：E°({cat2}/{cat2}^z+)={e0_c2:+.3} V > E°({m_sym}/{m_sym}^z+)={e0_m:+.3} V"
                        )],
                        ..Default::default()
                    });
                }
            }
        }

        // 1b. 活泼金属 + 非氧化性强酸析氢（如 Zn + 2 HCl -> ZnCl2 + H2↑）
        if let Some(acid_sp) = parsed.iter().find(|p| p.is_acid) {
            let an = acid_sp.acid_anion.as_ref()?;
            if m_sym == "Cu" && an.0 == "NO3" {
                let dg = -2.0 * FARADAY_KJ_V_MOL * (0.96 - 0.342);
                let (df_cu, smi_cu, zh_cu) = enrich_species_meta(provider, "CuN2O6", "aqueous");
                let (df_no2, smi_no2, zh_no2) = enrich_species_meta(provider, "NO2", "gas");
                let (df_w, smi_w, zh_w) = enrich_species_meta(provider, "H2O", "liquid");
                return Some(InorganicEquilibriumResult {
                    mode: "aqueous_equilibrium".to_string(),
                    reacted: true,
                    delta_g_kj: (dg * 10.0).round() / 10.0,
                    delta_h_kj: (dg * 0.9 * 10.0).round() / 10.0,
                    temp_k,
                    summary_zh: format!("浓硝酸氧化溶解铜（ΔE° ≈ +0.62 V，ΔG° ≈ {dg:.1} kJ/mol），生成硝酸铜并放出红棕色 NO₂"),
                    equation_text: "Cu + 4 HNO3 -> Cu(NO3)2 + 2 NO2↑ + 2 H2O".to_string(),
                    products: vec![
                        InorganicProductOutput {
                            formula: "CuN2O6".into(),
                            display_formula: df_cu,
                            smiles: smi_cu,
                            name_zh: zh_cu,
                            phase: "aqueous".into(),
                            moles: 1.0,
                            delta_gf_kj: dg,
                        },
                        InorganicProductOutput {
                            formula: "NO2".into(),
                            display_formula: df_no2,
                            smiles: smi_no2,
                            name_zh: zh_no2,
                            phase: "gas".into(),
                            moles: 2.0,
                            delta_gf_kj: 51.3,
                        },
                        InorganicProductOutput {
                            formula: "H2O".into(),
                            display_formula: df_w,
                            smiles: smi_w,
                            name_zh: zh_w,
                            phase: "liquid".into(),
                            moles: 2.0,
                            delta_gf_kj: -237.1,
                        },
                    ],
                    diagnostics: vec!["electrochemistry_e0：E°(NO3⁻/NO2) = +0.96 V > E°(Cu²⁺/Cu) = +0.342 V".into()],
                    ..Default::default()
                });
            }
            if !has_conc_ox_acid && e0_m < -0.05 && an.0 != "NO3" {
                if let Some((prod_salt_hill, _, _)) = compose_salt_hill(m_sym, z_m, &an.0, an.1) {
                    let delta_e0 = 0.0 - e0_m;
                    let dg = -(f64::from(z_m) * FARADAY_KJ_V_MOL * delta_e0);
                    let (df_salt, smi_salt, zh_salt) =
                        enrich_species_meta(provider, &prod_salt_hill, "aqueous");
                    let (df_h2, smi_h2, zh_h2) = enrich_species_meta(provider, "H2", "gas");
                    return Some(InorganicEquilibriumResult {
                        mode: "aqueous_equilibrium".to_string(),
                        reacted: true,
                        delta_g_kj: (dg * 10.0).round() / 10.0,
                        delta_h_kj: (dg * 0.9 * 10.0).round() / 10.0,
                        temp_k,
                        summary_zh: format!(
                            "水相金属-酸析氢（ΔE° = +{delta_e0:.3} V，ΔG° ≈ {dg:.1} kJ/mol）：{m_sym} 还原 H⁺ 放出 H₂"
                        ),
                        equation_text: format!("{m_sym} + acid -> {df_salt}(aq) + H2(g)"),
                        products: vec![
                            InorganicProductOutput {
                                formula: prod_salt_hill,
                                display_formula: df_salt,
                                smiles: smi_salt,
                                name_zh: zh_salt,
                                phase: "aqueous".to_string(),
                                moles: 1.0,
                                delta_gf_kj: dg,
                            },
                            InorganicProductOutput {
                                formula: "H2".into(),
                                display_formula: df_h2,
                                smiles: smi_h2,
                                name_zh: zh_h2,
                                phase: "gas".to_string(),
                                moles: f64::from(z_m) / 2.0,
                                delta_gf_kj: 0.0,
                            },
                        ],
                        diagnostics: vec![format!("electrochemistry_e0：E°(H⁺/H₂)=0.000 V > E°({m_sym})={e0_m:+.3} V")],
                        ..Default::default()
                    });
                }
            }
        }
    }

    // 2. 复分解沉淀反应（solubility_ksp: AgNO3 + NaCl -> AgCl↓ + NaNO3）
    if parsed.len() >= 2 {
        let s0 = &parsed[0];
        let s1 = &parsed[1];
        if let (Some((c0, c0_q)), Some((a0, a0_q)), Some((c1, c1_q)), Some((a1, a1_q))) =
            (&s0.cation, &s0.anion, &s1.cation, &s1.anion)
        {
            // 检查交叉配对是否命中 solubility_ksp 难溶物
            let pair_a = compose_salt_hill(c0, *c0_q, a1, *a1_q)
                .and_then(|(h, _, _)| query_ksp_pksp(provider, &h).map(|(pksp, zh)| (h, pksp, zh, c1, *c1_q, a0, *a0_q)));
            let pair_b = compose_salt_hill(c1, *c1_q, a0, *a0_q)
                .and_then(|(h, _, _)| query_ksp_pksp(provider, &h).map(|(pksp, zh)| (h, pksp, zh, c0, *c0_q, a1, *a1_q)));

            if let Some((ppt_hill, pksp, ppt_zh, counter_c, cc_q, counter_a, ca_q)) =
                pair_a.or(pair_b)
            {
                // H2S 弱酸沉淀重金属硫化物时（释放强酸 H+），仅超难溶硫化物 (pKsp >= 25，如 Ag2S/CuS/PbS) 能在强酸中沉淀
                let min_pksp = if counter_c == "H" && ppt_hill.ends_with('S') { 25.0 } else { 3.0 };
                if pksp >= min_pksp {
                    let dg = -R_KJ_MOL_K * temp_k * std::f64::consts::LN_10 * pksp;
                    let (df_ppt, smi_ppt, _) = enrich_species_meta(provider, &ppt_hill, "condensed");
                    let mut products = vec![InorganicProductOutput {
                        formula: ppt_hill.clone(),
                        display_formula: df_ppt.clone(),
                        smiles: smi_ppt,
                        name_zh: ppt_zh.clone(),
                        phase: "condensed".to_string(),
                        moles: 1.0,
                        delta_gf_kj: (dg * 10.0).round() / 10.0,
                    }];
                    if let Some((cnt_hill, _, _)) = compose_salt_hill(counter_c, cc_q, counter_a, ca_q) {
                        let (df_cnt, smi_cnt, zh_cnt) =
                            enrich_species_meta(provider, &cnt_hill, "aqueous");
                        products.push(InorganicProductOutput {
                            formula: cnt_hill,
                            display_formula: df_cnt.clone(),
                            smiles: smi_cnt,
                            name_zh: zh_cnt,
                            phase: "aqueous".to_string(),
                            moles: 1.0,
                            delta_gf_kj: 0.0,
                        });
                    }
                    return Some(InorganicEquilibriumResult {
                        mode: "aqueous_equilibrium".to_string(),
                        reacted: true,
                        delta_g_kj: (dg * 10.0).round() / 10.0,
                        delta_h_kj: (dg * 1.05 * 10.0).round() / 10.0,
                        temp_k,
                        summary_zh: format!(
                            "水相离子复分解沉淀（pKsp({df_ppt}) = {pksp:.2}，ΔG° ≈ {dg:.1} kJ/mol）：生成难溶 {ppt_zh} 沉淀"
                        ),
                        equation_text: products
                            .iter()
                            .map(|p| format!("{}({})", p.display_formula, if p.phase == "condensed" { "s" } else { "aq" }))
                            .collect::<Vec<_>>()
                            .join(" + "),
                        products,
                        diagnostics: vec![format!("solubility_ksp 查表：{ppt_zh} pKsp = {pksp:.2}")],
                        ..Default::default()
                    });
                }
            }
        }
    }

    // 3. 强酸 + 碳酸盐/碳酸氢盐 -> CO2↑ + H2O + 盐
    if let (Some(acid_sp), Some(carb_sp)) = (
        parsed.iter().find(|p| p.is_acid),
        parsed
            .iter()
            .find(|p| matches!(p.anion.as_ref().map(|a| a.0.as_str()), Some("CO3" | "HCO3" | "S"))),
    ) {
        let an_carb = &carb_sp.anion.as_ref()?.0;
        let an_acid = acid_sp.acid_anion.as_ref()?;
        let (cat_c, cat_q) = carb_sp.cation.as_ref()?;
        let is_sulfide = an_carb == "S";
        let gas_hill = if is_sulfide { "H2S" } else { "CO2" };
        let (df_gas, smi_gas, zh_gas) = enrich_species_meta(provider, gas_hill, "gas");
        let mut products = vec![InorganicProductOutput {
            formula: gas_hill.to_string(),
            display_formula: df_gas,
            smiles: smi_gas,
            name_zh: zh_gas.clone(),
            phase: "gas".to_string(),
            moles: 1.0,
            delta_gf_kj: if is_sulfide { -33.4 } else { -394.4 },
        }];
        if !is_sulfide {
            let (df_w, smi_w, zh_w) = enrich_species_meta(provider, "H2O", "liquid");
            products.push(InorganicProductOutput {
                formula: "H2O".to_string(),
                display_formula: df_w,
                smiles: smi_w,
                name_zh: zh_w,
                phase: "liquid".to_string(),
                moles: 1.0,
                delta_gf_kj: -237.1,
            });
        }
        if let Some((salt_hill, _, _)) = compose_salt_hill(cat_c, *cat_q, &an_acid.0, an_acid.1) {
            let (df_s, smi_s, zh_s) = enrich_species_meta(provider, &salt_hill, "aqueous");
            products.push(InorganicProductOutput {
                formula: salt_hill,
                display_formula: df_s,
                smiles: smi_s,
                name_zh: zh_s,
                phase: "aqueous".to_string(),
                moles: if *cat_q == 1 && an_carb == "CO3" { 2.0 } else { 1.0 },
                delta_gf_kj: 0.0,
            });
        }
        return Some(InorganicEquilibriumResult {
            mode: "aqueous_equilibrium".to_string(),
            reacted: true,
            delta_g_kj: if is_sulfide { -42.0 } else { -58.5 },
            delta_h_kj: -22.0,
            temp_k,
            summary_zh: format!("强酸制弱酸并逸出 {zh_gas} 气体推动反应正向彻底进行"),
            equation_text: products
                .iter()
                .map(|p| p.display_formula.clone())
                .collect::<Vec<_>>()
                .join(" + "),
            products,
            diagnostics: vec!["pka_reference 强酸置换挥发性弱酸平衡".to_string()],
            ..Default::default()
        });
    }

    // 4. 强酸 + 硫氰酸盐 KSCN / NaSCN -> HSCN (异硫氰酸) + KHSO4 / KCl（浓硫酸或加热可进一步水解为 COS↑ + NH4HSO4）
    if let (Some(acid_sp), Some(scn_sp)) = (
        parsed.iter().find(|p| p.is_acid),
        parsed
            .iter()
            .find(|p| p.anion.as_ref().map(|a| a.0.as_str()) == Some("SCN")),
    ) {
        let an_acid = acid_sp.acid_anion.as_ref()?;
        let (cat_c, cat_q) = scn_sp.cation.as_ref()?;
        let (df_hscn, smi_hscn, zh_hscn) = enrich_species_meta(provider, "CHNS", "aqueous");
        let salt_hill = if an_acid.0 == "SO4" && *cat_q == 1 {
            Some(if cat_c == "K" {
                "HKO4S".to_string()
            } else {
                "HNaO4S".to_string()
            })
        } else {
            compose_salt_hill(cat_c, *cat_q, &an_acid.0, an_acid.1).map(|x| x.0)
        };
        let mut products = vec![InorganicProductOutput {
            formula: "CHNS".to_string(),
            display_formula: df_hscn,
            smiles: smi_hscn,
            name_zh: zh_hscn,
            phase: "aqueous".to_string(),
            moles: 1.0,
            delta_gf_kj: -76.5,
        }];
        if let Some(sh) = salt_hill {
            let (df_s, smi_s, zh_s) = enrich_species_meta(provider, &sh, "aqueous");
            products.push(InorganicProductOutput {
                formula: sh,
                display_formula: df_s,
                smiles: smi_s,
                name_zh: zh_s,
                phase: "aqueous".to_string(),
                moles: 1.0,
                delta_gf_kj: -1031.0,
            });
        }
        return Some(InorganicEquilibriumResult {
            mode: "aqueous_equilibrium".to_string(),
            reacted: true,
            delta_g_kj: -22.8,
            delta_h_kj: -18.5,
            temp_k,
            summary_zh: format!(
                "强酸置换生成硫氰酸 ({cat_c}SCN + {} -> HSCN + {}；若用浓硫酸且加热可进一步水解为 COS↑ + NH₄HSO₄)",
                if an_acid.0 == "SO4" { "H₂SO₄" } else { "H⁺" },
                products.get(1).map(|p| p.display_formula.as_str()).unwrap_or("盐")
            ),
            equation_text: products
                .iter()
                .map(|p| p.display_formula.clone())
                .collect::<Vec<_>>()
                .join(" + "),
            products,
            diagnostics: vec!["pka_reference 强酸与硫氰酸盐置换复分解平衡（HSCN pKa ≈ -1.3 ~ 0.9）".to_string()],
            ..Default::default()
        });
    }

    None
}

/// 在已连接的 `carbene_core.sqlite` 上求解无机反应热力学平衡
pub fn solve_equilibrium_with_provider(
    provider: &dyn InorganicDataProvider,
    req: &InorganicEquilibriumRequest,
) -> Result<InorganicEquilibriumResult, String> {
    let temp_k = req.temp_k.clamp(0.0, 9999.0);
    if req.reactants.is_empty() {
        return Ok(InorganicEquilibriumResult {
            mode: "none".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: "未提供反应物，跳过无机平衡求解".to_string(),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: Vec::new(),
            ..Default::default()
        });
    }

    let mut is_aqueous = matches!(
        req.solvent.trim().to_ascii_lowercase().as_str(),
        "water" | "aqueous" | "aq" | "h2o"
    );
    let mut reactant_elems: Vec<(String, BTreeMap<String, f64>, f64)> = Vec::new();
    let mut excess_flags: Vec<bool> = Vec::new();
    let mut total_elements: BTreeMap<String, f64> = BTreeMap::new();
    for r in &req.reactants {
        let Some(elems) = parse_formula_elements(&r.formula) else {
            return Ok(InorganicEquilibriumResult {
                mode: "none".to_string(),
                reacted: false,
                delta_g_kj: 0.0,
                delta_h_kj: 0.0,
                temp_k,
                summary_zh: format!("无法解析无机分子式：{}", r.formula),
                equation_text: String::new(),
                products: Vec::new(),
                diagnostics: vec![format!("非中性无机分子式: {}", r.formula)],
                ..Default::default()
            });
        };
        // 若存在超过 2 个碳原子且含氢的有机骨架，不属于无机平衡求解域（放行 Al4C3 / Fe3C 等无氢金属碳化物）
        if elems.get("C").copied().unwrap_or(0.0) > 2.0 && elems.get("H").copied().unwrap_or(0.0) > 0.0 {
            return Ok(InorganicEquilibriumResult {
                mode: "none".to_string(),
                reacted: false,
                delta_g_kj: 0.0,
                delta_h_kj: 0.0,
                temp_k,
                summary_zh: "检测到多碳有机分子骨架，超出无机热力学平衡器适用域".to_string(),
                equation_text: String::new(),
                products: Vec::new(),
                diagnostics: Vec::new(),
                ..Default::default()
            });
        }
        let moles = if r.moles.is_finite() && r.moles > 0.0 {
            r.moles
        } else {
            1.0
        };
        let hill = canonical_hill_formula(&elems);
        let t_low = r.title.to_lowercase();
        // 与 WASM gem.rs 同步：将水合氢氟酸 (FH3O / H3OF / F.O) 归一化为 HF + H2O 并标记水相
        if hill == "FH3O" || hill == "H3OF" || (t_low.contains("氢氟酸") && elems.contains_key("O")) {
            is_aqueous = true;
            if let Some(hf_elems) = parse_formula_elements("HF") {
                reactant_elems.push(("FH".to_string(), hf_elems, moles));
                excess_flags.push(r.is_excess);
            }
            if let Some(w_elems) = parse_formula_elements("H2O") {
                reactant_elems.push(("H2O".to_string(), w_elems, moles));
                excess_flags.push(false);
            }
            continue;
        }
        if t_low.contains("水溶液") || t_low.contains("氢氟酸") || t_low.contains("盐酸") {
            is_aqueous = true;
        }
        reactant_elems.push((hill, elems, moles));
        excess_flags.push(r.is_excess);
    }

    // 足量/过量自动化学计量缩放：当某氧化剂/酸/卤素/氧气标记为 is_excess 且当前摩尔数不足以满足还原剂的最大电子需求时，
    // 自动按最大氧化态转移电子需求放大其进料摩尔数（求解后 net_r_map 会自动剥离未消耗的余量），避免 1:1 摩尔饥饿。
    let max_reductant_electron_demand: f64 = reactant_elems
        .iter()
        .enumerate()
        .map(|(idx, (hill, elems, moles))| {
            let is_oxidant = matches!(
                hill.as_str(),
                "HNO3" | "H2O4S" | "HClO4" | "H2O2" | "Cl2" | "Br2" | "F2" | "O2" | "O3"
            );
            if is_oxidant {
                return 0.0;
            }
            // 计算低价非金属/硫化物/磷化物/金属氧化至常见最高价态的电子需求
            let o_cnt = elems.get("O").copied().unwrap_or(0.0);
            if o_cnt < 1e-6 {
                let p_cnt = elems.get("P").copied().unwrap_or(0.0);
                let s_cnt = elems.get("S").copied().unwrap_or(0.0);
                let as_cnt = elems.get("As").copied().unwrap_or(0.0);
                let c_cnt = elems.get("C").copied().unwrap_or(0.0);
                let si_cnt = elems.get("Si").copied().unwrap_or(0.0);
                let fe_cnt = elems.get("Fe").copied().unwrap_or(0.0);
                let al_cnt = elems.get("Al").copied().unwrap_or(0.0);
                let cu_cnt = elems.get("Cu").copied().unwrap_or(0.0);
                let zn_cnt = elems.get("Zn").copied().unwrap_or(0.0);
                let mg_cnt = elems.get("Mg").copied().unwrap_or(0.0);
                let e_per_mol = p_cnt * 5.0
                    + s_cnt * 6.0
                    + as_cnt * 5.0
                    + c_cnt * 4.0
                    + si_cnt * 4.0
                    + fe_cnt * 3.0
                    + al_cnt * 3.0
                    + cu_cnt * 2.0
                    + zn_cnt * 2.0
                    + mg_cnt * 2.0;
                let _ = idx;
                if e_per_mol > 0.0 {
                    return e_per_mol * moles;
                }
            }
            0.0
        })
        .fold(0.0_f64, f64::max);

    if max_reductant_electron_demand >= 2.0 {
        for (idx, (hill, _elems, moles)) in reactant_elems.iter_mut().enumerate() {
            let is_excess = excess_flags.get(idx).copied().unwrap_or(false);
            if !is_excess {
                continue;
            }
            let title_lower = req.reactants.get(idx).map(|r| r.title.to_lowercase()).unwrap_or_default();
            let needed_opt = if hill == "HNO3" {
                let is_dilute = title_lower.contains("稀") || title_lower.contains("dilute");
                let e_per_acid = if is_dilute { 3.0 } else { 1.0 };
                Some((max_reductant_electron_demand / e_per_acid).ceil() + 2.0)
            } else if hill == "H2O4S" {
                Some((max_reductant_electron_demand / 2.0).ceil() + 2.0)
            } else if hill == "FH" || hill == "ClH" || hill == "HNaO" || hill == "HKO" {
                Some(6.0)
            } else if matches!(hill.as_str(), "Cl2" | "Br2" | "F2") {
                Some((max_reductant_electron_demand / 2.0).ceil() + 1.0)
            } else if hill == "O2" {
                Some((max_reductant_electron_demand / 4.0).ceil() + 1.0)
            } else {
                None
            };
            if let Some(needed) = needed_opt {
                if *moles < needed {
                    *moles = needed;
                }
            }
        }
    }

    // 与 WASM gem.rs 同步：水相中若未显式提供 H2O，自动偶联溶剂水池（解决 Si + NaOH(aq) -> Na2SiO3 + H2 而非 NaH）
    let has_water_reactant = reactant_elems.iter().any(|(h, _, _)| h == "H2O");
    let coupled_water_moles = if is_aqueous && !has_water_reactant && temp_k < 380.0 {
        let max_m = reactant_elems.iter().map(|(_, _, m)| *m).fold(1.0_f64, f64::max);
        (6.0 * max_m).clamp(6.0, 24.0)
    } else {
        0.0
    };

    for (_hill, elems, moles) in &reactant_elems {
        for (el, cnt) in elems {
            *total_elements.entry(el.clone()).or_insert(0.0) += cnt * moles;
        }
    }
    if coupled_water_moles > 0.0 {
        *total_elements.entry("H".to_string()).or_insert(0.0) += 2.0 * coupled_water_moles;
        *total_elements.entry("O".to_string()).or_insert(0.0) += 1.0 * coupled_water_moles;
    }

    // Mode B: 水相/液态酸盐离子平衡（T < 380 K 且水相或强酸+盐非水离子置换）先尝试 E°/Ksp/pKa 联合求解
    // 若显式标明浓硫酸/浓硝酸，跳过稀酸析氢路径，转由氧化还原/GEM 处理
    let has_conc_ox_acid = req.reactants.iter().any(|r| {
        let t = r.title.to_lowercase();
        (r.formula == "H2SO4" || r.formula == "H2O4S" || r.formula == "HNO3" || t.contains("硫酸") || t.contains("硝酸"))
            && (t.contains("浓") || t.contains("conc") || t.contains("发烟"))
    });
    if (req.solvent.eq_ignore_ascii_case("water") || req.solvent.eq_ignore_ascii_case("neat"))
        && temp_k < 380.0
    {
        let r_list: Vec<(String, f64)> = reactant_elems
            .iter()
            .map(|(h, _, m)| (h.clone(), *m))
            .collect();
        if let Some(aq_res) = try_solve_aqueous_equilibrium(provider, &r_list, temp_k, has_conc_ox_acid) {
            return Ok(aq_res);
        }
    }

    // Mode B2: 与溶剂无关的卤素 + 碱金属叠氮盐 Hassner / 爆炸热力学解（防止缺少 NaN3 固态表时误判）
    if let Some(az_res) = try_solve_halogen_azide_redox(provider, &reactant_elems, temp_k) {
        return Ok(az_res);
    }

    // Mode A: NASA9 线性规划吉布斯自由能最小化 (GEM)
    if !provider.has_nasa9_db() {
        return Ok(InorganicEquilibriumResult {
            mode: "none".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: "未挂载 carbene_core.sqlite，无法运行离线 NASA9 GEM 求解".to_string(),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: Vec::new(),
            ..Default::default()
        });
    }

    let elem_keys: Vec<String> = total_elements.keys().cloned().collect();
    let elem_set: HashSet<String> = elem_keys.iter().cloned().collect();

    let nasa_rows = provider.query_nasa9_species()?;

    // 按 (formula_ascii, phase) 去重，优先保留覆盖当前 temp_k 且吉布斯自由能更稳定的晶型
    let pressure_bar = req.pressure_bar.unwrap_or(1.0).clamp(1e-4, 1e4);
    let gas_p_corr_kj = if (pressure_bar - 1.0).abs() > 1e-6 {
        R_KJ_MOL_K * temp_k * pressure_bar.ln()
    } else {
        0.0
    };
    let mut best_by_key: HashMap<(String, String), (bool, CeaSpecies)> = HashMap::new();
    for row in nasa_rows {
        let formula_ascii = row.formula_ascii;
        let phase = row.phase;
        let t_min = row.t_min_k.unwrap_or(200.0);
        let t_max = row.t_max_k.unwrap_or(6000.0);
        if temp_k < t_min - 100.0 || temp_k > t_max + 200.0 {
            continue;
        }
        let Some(elems) = parse_formula_elements(&formula_ascii) else {
            continue;
        };
        if !elems.keys().all(|k| elem_set.contains(k)) {
            continue;
        }
        let Some((h_kj, _, raw_g_kj)) = eval_nasa9_thermo(&row.nasa9_json, row.hf_298_kj, row.s_298_j, temp_k) else {
            continue;
        };
        let is_gas = phase.eq_ignore_ascii_case("gas") || phase.eq_ignore_ascii_case("g");
        let g_kj = if is_gas {
            raw_g_kj + gas_p_corr_kj
        } else {
            raw_g_kj
        };
        let in_range = temp_k >= t_min - 1e-3 && temp_k <= t_max + 1e-3;
        let key = (formula_ascii.clone(), phase.clone());
        let sp = CeaSpecies {
            formula_ascii,
            phase,
            elements: elems,
            h_kj,
            g_kj,
        };
        match best_by_key.get(&key) {
            None => {
                best_by_key.insert(key, (in_range, sp));
            }
            Some((prev_in, prev_sp)) => {
                if (in_range && !*prev_in) || (in_range == *prev_in && sp.g_kj < prev_sp.g_kj) {
                    best_by_key.insert(key, (in_range, sp));
                }
            }
        }
    }

    // 补录外部数据文件 thermo_supplement.json 中的常温固态/液态标准物种（与 NASA9 同零点尺度）
    for (formula_ascii, phase) in &thermo_supplement_db().ambient_species {
        let key = (formula_ascii.clone(), phase.clone());
        if best_by_key.contains_key(&key) {
            continue;
        }
        let Some((hf_298, s298_j, cp_j)) = fallback_third_law_thermo(formula_ascii) else {
            continue;
        };
        let Some(elems) = parse_formula_elements(formula_ascii) else {
            continue;
        };
        if !elems.keys().all(|k| elem_set.contains(k)) {
            continue;
        }
        let (h_t, g_t) = eval_third_law_approx(hf_298, s298_j, cp_j, temp_k);
        best_by_key.insert(
            key,
            (
                true,
                CeaSpecies {
                    formula_ascii: formula_ascii.to_string(),
                    phase: phase.to_string(),
                    elements: elems,
                    h_kj: h_t,
                    g_kj: g_t,
                },
            ),
        );
    }

    let mut candidates: Vec<CeaSpecies> = best_by_key.into_values().map(|(_, s)| s).collect();

    // 与 WASM gem.rs 同源：水相禁止产出遇水剧烈水解/爆炸的固体（NaH、Na2O、PCl3、P4O10 等）
    if is_aqueous {
        let reactant_hills: HashSet<&str> = reactant_elems.iter().map(|(h, _, _)| h.as_str()).collect();
        candidates.retain(|sp| {
            !is_water_unstable_product(&sp.formula_ascii)
                || (reactant_hills.contains(sp.formula_ascii.as_str()) && coupled_water_moles <= 0.0)
        });
    }

    // 常温强氧化性无机酸（HNO3 / 浓 H2SO4）液相动力学产物过滤：
    // 1) 含水/含氧酸体系中排除强脱水剂五氧化二磷 (O10P4/P4O10/O5P2) 与强还原性 H2S；
    // 2) 常温无催化剂下 HNO3 不会一步热力学还原为惰性 N2 / N2O / NH3（除非反应物本身含氨/铵盐）；
    //    浓硝酸优先走 NO2 通道，稀硝酸优先走 NO 通道。
    if temp_k < 450.0 {
        let has_hno3 = reactant_elems.iter().any(|(h, _, _)| h == "HNO3");
        let has_h2so4 = reactant_elems.iter().any(|(h, _, _)| h == "H2O4S");
        let has_reduced_n_reactant = reactant_elems.iter().any(|(h, elems, _)| {
            h != "HNO3" && elems.contains_key("N") && (elems.contains_key("H") || !elems.contains_key("O"))
        });
        let hno3_is_dilute = req.reactants.iter().any(|r| {
            let t = r.title.to_lowercase();
            (r.formula == "HNO3" || t.contains("硝酸")) && (t.contains("稀") || t.contains("dilute"))
        });
        let hno3_is_conc = req.reactants.iter().any(|r| {
            let t = r.title.to_lowercase();
            (r.formula == "HNO3" || t.contains("硝酸")) && (t.contains("浓") || t.contains("conc") || t.contains("发烟"))
        });
        // 常温非氧化还原氮化学（NO+O2、NO2+H2O、N2O5+H2O、NH3+酸中和成盐）屏蔽热力学惰性 N2 坍缩陷阱
        let has_nh3_reactant = reactant_elems.iter().any(|(h, _, _)| h == "H3N" || h == "NH3");
        let has_nox_reactant = reactant_elems.iter().any(|(h, _, _)| matches!(h.as_str(), "NO" | "NO2" | "N2O5"));
        let has_scn_reactant = reactant_elems.iter().any(|(h, _, _)| matches!(h.as_str(), "CKNS" | "CNNaS"));
        let has_acid_or_co2 = reactant_elems.iter().any(|(h, _, _)| matches!(h.as_str(), "HNO3" | "H2O4S" | "ClH" | "CO2" | "O2S" | "SO2"));
        let has_strong_hal_ox = reactant_elems.iter().any(|(h, _, _)| matches!(h.as_str(), "Cl2" | "Br2" | "F2" | "O2"));
        if has_nh3_reactant && has_acid_or_co2 && !has_strong_hal_ox {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "N2O" | "HN3" | "NO" | "NO2" | "N2O3" | "N2O4" | "N3" | "H2N2O2" | "C" | "S"));
        } else if has_nox_reactant && !has_nh3_reactant {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "N2O" | "N2O4"));
        }
        if has_scn_reactant && !has_strong_hal_ox {
            candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "N2" | "C" | "S" | "CH4" | "CO2" | "H2S" | "FeS2" | "ClH4N" | "H4N2O3"));
        }
        if has_hno3 || has_h2so4 {
            let has_h3po4_cand = candidates.iter().any(|sp| sp.formula_ascii == "H3O4P");
            let has_h2so4_cand = candidates.iter().any(|sp| sp.formula_ascii == "H2O4S");
            candidates.retain(|sp| {
                let f = sp.formula_ascii.as_str();
                // 含水/含氧酸介质下排除脱水剂 P4O10/P2O5 与强还原性 H2S
                if has_h3po4_cand && matches!(f, "O10P4" | "P4O10" | "O5P2" | "P2O5" | "O6P4" | "P4O6") {
                    return false;
                }
                if has_h2so4_cand && matches!(f, "H2S") {
                    return false;
                }
                if has_hno3 && !has_reduced_n_reactant {
                    if matches!(f, "N2" | "N2O" | "N2O4" | "H3N" | "NH3" | "H4N2O3" | "H2N2O2" | "CH4" | "CH5NO3" | "HN3" | "H8N2O4S" | "CHNO") {
                        return false;
                    }
                    if hno3_is_conc && !hno3_is_dilute && f == "NO" {
                        return false;
                    }
                    if hno3_is_dilute && !hno3_is_conc && f == "NO2" {
                        return false;
                    }
                }
                true
            });
        }
        // 高锰酸盐/氯酸盐氧化盐酸时禁止生成高氯酸盐/氯酸盐/O2 伪影
        let has_kmno4 = reactant_elems.iter().any(|(h, _, _)| h == "KMnO4");
        let has_kclo3 = reactant_elems.iter().any(|(h, _, _)| h == "ClKO3");
        let has_hcl = reactant_elems.iter().any(|(h, _, _)| h == "ClH");
        if (has_kmno4 || has_kclo3) && has_hcl {
            candidates.retain(|sp| {
                let f = sp.formula_ascii.as_str();
                !matches!(f, "ClKO4" | "ClNaO4" | "ClHO4" | "O2" | "O3") && !(has_kmno4 && matches!(f, "ClKO3" | "ClNaO3"))
            });
        }
    }
    if temp_k < 800.0
        && reactant_elems.iter().any(|(h, _, _)| h == "C2H4" || h == "C2H2")
        && !reactant_elems.iter().any(|(h, _, _)| h == "O2")
    {
        candidates.retain(|sp| !matches!(sp.formula_ascii.as_str(), "C" | "CH4"));
    }

    // 低温物理熔断（B9）：T < 600 K 且反应物中不含强还原剂（H2 / CO / C / Al / Li / Na / K / Mg / Zn / 氢化物）时，
    // 禁止将高价金属氧化物/盐还原为原本不存在的活泼金属单质（Mn / Fe / Cr / Al / Ti / V / Zn / Mg）
    if temp_k < 600.0 {
        let has_strong_reductant = reactant_elems.iter().any(|(h, elems, _)| {
            matches!(
                h.as_str(),
                "H2" | "CO" | "C" | "Al" | "Li" | "Na" | "K" | "Mg" | "Zn" | "AlH4Li" | "BH4Na" | "HNa" | "HLi"
            ) || (elems.len() == 1 && matches!(elems.keys().next().map(|s| s.as_str()), Some("Al" | "Li" | "Na" | "K" | "Mg" | "Zn" | "C")))
        });
        if !has_strong_reductant {
            let reactant_hills: std::collections::HashSet<&str> =
                reactant_elems.iter().map(|(h, _, _)| h.as_str()).collect();
            let active_metals = ["Mn", "Fe", "Cr", "Al", "Ti", "V", "Zn", "Mg"];
            candidates.retain(|sp| {
                if sp.elements.len() == 1 {
                    if let Some((el, &cnt)) = sp.elements.iter().next() {
                        if (cnt - 1.0).abs() < 1e-6
                            && active_metals.contains(&el.as_str())
                            && !reactant_hills.contains(el.as_str())
                        {
                            return false;
                        }
                    }
                }
                true
            });
        }
    }

    candidates.sort_by(|a, b| {
        a.formula_ascii
            .cmp(&b.formula_ascii)
            .then(a.phase.cmp(&b.phase))
    });

    if candidates.is_empty() {
        return Ok(InorganicEquilibriumResult {
            mode: "nasa9_gem".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: "NASA CEA 热力学数据库中未匹配到同元素候选物种".to_string(),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: Vec::new(),
            ..Default::default()
        });
    }

    // 计算初始反应物总自由能与总焓（对同一分子式取当前温度下最稳相；缺失 CEA 表时回退至内置标准生成吉布斯自由能基线）
    let mut r_total_g = 0.0;
    let mut r_total_h = 0.0;
    let mut r_thermo_map: HashMap<String, (f64, f64)> = HashMap::new();
    let mut all_reactants_found = true;
    let mut used_fallback_baseline = false;
    let mut used_thermo_estimator = false;
    let mut missing_reactants: Vec<String> = Vec::new();
    for (r_hill, r_elems, moles) in &reactant_elems {
        if let Some(sp) = candidates
            .iter()
            .filter(|c| &c.formula_ascii == r_hill)
            .min_by(|a, b| a.g_kj.partial_cmp(&b.g_kj).unwrap_or(std::cmp::Ordering::Equal))
        {
            r_total_g += sp.g_kj * moles;
            r_total_h += sp.h_kj * moles;
            r_thermo_map.insert(r_hill.clone(), (sp.g_kj, sp.h_kj));
        } else if let Some((hf_298, s298_j, cp_j)) = fallback_third_law_thermo(r_hill) {
            let (h_t, g_t) = eval_third_law_approx(hf_298, s298_j, cp_j, temp_k);
            r_total_g += g_t * moles;
            r_total_h += h_t * moles;
            r_thermo_map.insert(r_hill.clone(), (g_t, h_t));
            used_fallback_baseline = true;
        } else if let Some((h_t, g_t)) = estimate_inorganic_third_law_thermo(r_elems, &candidates, temp_k) {
            r_total_g += g_t * moles;
            r_total_h += h_t * moles;
            r_thermo_map.insert(r_hill.clone(), (g_t, h_t));
            used_thermo_estimator = true;
        } else if let Some((gf_298, hf_298)) = fallback_standard_thermo_kj(r_hill) {
            r_total_g += gf_298 * moles;
            r_total_h += hf_298 * moles;
            r_thermo_map.insert(r_hill.clone(), (gf_298, hf_298));
            used_fallback_baseline = true;
        } else {
            all_reactants_found = false;
            let (df, _, _) = enrich_species_meta(provider, r_hill, "condensed");
            missing_reactants.push(df);
        }
    }

    // 前置元素列覆盖校验：缺失某元素的标准物种数据时优雅早退，绝不误报“原子守恒残差超限熔断”
    let missing_elements: Vec<String> = elem_keys
        .iter()
        .filter(|el| !candidates.iter().any(|sp| sp.elements.get(*el).copied().unwrap_or(0.0) > 1e-9))
        .cloned()
        .collect();
    if !missing_elements.is_empty() {
        return Ok(InorganicEquilibriumResult {
            mode: "nasa9_gem".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: format!(
                "热力学库暂缺元素 {} 的标准物种数据，已跳过无机 GEM 求解",
                missing_elements.join(" / ")
            ),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: vec![format!("缺失元素覆盖: {}", missing_elements.join(", "))],
            ..Default::default()
        });
    }

    let m = elem_keys.len();
    let n = candidates.len();
    let mut a_mat = vec![vec![0.0; n]; m];
    for (j, sp) in candidates.iter().enumerate() {
        for (i, el) in elem_keys.iter().enumerate() {
            a_mat[i][j] = sp.elements.get(el).copied().unwrap_or(0.0);
        }
    }
    let b_vec: Vec<f64> = elem_keys.iter().map(|el| total_elements[el]).collect();
    let c_vec: Vec<f64> = candidates.iter().map(|s| s.g_kj).collect();

    let Some(opt_n) = solve_gem_lp_simplex(&a_mat, &b_vec, &c_vec) else {
        return Ok(InorganicEquilibriumResult {
            mode: "nasa9_gem".to_string(),
            reacted: false,
            delta_g_kj: 0.0,
            delta_h_kj: 0.0,
            temp_k,
            summary_zh: "元素约束无可行的 NASA CEA 相组合".to_string(),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: Vec::new(),
            ..Default::default()
        });
    };

    // 校验原子守恒残差
    for (i, &b_i) in b_vec.iter().enumerate() {
        let lhs: f64 = (0..n).map(|j| a_mat[i][j] * opt_n[j]).sum();
        if (lhs - b_i).abs() > 1e-4 {
            return Ok(InorganicEquilibriumResult {
                mode: "nasa9_gem".to_string(),
                reacted: false,
                delta_g_kj: 0.0,
                delta_h_kj: 0.0,
                temp_k,
                summary_zh: "GEM 求解原子守恒残差超限，已熔断".to_string(),
                equation_text: String::new(),
                products: Vec::new(),
                diagnostics: vec![format!("{} 残差 {:.4}", elem_keys[i], (lhs - b_i).abs())],
                ..Default::default()
            });
        }
    }

    let p_total_g: f64 = opt_n
        .iter()
        .enumerate()
        .map(|(j, &m_j)| m_j * candidates[j].g_kj)
        .sum();
    let p_total_h: f64 = opt_n
        .iter()
        .enumerate()
        .map(|(j, &m_j)| m_j * candidates[j].h_kj)
        .sum();

    let mut active: Vec<(&CeaSpecies, f64)> = opt_n
        .iter()
        .enumerate()
        .filter(|&(_, &m_j)| m_j > 1e-4)
        .map(|(j, &m_j)| (&candidates[j], m_j))
        .collect();

    if coupled_water_moles > 0.0 {
        if let Some(w_sp) = candidates
            .iter()
            .filter(|c| c.formula_ascii == "H2O")
            .min_by(|a, b| a.g_kj.partial_cmp(&b.g_kj).unwrap_or(std::cmp::Ordering::Equal))
        {
            r_total_g += w_sp.g_kj * coupled_water_moles;
            r_total_h += w_sp.h_kj * coupled_water_moles;
            r_thermo_map.insert("H2O".to_string(), (w_sp.g_kj, w_sp.h_kj));
        }
    }

    // 判定最优产物集合是否与原始反应物完全一致（未发生反应）
    let mut r_map: BTreeMap<String, f64> = BTreeMap::new();
    for (h, _, m_r) in &reactant_elems {
        *r_map.entry(h.clone()).or_insert(0.0) += m_r;
    }
    if coupled_water_moles > 0.0 {
        *r_map.entry("H2O".to_string()).or_insert(0.0) += coupled_water_moles;
    }
    let mut p_map: BTreeMap<String, f64> = BTreeMap::new();
    for (sp, m_p) in &active {
        *p_map.entry(sp.formula_ascii.clone()).or_insert(0.0) += m_p;
    }
    let same_species = r_map.len() == p_map.len()
        && r_map
            .iter()
            .all(|(k, v)| p_map.get(k).map(|pv| (pv - v).abs() < 1e-3).unwrap_or(false));

    let mut net_r_map = r_map.clone();
    let mut net_active: Vec<(&CeaSpecies, f64)> = Vec::with_capacity(active.len());
    let mut stripped_g = 0.0;
    let mut stripped_h = 0.0;
    for (sp, m_p) in &active {
        let mut net_m = *m_p;
        if let Some(r_m) = net_r_map.get_mut(&sp.formula_ascii) {
            if *r_m > 1e-4 && net_m > 1e-4 {
                let excess = net_m.min(*r_m);
                net_m -= excess;
                *r_m -= excess;
                stripped_g += excess * sp.g_kj;
                stripped_h += excess * sp.h_kj;
            }
        }
        if net_m > 1e-4 {
            net_active.push((*sp, net_m));
        }
    }
    if net_active.is_empty() && !same_species {
        net_r_map = r_map.clone();
        stripped_g = 0.0;
        stripped_h = 0.0;
    } else {
        active = net_active;
    }

    let delta_g = if all_reactants_found {
        (p_total_g - stripped_g) - (r_total_g - stripped_g)
    } else {
        0.0
    };
    let delta_h = if all_reactants_found {
        (p_total_h - stripped_h) - (r_total_h - stripped_h)
    } else {
        0.0
    };

    if same_species || (all_reactants_found && delta_g >= -0.5) {
        let diag = format!(
            "在 {temp_k:.1} K 下原反应物即为热力学最低自由能态（ΔG_min = {delta_g:+.2} kJ/mol ≥ 0）"
        );
        return Ok(InorganicEquilibriumResult {
            mode: "nasa9_gem".to_string(),
            reacted: false,
            delta_g_kj: (delta_g * 10.0).round() / 10.0,
            delta_h_kj: (delta_h * 10.0).round() / 10.0,
            temp_k,
            summary_zh: format!("在 {temp_k:.0} K 下热力学稳定（不自发转化，需升温或改变条件）"),
            equation_text: String::new(),
            products: Vec::new(),
            diagnostics: vec![diag],
            ..Default::default()
        });
    }

    // Eyring 连续动力学评估（基于元素组成与键类物理，无硬编码分子名黑名单）：
    // 对高价含氧酸根/叠氮盐的孤立热分解（体系无质子酸/单质还原剂/过氧化物共反应时），
    // 按液相沸点上限 T_eff 与键裂解能垒 ΔG‡ 计算半衰期；过渡金属氧化物在无溶剂固相接触下降低能垒 ΔΔG‡_cat ≈ 50 kJ/mol。
    let is_alkali_or_alkaline = |elems: &BTreeMap<String, f64>| -> bool {
        elems.keys().any(|k| matches!(k.as_str(), "Li" | "Na" | "K" | "Rb" | "Cs" | "Ca" | "Sr" | "Ba"))
    };
    let is_tm_oxide = |elems: &BTreeMap<String, f64>| -> bool {
        elems.contains_key("O")
            && elems.keys().any(|k| {
                matches!(k.as_str(), "Ti" | "V" | "Cr" | "Mn" | "Fe" | "Co" | "Ni" | "Cu" | "Mo" | "W")
            })
    };
    let has_reactive_coreactant = reactant_elems.iter().any(|(_, elems, _)| {
        // 单质（元素种类仅 1 种，如 H2/C/S/P/Al/Mg/Zn/Fe/Na/Cl2/Br2/I2）或含氢酸/过氧化物/氢化物
        if elems.len() == 1 {
            return true;
        }
        let has_h = elems.contains_key("H");
        let has_c = elems.contains_key("C");
        let o_cnt = elems.get("O").copied().unwrap_or(0.0);
        let h_cnt = elems.get("H").copied().unwrap_or(0.0);
        // 含氢强酸/还原剂/过氧化氢（排除纯水 H2O）
        if has_h && !(elems.len() == 2 && (h_cnt - 2.0).abs() < 1e-3 && (o_cnt - 1.0).abs() < 1e-3) {
            return true;
        }
        // 低价碳氧化物如 CO
        if has_c && elems.len() == 2 && (o_cnt - 1.0).abs() < 1e-3 {
            return true;
        }
        // 共价主族亲电卤化物（如 POCl3、SOCl2、PCl3、BBr3、SiCl4）：在液相中可直接发生亲核取代，禁止套用 165 kJ/mol 固相热裂解门控！
        let has_electrophilic_center = elems.contains_key("P")
            || elems.contains_key("S")
            || elems.contains_key("B")
            || elems.contains_key("Si")
            || elems.contains_key("C")
            || elems.contains_key("As");
        let has_cov_hal = elems.contains_key("Cl")
            || elems.contains_key("Br")
            || elems.contains_key("I");
        if !is_alkali_or_alkaline(elems) && has_electrophilic_center && has_cov_hal {
            return true;
        }
        false
    });
    if !has_reactive_coreactant {
        let metastable_barrier_kj: Option<(&str, f64)> = reactant_elems.iter().find_map(|(_, elems, _)| {
            if !is_alkali_or_alkaline(elems) {
                return None;
            }
            let o_cnt = elems.get("O").copied().unwrap_or(0.0);
            let n_cnt = elems.get("N").copied().unwrap_or(0.0);
            let has_hal = elems.contains_key("Cl") || elems.contains_key("Br") || elems.contains_key("I");
            if has_hal && o_cnt >= 3.9 {
                Some(("高卤酸盐 X–O 键热裂解", 210.0))
            } else if has_hal && o_cnt >= 2.9 {
                Some(("卤酸盐 X–O 键热裂解", 185.0))
            } else if n_cnt >= 0.9 && o_cnt >= 2.9 {
                Some(("硝酸盐 N–O 键热裂解", 200.0))
            } else if n_cnt >= 2.9 && o_cnt < 0.1 {
                Some(("叠氮盐 N–N 键热裂解", 165.0))
            } else {
                None
            }
        });
        if let Some((bond_label, base_barrier_kj)) = metastable_barrier_kj {
            let solv_lower = req.solvent.trim().to_lowercase();
            let is_neat = solv_lower.is_empty() || solv_lower == "neat";
            let solvent_bp_k: f64 = match solv_lower.as_str() {
                "water" => 373.15,
                "protic_alcohol" => 351.45,
                "anhydrous_thf" | "thf" => 339.15,
                "dcm" => 312.75,
                "acetonitrile" => 354.75,
                "dmf" => 426.15,
                "dmso" => 462.15,
                "toluene" => 383.75,
                _ => temp_k,
            };
            let t_eff = temp_k.min(solvent_bp_k).max(0.0);
            let has_tm_oxide_cat = is_neat
                && reactant_elems.iter().any(|(_, elems, _)| is_tm_oxide(elems));
            let eff_barrier_kj = if has_tm_oxide_cat {
                base_barrier_kj - 50.0
            } else {
                base_barrier_kj
            };
            // Eyring 速率常数 k = (kB*T/h) * exp(-ΔG‡ / RT)；T_eff -> 0 K 时半衰期自然趋于无穷大
            let ln_t_half = if t_eff <= 0.5 {
                f64::INFINITY
            } else {
                let ln_k = (2.08366e10_f64 * t_eff).ln() - (eff_barrier_kj * 1000.0) / (8.3144626 * t_eff);
                0.693147_f64.ln() - ln_k
            };
            // 半衰期 > 10^6 s (~11.6 天) 视为当前温度下动力学惰性
            if ln_t_half > (1.0e6_f64).ln() {
                let onset_t = ((eff_barrier_kj * 1000.0) / (8.3144626 * 36.5)).round();
                let dg_show = if all_reactants_found {
                    (delta_g * 10.0).round() / 10.0
                } else {
                    0.0
                };
                let diag = format!(
                    "Eyring 动力学评估：{bond_label}表观能垒 ΔG‡ ≈ {eff_barrier_kj:.0} kJ/mol，在有效温度 {t_eff:.0} K 下半衰期远超实验室尺度（估算起反应温度 T* ≈ {onset_t:.0} K）"
                );
                let has_energetic_salt = reactant_elems.iter().any(|(_, elems, _)| {
                    let o_cnt = elems.get("O").copied().unwrap_or(0.0);
                    let n_cnt = elems.get("N").copied().unwrap_or(0.0);
                    let has_hal = elems.contains_key("Cl") || elems.contains_key("Br") || elems.contains_key("I");
                    (n_cnt >= 2.9 && o_cnt < 0.1) || (has_hal && o_cnt >= 2.9)
                });
                let heat_advice = if has_energetic_salt {
                    "；严禁对叠氮/含能盐体系进行无溶剂高温加热（存在爆轰风险）"
                } else if !is_neat {
                    "，需无溶剂固相加热"
                } else {
                    ""
                };
                return Ok(InorganicEquilibriumResult {
                    mode: "nasa9_gem".to_string(),
                    reacted: false,
                    delta_g_kj: dg_show,
                    delta_h_kj: if all_reactants_found { (delta_h * 10.0).round() / 10.0 } else { 0.0 },
                    temp_k,
                    summary_zh: format!(
                        "热力学有利但当前条件（{temp_k:.0} K · {solv_lower}）下动力学惰性（ΔG‡ ≈ {eff_barrier_kj:.0} kJ/mol，估算起反应温度 ≥ {onset_t:.0} K{heat_advice}）"
                    ),
                    equation_text: String::new(),
                    products: Vec::new(),
                    diagnostics: vec![diag],
                    ..Default::default()
                });
            }
        }
    }

    let raw_moles: Vec<f64> = active.iter().map(|(_, m_p)| *m_p).collect();
    let scale = nice_stoich_scale(&raw_moles);
    active.sort_by(|a, b| a.0.phase.cmp(&b.0.phase).then(a.0.formula_ascii.cmp(&b.0.formula_ascii)));

    let mut products = Vec::with_capacity(active.len());
    let mut prod_gh: Vec<(f64, f64)> = Vec::with_capacity(active.len());
    for (sp, m_p) in active {
        let scaled = ((m_p * scale) * 1000.0).round() / 1000.0;
        let (df, smi, zh) = enrich_species_meta(provider, &sp.formula_ascii, &sp.phase);
        prod_gh.push((sp.g_kj, sp.h_kj));
        products.push(InorganicProductOutput {
            formula: sp.formula_ascii.clone(),
            display_formula: df,
            smiles: smi,
            name_zh: zh,
            phase: sp.phase.clone(),
            moles: scaled,
            delta_gf_kj: (sp.g_kj * 10.0).round() / 10.0,
        });
    }

    // 净消耗为 0 的输入物种视为未反应旁观者 / 多相催化剂（如哈伯法中的 Fe）
    let spectator_formulas: Vec<String> = r_map
        .keys()
        .filter(|h| net_r_map.get(*h).copied().unwrap_or(0.0) <= 1e-4)
        .cloned()
        .collect();

    let lhs_txt = net_r_map
        .iter()
        .filter(|&(_, &m_r)| m_r > 1e-4)
        .map(|(h, m_r)| {
            let s_m = ((m_r * scale) * 1000.0).round() / 1000.0;
            let (df, _, _) = enrich_species_meta(provider, h, "condensed");
            if (s_m - 1.0).abs() < 1e-3 {
                df
            } else {
                format!("{s_m} {df}")
            }
        })
        .collect::<Vec<_>>()
        .join(" + ");
    let rhs_txt = products
        .iter()
        .map(|p| {
            let ph_tag = if p.phase == "gas" { "(g)" } else if p.phase == "liquid" { "(l)" } else { "(s)" };
            if (p.moles - 1.0).abs() < 1e-3 {
                format!("{}{ph_tag}", p.display_formula)
            } else {
                format!("{} {}{ph_tag}", p.moles, p.display_formula)
            }
        })
        .collect::<Vec<_>>()
        .join(" + ");

    let dg_round = (delta_g * scale * 10.0).round() / 10.0;
    let dh_round = (delta_h * scale * 10.0).round() / 10.0;

    // 元素连通分量自动拆解：若多组分体系中存在元素完全互不交叉的独立反应（如合成氨 N2+3H2->2NH3 与助剂固相成相 K2O+Al2O3->2KAlO2），
    // 自动拆分展示各自独立配平式，避免助剂固相反应掩盖主气相/目标反应
    let mut sub_reaction_notes: Vec<String> = Vec::new();
    let mut sub_reactions: Vec<InorganicSubReaction> = Vec::new();
    {
        let consumed_r: Vec<(String, f64, BTreeMap<String, f64>)> = net_r_map
            .iter()
            .filter(|&(_, &m_r)| m_r > 1e-4)
            .filter_map(|(h, &m_r)| parse_formula_elements(h).map(|el| (h.clone(), m_r, el)))
            .collect();
        let prod_elems: Vec<(usize, BTreeMap<String, f64>)> = products
            .iter()
            .enumerate()
            .filter_map(|(i, p)| parse_formula_elements(&p.formula).map(|el| (i, el)))
            .collect();
        let mut elem_to_comp: HashMap<String, usize> = HashMap::new();
        let mut parent: Vec<usize> = Vec::new();
        let find_root = |parent: &mut Vec<usize>, mut x: usize| -> usize {
            while parent[x] != x {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            x
        };
        let ensure_elem = |map: &mut HashMap<String, usize>, parent: &mut Vec<usize>, e: &str| -> usize {
            if let Some(&id) = map.get(e) {
                id
            } else {
                let id = parent.len();
                parent.push(id);
                map.insert(e.to_string(), id);
                id
            }
        };
        for (_, _, el) in &consumed_r {
            let mut first: Option<usize> = None;
            for k in el.keys() {
                let id = ensure_elem(&mut elem_to_comp, &mut parent, k);
                if let Some(f) = first {
                    let rf = find_root(&mut parent, f);
                    let ri = find_root(&mut parent, id);
                    if rf != ri {
                        parent[ri] = rf;
                    }
                } else {
                    first = Some(id);
                }
            }
        }
        for (_, el) in &prod_elems {
            let mut first: Option<usize> = None;
            for k in el.keys() {
                let id = ensure_elem(&mut elem_to_comp, &mut parent, k);
                if let Some(f) = first {
                    let rf = find_root(&mut parent, f);
                    let ri = find_root(&mut parent, id);
                    if rf != ri {
                        parent[ri] = rf;
                    }
                } else {
                    first = Some(id);
                }
            }
        }
        let mut comp_groups: BTreeMap<usize, (Vec<(String, f64)>, Vec<usize>)> = BTreeMap::new();
        for (h, m_r, el) in &consumed_r {
            if let Some(first_el) = el.keys().next() {
                let root = find_root(&mut parent, elem_to_comp[first_el]);
                comp_groups.entry(root).or_default().0.push((h.clone(), *m_r));
            }
        }
        for (p_idx, el) in &prod_elems {
            if let Some(first_el) = el.keys().next() {
                let root = find_root(&mut parent, elem_to_comp[first_el]);
                comp_groups.entry(root).or_default().1.push(*p_idx);
            }
        }
        if comp_groups.len() >= 2 {
            // 优先展示含气相产物的子反应（如合成氨），再展示纯固相助剂/副反应
            let mut ordered: Vec<(bool, Vec<(String, f64)>, Vec<usize>)> = comp_groups
                .into_values()
                .filter(|(rs, ps)| !rs.is_empty() && !ps.is_empty())
                .map(|(rs, ps)| {
                    let has_gas = ps.iter().any(|&i| products[i].phase == "gas");
                    (has_gas, rs, ps)
                })
                .collect();
            ordered.sort_by(|a, b| b.0.cmp(&a.0));
            for (idx_g, (has_gas, rs, ps)) in ordered.into_iter().enumerate() {
                let mut sub_moles: Vec<f64> = rs.iter().map(|(_, m)| *m).collect();
                for &pi in &ps {
                    sub_moles.push(products[pi].moles / scale.max(1e-9));
                }
                let sub_scale = nice_stoich_scale(&sub_moles);
                let mut sub_r_formulas: Vec<String> = Vec::with_capacity(rs.len());
                let mut sub_r_coeffs: Vec<f64> = Vec::with_capacity(rs.len());
                let mut sub_r_g = 0.0;
                let mut sub_r_h = 0.0;
                let mut sub_r_all_found = true;
                let sub_lhs = rs
                    .iter()
                    .map(|(h, m)| {
                        let sm = ((*m * sub_scale) * 1000.0).round() / 1000.0;
                        sub_r_formulas.push(h.clone());
                        sub_r_coeffs.push(sm);
                        if let Some(&(rg, rh)) = r_thermo_map.get(h) {
                            sub_r_g += rg * sm;
                            sub_r_h += rh * sm;
                        } else {
                            sub_r_all_found = false;
                        }
                        let (df, _, _) = enrich_species_meta(provider, h, "condensed");
                        if (sm - 1.0).abs() < 1e-3 { df } else { format!("{sm} {df}") }
                    })
                    .collect::<Vec<_>>()
                    .join(" + ");
                let mut sub_prods: Vec<InorganicProductOutput> = Vec::with_capacity(ps.len());
                let mut sub_p_g = 0.0;
                let mut sub_p_h = 0.0;
                let sub_rhs = ps
                    .iter()
                    .map(|&pi| {
                        let p = &products[pi];
                        let sm = ((p.moles / scale.max(1e-9) * sub_scale) * 1000.0).round() / 1000.0;
                        let (pg, ph) = prod_gh[pi];
                        sub_p_g += pg * sm;
                        sub_p_h += ph * sm;
                        let mut sp_out = p.clone();
                        sp_out.moles = sm;
                        sub_prods.push(sp_out);
                        let ph_tag = if p.phase == "gas" { "(g)" } else if p.phase == "liquid" { "(l)" } else { "(s)" };
                        if (sm - 1.0).abs() < 1e-3 {
                            format!("{}{ph_tag}", p.display_formula)
                        } else {
                            format!("{sm} {}{ph_tag}", p.display_formula)
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" + ");
                let sub_dg = if sub_r_all_found {
                    ((sub_p_g - sub_r_g) * 10.0).round() / 10.0
                } else {
                    0.0
                };
                let sub_dh = if sub_r_all_found {
                    ((sub_p_h - sub_r_h) * 10.0).round() / 10.0
                } else {
                    0.0
                };
                let eq_text = format!("{sub_lhs} -> {sub_rhs}");
                sub_reaction_notes.push(format!("({}) {eq_text}", idx_g + 1));
                sub_reactions.push(InorganicSubReaction {
                    equation_text: eq_text,
                    reactant_formulas: sub_r_formulas,
                    reactant_coeffs: sub_r_coeffs,
                    products: sub_prods,
                    delta_g_kj: sub_dg,
                    delta_h_kj: sub_dh,
                    has_gas_product: has_gas,
                });
            }
        }
    }

    let cond_tag = if (pressure_bar - 1.0).abs() > 1e-3 {
        format!("{temp_k:.0} K · {pressure_bar} bar")
    } else {
        format!("{temp_k:.0} K")
    };
    let sub_suffix = if !sub_reaction_notes.is_empty() {
        format!("；拆解独立子反应：{}", sub_reaction_notes.join(" ； "))
    } else {
        String::new()
    };
    let summary_zh = if !all_reactants_found {
        format!(
            "NASA9 吉布斯自由能最小化求解（{cond_tag}，{n} 个热力学候选物种）：部分反应物（{}）缺失标准 ΔGf° 数据，仅输出产物方向与化学计量{sub_suffix}",
            missing_reactants.join("、")
        )
    } else if used_thermo_estimator {
        format!(
            "NASA9 吉布斯自由能最小化求解（{cond_tag}，{n} 个热力学候选物种，已启用水相离子/水合物热力学估算器）：总 ΔrG ≈ {dg_round:+.1} kJ/mol，总 ΔrH ≈ {dh_round:+.1} kJ/mol{sub_suffix}"
        )
    } else if used_fallback_baseline {
        format!(
            "NASA9 吉布斯自由能最小化求解（{cond_tag}，{n} 个热力学候选物种，已补充离线标准 ΔGf°(298) 数据表）：总 ΔrG = {dg_round:+.1} kJ/mol，总 ΔrH = {dh_round:+.1} kJ/mol{sub_suffix}"
        )
    } else {
        format!(
            "NASA9 吉布斯自由能最小化求解（{cond_tag}，{n} 个热力学候选物种）：总 ΔrG = {dg_round:+.1} kJ/mol，总 ΔrH = {dh_round:+.1} kJ/mol{sub_suffix}"
        )
    };
    let mut diagnostics = vec![format!(
        "NASA9 GEM 两阶段单纯形严格配平（{} 种元素，{n} 种候选态）",
        elem_keys.len()
    )];
    if !sub_reaction_notes.is_empty() {
        diagnostics.push(format!("检测到 {} 个元素互不交叉的独立子反应：{}", sub_reaction_notes.len(), sub_reaction_notes.join(" ； ")));
    }
    if used_thermo_estimator {
        diagnostics.push("已通过水相离子加和/结晶水增量热力学估算器补齐反应物基线（ΔrG 为估算值）".to_string());
    }
    if used_fallback_baseline {
        diagnostics.push("已补充离线标准 ΔGf°(298) 数据表（thermo_supplement.json）计算 ΔrG".to_string());
    }
    if !all_reactants_found {
        diagnostics.push(format!(
            "注意：反应物 {} 在热力学表中缺失标准 ΔGf° 数据",
            missing_reactants.join(", ")
        ));
    }
    Ok(InorganicEquilibriumResult {
        mode: "nasa9_gem".to_string(),
        reacted: true,
        delta_g_kj: dg_round,
        delta_h_kj: dh_round,
        temp_k,
        summary_zh,
        equation_text: format!("{lhs_txt} -> {rhs_txt}"),
        products,
        diagnostics,
        sub_reactions,
        spectator_formulas,
    })
}


pub fn sweep_inorganic_equilibrium_with_provider(
    provider: &dyn InorganicDataProvider,
    req: &InorganicSweepRequest,
) -> Result<InorganicSweepResult, String> {
    let t_min = req.t_min_k.clamp(0.0, 9999.0);
    let t_max = req.t_max_k.clamp(t_min + 1.0, 9999.0);
    let steps = req.steps.clamp(5, 35);
    let pressure_bar = req.pressure_bar.unwrap_or(1.0).clamp(1e-4, 1e4);

    let mut points = Vec::with_capacity(steps);
    let mut keys_set: BTreeMap<String, ()> = BTreeMap::new();
    let mut mode_seen = String::from("nasa9_gem");

    for idx in 0..steps {
        let frac = if steps > 1 {
            idx as f64 / (steps - 1) as f64
        } else {
            0.0
        };
        let temp_k = ((t_min + (t_max - t_min) * frac) * 10.0).round() / 10.0;
        let single_req = InorganicEquilibriumRequest {
            reactants: req.reactants.clone(),
            temp_k,
            solvent: req.solvent.clone(),
            pressure_bar: Some(pressure_bar),
        };
        let res = solve_equilibrium_with_provider(provider, &single_req)?;
        if idx == 0 && res.mode != "none" {
            mode_seen = res.mode.clone();
        } else if res.reacted {
            mode_seen = res.mode.clone();
        }

        let mut species = Vec::new();
        let mut gas_moles = 0.0;
        if res.reacted && !res.products.is_empty() {
            for p in &res.products {
                let key = if p.display_formula.is_empty() {
                    p.formula.clone()
                } else {
                    p.display_formula.clone()
                };
                keys_set.insert(key, ());
                if p.phase.eq_ignore_ascii_case("gas") || p.phase.eq_ignore_ascii_case("g") {
                    gas_moles += p.moles;
                }
                species.push(InorganicSweepSpeciesPoint {
                    formula: p.formula.clone(),
                    display_formula: p.display_formula.clone(),
                    name_zh: p.name_zh.clone(),
                    phase: p.phase.clone(),
                    moles: p.moles,
                });
            }
        } else {
            for r in &req.reactants {
                let df = r.formula.trim().to_string();
                let key = if df.is_empty() { r.title.clone() } else { df.clone() };
                if !key.is_empty() {
                    keys_set.insert(key.clone(), ());
                }
                let m = if r.moles.is_finite() && r.moles > 0.0 {
                    r.moles
                } else {
                    1.0
                };
                species.push(InorganicSweepSpeciesPoint {
                    formula: key.clone(),
                    display_formula: key,
                    name_zh: if r.title.trim().is_empty() {
                        r.formula.clone()
                    } else {
                        r.title.clone()
                    },
                    phase: "condensed".to_string(),
                    moles: m,
                });
            }
        }

        points.push(InorganicSweepPoint {
            temp_k,
            delta_g_kj: res.delta_g_kj,
            delta_h_kj: res.delta_h_kj,
            gas_moles: (gas_moles * 1000.0).round() / 1000.0,
            reacted: res.reacted,
            species,
        });
    }

    let mut transition_temp_k = None;
    for w in points.windows(2) {
        let (a, b) = (&w[0], &w[1]);
        if !a.reacted && b.reacted {
            let dg_span = a.delta_g_kj - b.delta_g_kj;
            let t_cross = if a.delta_g_kj >= 0.0 && b.delta_g_kj <= 0.0 && dg_span.abs() > 1e-6 {
                a.temp_k + (b.temp_k - a.temp_k) * (a.delta_g_kj / dg_span)
            } else {
                0.5 * (a.temp_k + b.temp_k)
            };
            transition_temp_k = Some((t_cross * 10.0).round() / 10.0);
            break;
        }
    }

    let summary_zh = match transition_temp_k {
        Some(tc) => format!(
            "在 P = {pressure_bar:.2} bar 下扫描 {t_min:.0}–{t_max:.0} K（{steps} 点），检测到热力学相变/反应拐点 T* ≈ {tc:.1} K"
        ),
        None => format!(
            "在 P = {pressure_bar:.2} bar 下完成 {t_min:.0}–{t_max:.0} K 连续热力学平衡扫描（{steps} 点）"
        ),
    };

    Ok(InorganicSweepResult {
        mode: mode_seen,
        pressure_bar,
        transition_temp_k,
        species_keys: keys_set.into_keys().collect(),
        points,
        summary_zh,
    })
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_parenthesized_and_subscript_formulas() {
        let m = parse_formula_elements("Ca(OH)₂").expect("valid formula");
        assert_eq!(m["Ca"], 1.0);
        assert_eq!(m["O"], 2.0);
        assert_eq!(m["H"], 2.0);
        assert!(parse_formula_elements("e-").is_none());
        assert!(parse_formula_elements("Fe+").is_none());
    }

    #[test]
    fn halogen_plus_azide_redox_builtin_provider() {
        let req = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "Br2".into(),
                    smiles: "BrBr".into(),
                    moles: 1.0,
                    title: "液溴".into(),
                    ..Default::default()
                },
                InorganicReactantInput {
                    formula: "NaN3".into(),
                    smiles: "[Na+].[N-]=[N+]=[N-]".into(),
                    moles: 1.0,
                    title: "叠氮化钠".into(),
                    ..Default::default()
                },
            ],
            temp_k: 298.15,
            solvent: "acetonitrile".into(),
            pressure_bar: Some(1.0),
        };
        let res = solve_equilibrium_with_provider(&BuiltinInorganicProvider, &req).expect("ok");
        assert!(res.reacted);
        assert!(res.delta_g_kj < -800.0);
        assert_eq!(res.products.len(), 2);
    }

    #[test]
    fn aqueous_sweep_builtin_provider() {
        let req_aq = InorganicSweepRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "Fe".into(),
                    smiles: "[Fe]".into(),
                    moles: 1.0,
                    title: "铁".into(),
                    ..Default::default()
                },
                InorganicReactantInput {
                    formula: "CuSO4".into(),
                    smiles: "[Cu+2].[O-]S(=O)(=O)[O-]".into(),
                    moles: 1.0,
                    title: "硫酸铜".into(),
                    ..Default::default()
                },
            ],
            t_min_k: 280.0,
            t_max_k: 360.0,
            steps: 5,
            pressure_bar: Some(1.0),
            solvent: "water".into(),
        };
        let aq_sweep = sweep_inorganic_equilibrium_with_provider(&BuiltinInorganicProvider, &req_aq).expect("ok");
        assert_eq!(aq_sweep.points.len(), 5);
        assert!(aq_sweep.points.iter().all(|p| p.reacted));
    }
}
