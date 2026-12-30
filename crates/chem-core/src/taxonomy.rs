//! Pure-Rust four-axis orthogonal substance taxonomy classifier (`taxonomy`).
//!
//! Single source of truth for `src/kernel/substanceTaxonomy.ts`.
//! Classifies any substance entry into:
//! - Domain (`单质` | `无机物` | `有机物` | `混合物`) + `domainSub`
//! - Roles (multi-select subset of 7 roles) + `roleSubs`
//! - Ambient phase at 298 K, 1 bar (`g` | `l` | `s` | `aq`)
//!
//! Zero `.unwrap()` in production paths.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxonomyInput {
    pub name_zh: String,
    pub name_en: String,
    pub formula: String,
    pub category: String,
    #[serde(default)]
    pub smiles: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub typical_uses: String,
    #[serde(default)]
    pub mp_c: String,
    #[serde(default)]
    pub bp_c: String,
    #[serde(default)]
    pub mw: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxonomyOutput {
    pub domain: String,
    pub domain_sub: String,
    pub roles: Vec<String>,
    pub role_subs: BTreeMap<String, Vec<String>>,
    pub state_298_k: String,
}

const VALID_ELEMENTS: &[&str] = &[
    "H","He","Li","Be","B","C","N","O","F","Ne","Na","Mg","Al","Si","P","S","Cl","Ar",
    "K","Ca","Sc","Ti","V","Cr","Mn","Fe","Co","Ni","Cu","Zn","Ga","Ge","As","Se","Br","Kr",
    "Rb","Sr","Y","Zr","Nb","Mo","Tc","Ru","Rh","Pd","Ag","Cd","In","Sn","Sb","Te","I","Xe",
    "Cs","Ba","La","Ce","Pr","Nd","Pm","Sm","Eu","Gd","Tb","Dy","Ho","Er","Tm","Yb","Lu",
    "Hf","Ta","W","Re","Os","Ir","Pt","Au","Hg","Tl","Pb","Bi","Po","At","Rn",
    "Fr","Ra","Ac","Th","Pa","U","Np","Pu",
];

fn is_valid_elem(sym: &str) -> bool {
    VALID_ELEMENTS.contains(&sym)
}

fn is_noble_gas(sym: &str) -> bool {
    matches!(sym, "He" | "Ne" | "Ar" | "Kr" | "Xe" | "Rn")
}

fn is_nonmetal(sym: &str) -> bool {
    matches!(sym, "H" | "B" | "C" | "N" | "O" | "F" | "Si" | "P" | "S" | "Cl" | "As" | "Se" | "Br" | "Te" | "I" | "At")
}

fn is_metal(sym: &str) -> bool {
    is_valid_elem(sym) && !is_noble_gas(sym) && !is_nonmetal(sym)
}

fn is_known_gas(formula: &str) -> bool {
    matches!(
        formula,
        "H2"|"He"|"N2"|"O2"|"F2"|"Ne"|"Cl2"|"Ar"|"Kr"|"Xe"|"O3"
        |"CO"|"CO2"|"NO"|"NO2"|"N2O"|"N2O3"|"SO2"|"H2S"|"NH3"
        |"HCl"|"ClH"|"HBr"|"BrH"|"HI"|"IH"|"HF"|"FH"
        |"CH4"|"C2H6"|"C2H4"|"C2H2"|"C3H8"|"C3H6"|"C4H10"|"C4H8"
        |"PH3"|"SiH4"|"B2H6"|"SF6"|"BF3"|"COCl2"|"CCl2O"|"CF4"|"CH3Cl"|"CH3F"
    )
}

fn is_inorganic_carbon(formula: &str) -> bool {
    matches!(
        formula,
        "CO"|"CO2"|"CS2"|"COCl2"|"CCl2O"|"H2CO3"|"CH2O3"|"HCN"|"CHN"|"HSCN"|"CHNS"|"HOCN"
        |"Na2CO3"|"CNa2O3"|"NaHCO3"|"CHNaO3"|"K2CO3"|"CK2O3"|"KHCO3"|"CHKO3"|"CaCO3"|"CCaO3"
        |"BaCO3"|"MgCO3"|"Li2CO3"|"Cs2CO3"|"NH4HCO3"|"(NH4)2CO3"
        |"NaCN"|"CNaN"|"KCN"|"CKN"|"KSCN"|"CKNS"|"NaSCN"|"NH4SCN"|"CaC2"|"SiC"|"WC"
    )
}

pub fn normalize_ascii_formula(formula: &str) -> String {
    let mut out = String::with_capacity(formula.len());
    for ch in formula.chars() {
        if ch.is_whitespace() {
            continue;
        }
        let mapped = match ch {
            '₀' => '0', '₁' => '1', '₂' => '2', '₃' => '3', '₄' => '4',
            '₅' => '5', '₆' => '6', '₇' => '7', '₈' => '8', '₉' => '9',
            other => other,
        };
        out.push(mapped);
    }
    out
}

pub fn extract_unique_elements(formula: &str) -> Vec<String> {
    let plain = normalize_ascii_formula(formula);
    let mut stripped = String::with_capacity(plain.len());
    let chars: Vec<char> = plain.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '(' {
            let rest: String = chars[i..].iter().collect();
            let rl = rest.to_lowercase();
            if rl.starts_with("(aq") || rl.starts_with("(in") {
                if let Some(close) = rest.find(')') {
                    i += rest[..=close].chars().count();
                    continue;
                }
            }
        }
        if matches!(chars[i], '⁺' | '⁻' | '+' | '-') {
            i += 1;
            continue;
        }
        stripped.push(chars[i]);
        i += 1;
    }

    let sb = stripped.as_bytes();
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    let mut j = 0usize;
    while j < sb.len() {
        if sb[j].is_ascii_uppercase() {
            let sym = if j + 1 < sb.len() && sb[j + 1].is_ascii_lowercase() {
                let s2 = &stripped[j..j + 2];
                if is_valid_elem(s2) {
                    j += 2;
                    s2
                } else {
                    let s1 = &stripped[j..j + 1];
                    j += 1;
                    s1
                }
            } else {
                let s1 = &stripped[j..j + 1];
                j += 1;
                s1
            };
            if is_valid_elem(sym) && seen.insert(sym.to_string()) {
                out.push(sym.to_string());
            }
        } else {
            j += 1;
        }
    }
    out
}

fn any_in(text: &str, keys: &[&str]) -> bool {
    keys.iter().any(|k| text.contains(k))
}

fn any_in_ci(lower: &str, keys: &[&str]) -> bool {
    keys.iter().any(|k| lower.contains(k))
}

fn starts_with_any(text: &str, prefixes: &[&str]) -> bool {
    prefixes.iter().any(|p| text.starts_with(p))
}

fn parse_temp_c(raw: &str) -> Option<f64> {
    let s = raw.trim();
    if s.is_empty() || s == "—" || s == "-" || any_in_ci(&s.to_lowercase(), &["分解", "未知", "n/a"]) {
        return None;
    }
    let bytes = s.as_bytes();
    let mut start = None;
    for (i, &b) in bytes.iter().enumerate() {
        if b.is_ascii_digit() || ((b == b'-' || b == b'+') && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit()) {
            start = Some(i);
            break;
        }
    }
    let st = start?;
    let mut end = st + 1;
    let mut seen_dot = false;
    while end < bytes.len() {
        let b = bytes[end];
        if b.is_ascii_digit() {
            end += 1;
        } else if b == b'.' && !seen_dot {
            seen_dot = true;
            end += 1;
        } else {
            break;
        }
    }
    s[st..end].parse::<f64>().ok().filter(|v| v.is_finite())
}

fn is_explicit_pure_zh(zh_trim: &str, name_primary_lower: &str) -> bool {
    let core = zh_trim.strip_prefix("无水").unwrap_or(zh_trim);
    matches!(core, "过氧化氢" | "甲醛" | "氨" | "碳酸" | "氯化氢" | "溴化氢" | "碘化氢" | "氟化氢")
        && !any_in_ci(name_primary_lower, &["溶液", "水溶液", "(aq"])
}

pub fn is_strict_elemental_core(name_zh: &str, name_en: &str, formula: &str) -> bool {
    let name_l = format!("{name_zh} {name_en}").to_lowercase();
    if any_in_ci(
        &name_l,
        &[
            "溶液", "水溶液", "混合物", "王水", "氨水", "盐酸", "双氧水", "钯碳",
            "pd/c", "合金", "石油醚", "in hexane", "in thf", "in toluene", "in ether", "in water", "(aq",
        ],
    ) {
        return false;
    }
    let els = extract_unique_elements(formula);
    if els.len() != 1 {
        return false;
    }
    let ft = formula.trim();
    if ft.contains('⁺') || ft.contains('⁻') || ft.ends_with('+') || ft.ends_with('-') {
        return false;
    }
    true
}

fn is_aqueous_marker(name_all_lower: &str, zh_trim: &str) -> bool {
    zh_trim == "盐酸"
        || any_in_ci(
            name_all_lower,
            &[
                "(aq", "(aqueous", "水溶液", "氨水", "浓盐酸", "稀盐酸", "盐酸溶液",
                "浓硝酸", "稀硝酸", "硝酸溶液", "浓硫酸", "稀硫酸", "硫酸溶液",
                "稀磷酸", "稀醋酸", "稀乙酸", "氢氟酸", "氢氧化钠溶液", "氢氧化钾溶液",
                "碳酸钠溶液", "碳酸氢钠溶液", "氯化钠溶液", "饱和食盐水", "生理盐水",
                "盐水", "澄清石灰水", "双氧水", "过氧化氢溶液", "王水", "食人鱼",
                "铬酸洗液", "洗液", "蚀刻液", "斐林", "本尼迪克特", "银氨", "托伦斯",
                "溴水", "碘水", "缓冲液", "pbs", "tae", "tbe", "tris-hcl", "福尔马林",
                "次氯酸钠溶液", "漂白液", "84消毒液", "aqueous", "buffer solution",
                "brine", "saline", "aqua regia", "formalin", "ammonia solution",
                "hydrochloric acid solution",
            ],
        )
}

fn classify_domain_and_sub(e: &TaxonomyInput, els: &[String], f_plain: &str) -> (&'static str, &'static str) {
    let name_primary = format!("{} {}", e.name_zh, e.name_en);
    let name_p_l = name_primary.to_lowercase();
    let name_f_l = format!("{name_primary} {}", e.formula).to_lowercase();
    let zh_trim = e.name_zh.trim();

    if !is_explicit_pure_zh(zh_trim, &name_p_l) {
        if any_in_ci(&name_f_l, &["双氧水", "过氧化氢溶液", "王水", "食人鱼", "piranha", "铬酸洗液", "洗液", "蚀刻液", "斐林", "fehling", "本尼迪克特", "benedict", "银氨", "托伦斯", "tollens", "溴水", "碘水", "碘酒", "碘酊", "卢卡斯", "lucas", "次氯酸钠溶液", "漂白液", "84消毒液", "石蕊试液", "aqua regia"])
            || (name_f_l.contains("高锰酸钾") && name_f_l.contains("溶液"))
            || (name_f_l.contains("酚酞") && name_f_l.contains("溶液"))
        {
            return ("混合物", "氧化、蚀刻与显色液");
        }
        if is_aqueous_marker(&name_f_l, zh_trim) {
            return ("混合物", "酸碱与盐水溶液");
        }
        if any_in_ci(&name_f_l, &["福尔马林", "formalin", "石油醚", "petroleum ether", "75% 乙醇", "75%乙醇", "医用酒精", "食醋", "白醋", "bh3·thf", "bh3•thf", "in hexane", "in hexanes", "in thf", "in toluene", "in ether", "in diethyl ether", "in dmf", "in dmso", "in meoh", "in etoh", "in dcm", "in ch2cl2", "in water", "混合溶剂", "汽油", "煤油", "柴油", "松节油"])
            || (name_f_l.contains("溶液") && any_in_ci(&name_f_l, &["正丁基锂", "甲基锂", "格氏", "溴化镁", "硼烷", "dibal", "二异丁基氢化铝", "甲醇钠", "乙醇钠", "非水"]))
        {
            return ("混合物", "有机与非水试剂溶液");
        }
        if any_in_ci(&name_f_l, &["钯碳", "pd/c", "铂碳", "pt/c", "雷尼镍", "raney ni", "碱石灰", "soda lime", "铝热剂", "thermite", "空气", "合成气", "水煤气", "保护气", "混合气", "合金", "焊锡", "黄铜", "青铜", "不锈钢", "混合物", "mixture", "syngas", "dry air"]) {
            return ("混合物", "固体与气体混合物");
        }
    }

    if is_strict_elemental_core(&e.name_zh, &e.name_en, &e.formula) {
        let el = els.first().map(|s| s.as_str()).unwrap_or("");
        if is_noble_gas(el) { return ("单质", "稀有气体"); }
        if is_nonmetal(el) { return ("单质", "非金属"); }
        return ("单质", "金属");
    }

    let has_c = els.iter().any(|x| x == "C");
    let has_h = els.iter().any(|x| x == "H");
    let has_metal = els.iter().any(|x| is_metal(x));
    let is_coord = any_in_ci(&name_f_l, &["配合物", "络合物", "铁氰化", "亚铁氰化", "二茂铁", "ferrocene", "pd(pph3", "grubbs", "wilkinson", "edta", "乙酰丙酮"])
        || (e.formula.contains('[') && e.formula.contains('('));
    let inorg_c = is_inorganic_carbon(f_plain)
        || starts_with_any(zh_trim, &["一氧化碳", "二氧化碳", "碳酸", "碳酸氢", "氰化", "硫氰酸", "光气", "二硫化碳", "碳化"])
        || (has_c && !has_h && !e.smiles.chars().any(|c| c.is_ascii_lowercase())
            && els.iter().all(|x| matches!(x.as_str(), "C" | "O" | "S" | "N") || is_metal(x)));

    if !has_c || inorg_c || (is_coord && !any_in_ci(&name_p_l, &["锂", "镁", "铝", "格氏", "grignard", "buli", "dibal"])) {
        if is_coord { return ("无机物", "配位化合物"); }
        if any_in_ci(&name_p_l, &["氢氧化", "hydroxide"]) { return ("无机物", "无机碱"); }
        let is_salt = has_metal || any_in_ci(&name_p_l, &["铵", "ammonium"]) || zh_trim.ends_with('盐') || any_in(zh_trim, &["氢钠", "氢钾", "氢钙", "氢铵", "氢钡", "氢镁"]);
        if !is_salt && (zh_trim.ends_with('酸') || name_p_l.trim().ends_with("acid")) {
            return ("无机物", "无机酸");
        }
        if !is_salt && (any_in_ci(&name_p_l, &["氧化", "过氧化", "超氧化", "oxide", "peroxide"]) || (els.len() == 2 && els.iter().any(|x| x == "O") && !has_h)) {
            return ("无机物", "氧化物与过氧化物");
        }
        if is_salt || any_in(zh_trim, &["氯化", "溴化", "碘化", "氟化", "硫酸", "硝酸", "碳酸", "磷酸", "氰化", "硫氰酸", "高锰酸", "重铬酸", "氯酸", "次氯酸"]) {
            return ("无机物", "无机盐");
        }
        return ("无机物", "氢化物与非金属共价物");
    }

    let smi = &e.smiles;
    if has_metal || zh_trim.ends_with('盐') || zh_trim.ends_with('钠') || zh_trim.ends_with('钾') || zh_trim.ends_with('锂') || zh_trim.ends_with('镁') || zh_trim.ends_with('铵')
        || any_in_ci(&name_p_l, &["hatu", "hbtu", "tbtu", "pybop", "格氏", "grignard", "buli", "lda", "lihmds", "dibal", "离子液体"])
    {
        return ("有机物", "有机盐与金属有机");
    }
    if any_in_ci(&name_p_l, &["酸", "羧酸", "磺酸", "膦酸", "酐", "酰氯", "酰溴", "酯", "酰胺", "内酯", "内酰胺", "dmf", "dmac", "nmp", "carboxylic", "ester", "amide", "anhydride"])
        || any_in(smi, &["C(=O)O", "C(=O)N", "C(=O)Cl", "C(=O)Br", "S(=O)(=O)O", "S(=O)(=O)N", "S(=O)(=O)Cl"])
    {
        return ("有机物", "羧酸及衍生物");
    }
    if any_in_ci(&name_p_l, &["醌", "quinone"]) { return ("有机物", "醛酮醌"); }
    if any_in_ci(&name_p_l, &["腈", "异氰酸", "异硫氰酸", "nitrile", "cyanide", "acetonitrile"]) || smi.contains("C#N") {
        return ("有机物", "胺腈与含氮类");
    }
    if any_in_ci(&name_p_l, &["醛", "酮", "aldehyde", "ketone", "acetone"]) || smi.contains("C(=O)") || smi.contains("C=O") || smi.contains("O=C") {
        return ("有机物", "醛酮醌");
    }
    if any_in_ci(&name_p_l, &["吡啶", "呋喃", "噻吩", "吡咯", "咪唑", "噻唑", "噁唑", "吲哚", "喹啉", "嘧啶", "哌啶", "吗啉", "thf", "吡唑", "三唑", "pyridine", "furan", "pyrrole", "imidazole", "indole", "quinoline"])
        || smi.chars().any(|c| matches!(c, 'n' | 'o' | 's'))
    {
        return ("有机物", "杂环");
    }
    if any_in_ci(&name_p_l, &["胺", "亚胺", "肼", "羟胺", "苯胺", "dbu", "dbn", "dmap", "dipea", "tea", "amine", "aniline", "hydrazine"])
        || (smi.contains('N') && !smi.contains("[N+](=O)[O-]"))
    {
        return ("有机物", "胺腈与含氮类");
    }
    if any_in_ci(&name_p_l, &["醇", "酚", "硫醇", "醚", "硫醚", "亚砜", "砜", "dmso", "phenol", "alcohol", "ether", "thiol"])
        || smi.contains('O') || smi.contains('S')
    {
        return ("有机物", "醇酚醚与硫化物");
    }
    if any_in_ci(&name_p_l, &["氯", "溴", "碘", "氟", "硝基", "卤", "chloro", "bromo", "iodo", "fluoro", "nitro"])
        || any_in(smi, &["F", "Cl", "Br", "I", "[N+](=O)"])
    {
        return ("有机物", "卤代与硝基");
    }
    ("有机物", "烃类")
}

fn infer_state_298k(e: &TaxonomyInput, domain: &str, els: &[String], f_plain: &str) -> &'static str {
    let name_p = format!("{} {}", e.name_zh, e.name_en);
    let name_p_l = name_p.to_lowercase();
    let name_a_l = format!("{name_p} {}", e.formula).to_lowercase();
    let zh_trim = e.name_zh.trim();
    if !is_explicit_pure_zh(zh_trim, &name_p_l) && is_aqueous_marker(&name_a_l, zh_trim) {
        return "aq";
    }
    if domain == "混合物" {
        if any_in_ci(&name_a_l, &["空气", "水煤气", "合成气", "保护气", "混合气", "syngas", "dry air"]) { return "g"; }
        if any_in_ci(&name_a_l, &["钯碳", "pd/c", "铂碳", "pt/c", "雷尼镍", "raney ni", "碱石灰", "soda lime", "铝热剂", "thermite", "合金", "焊锡", "黄铜", "青铜", "不锈钢"]) { return "s"; }
        return "l";
    }
    if is_known_gas(f_plain) { return "g"; }
    let mp = parse_temp_c(&e.mp_c);
    let bp = parse_temp_c(&e.bp_c);
    if let Some(b) = bp { if b < 25.0 { return "g"; } }
    if let Some(m) = mp { if m > 25.0 { return "s"; } }
    if mp.is_some() { return "l"; }
    if domain == "单质" {
        if let Some(el) = els.first() {
            if is_noble_gas(el) || matches!(el.as_str(), "H" | "N" | "O" | "F" | "Cl") { return "g"; }
            if matches!(el.as_str(), "Br" | "Hg") { return "l"; }
            return "s";
        }
    }
    if (name_p_l.contains("气体") || name_p_l.trim().ends_with("gas")) && !any_in(&name_p, &["脱气", "气体保护"]) {
        return "g";
    }
    if els.iter().any(|x| is_metal(x)) || zh_trim.ends_with('盐') || any_in_ci(&name_p_l, &["铵", "ammonium", "明矾"]) || zh_trim.ends_with("氧化物") || zh_trim.ends_with("氢氧化物") {
        return "s";
    }
    if domain == "无机物" {
        if any_in_ci(&name_a_l, &["过氧化氢", "硫酸", "硝酸", "磷酸", "氯磺酸", "发烟", "液溴", "氯化亚砜", "三氯氧磷", "三氯化磷", "四氯化钛", "四氯化锡", "四氯化硅", "二硫化碳", "h2o", "h2o2", "socl2", "pcl3", "pocl3", "ticl4", "sncl4", "sicl4", "cs2"]) || zh_trim.ends_with('水') {
            return "l";
        }
        return "s";
    }
    if e.category == "溶剂" || starts_with_any(zh_trim, &["甲醇","乙醇","正丙醇","异丙醇","正丁醇","叔丁醇","乙二醇","丙三醇","丙酮","丁酮","乙腈","乙酸","甲酸","三氟乙酸","苯","甲苯","二甲苯","乙醚","四氢呋喃","二氧六环","二氯甲烷","氯仿","四氯化碳","正己烷","正戊烷","环己烷","乙酸乙酯","二甲基亚砜","二甲基甲酰胺","吡啶","苯胺","液"]) {
        return "l";
    }
    let mw = if e.mw.is_finite() { e.mw } else { 0.0 };
    if mw >= 175.0 || (mw >= 110.0 && any_in(zh_trim, &["酸", "酚", "醌", "糖", "尿素", "酰胺", "磺", "氨基酸", "维生素", "苷", "碱", "醇", "皂", "蜡", "脂"])) {
        return "s";
    }
    if mw > 0.0 && mw < 145.0 { "l" } else { "s" }
}

pub fn classify_substance_core(e: &TaxonomyInput) -> TaxonomyOutput {
    let f_plain = normalize_ascii_formula(&e.formula);
    let els = extract_unique_elements(&e.formula);
    let (domain, domain_sub) = classify_domain_and_sub(e, &els, &f_plain);
    let state_298_k = infer_state_298k(e, domain, &els, &f_plain);

    let mut roles: Vec<String> = Vec::new();
    let mut role_subs: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let add_role = |roles: &mut Vec<String>, role_subs: &mut BTreeMap<String, Vec<String>>, role: &str, sub: &str| {
        if !roles.iter().any(|r| r == role) {
            roles.push(role.to_string());
        }
        let arr = role_subs.entry(role.to_string()).or_default();
        if !arr.iter().any(|s| s == sub) {
            arr.push(sub.to_string());
        }
    };

    let name_p = format!("{} {}", e.name_zh, e.name_en);
    let name_p_l = name_p.to_lowercase();
    let name_all_l = format!("{name_p} {}", e.aliases.join(" ")).to_lowercase();
    let full_l = format!("{name_p} {}", e.typical_uses).to_lowercase();
    let zh_trim = e.name_zh.trim();
    let is_stub = any_in(&e.typical_uses, &["开源化学库自动收录词条", "暂无手工整理用途"]);
    let has_metal = els.iter().any(|x| is_metal(x));
    let is_salt = zh_trim.ends_with('盐') || any_in(zh_trim, &["氢钠", "氢钾", "氢钙", "氢铵"]);

    let is_water = matches!(zh_trim, "纯水" | "去离子水" | "蒸馏水" | "超纯水" | "重水" | "水")
        || matches!(e.name_en.trim().to_lowercase().as_str(), "water" | "deionized water" | "distilled water" | "heavy water")
        || f_plain == "H2O";
    if e.category == "溶剂" || is_water || any_in(&e.typical_uses, &["极性质子溶剂", "极性非质子溶剂", "非极性溶剂", "常用溶剂", "有机溶剂", "通用溶剂"]) {
        if is_water || any_in_ci(&full_l, &["极性质子", "甲醇", "乙醇", "异丙醇", "水", "乙酸", "甲酸", "乙二醇", "丙三醇", "正丁醇", "叔丁醇"]) {
            add_role(&mut roles, &mut role_subs, "溶剂", "极性质子");
        } else if any_in_ci(&full_l, &["极性非质子", "dmso", "dmf", "dmac", "nmp", "乙腈", "丙酮", "thf", "四氢呋喃", "乙酸乙酯", "二氧六环", "硝基甲烷", "碳酸丙烯酯"]) {
            add_role(&mut roles, &mut role_subs, "溶剂", "极性非质子");
        } else {
            add_role(&mut roles, &mut role_subs, "溶剂", "弱极性/非极性");
        }
    }

    let is_chcl3 = any_in_ci(&name_p_l, &["氯仿", "三氯甲烷", "chcl3", "chloroform"]);
    if !is_chcl3 && (e.category == "常见酸碱"
        || any_in(&e.typical_uses, &["质子酸", "质子碱", "强酸", "弱酸", "强碱", "弱碱", "路易斯酸", "路易斯碱", "缓冲液", "中和滴定"])
        || starts_with_any(zh_trim.strip_prefix("浓").or_else(|| zh_trim.strip_prefix("稀")).or_else(|| zh_trim.strip_prefix("无水")).unwrap_or(zh_trim),
            &["硫酸","盐酸","硝酸","磷酸","高氯酸","氢氟酸","氢溴酸","氢碘酸","三氟乙酸","对甲苯磺酸","甲磺酸","三氟甲磺酸","乙酸","甲酸","草酸","柠檬酸","氢氧化","氨水","三乙胺","吡啶","DBU","DMAP","DIPEA","LDA","叔丁醇钾","乙醇钠","甲醇钠"]))
    {
        if any_in_ci(&full_l, &["路易斯酸", "lewis acid", "alcl3", "bf3", "ticl4", "fecl3", "zncl2", "sncl4", "三氯化铝", "三氟化硼", "四氯化钛"]) {
            add_role(&mut roles, &mut role_subs, "酸碱", "路易斯酸碱");
        } else if !has_metal && !is_salt && any_in_ci(&name_p_l, &["强酸", "硫酸", "盐酸", "硝酸", "高氯酸", "氢溴酸", "氢碘酸", "三氟甲磺酸", "对甲苯磺酸", "三氟乙酸", "h2so4", "hcl", "hno3", "hclo4", "tfoh"]) {
            add_role(&mut roles, &mut role_subs, "酸碱", "强质子酸");
        } else if any_in_ci(&name_p_l, &["强碱", "氢氧化钠", "氢氧化钾", "氢氧化锂", "氢氧化钡", "naoh", "koh", "lioh", "叔丁醇钾", "lda", "nah", "lihmds", "dbu"]) {
            add_role(&mut roles, &mut role_subs, "酸碱", "强质子碱");
        } else if any_in_ci(&name_p_l, &["碱", "胺", "吡啶", "咪唑", "碳酸钠", "碳酸钾", "碳酸氢钠", "氨水", "nh3", "tea", "dipea", "dmap"]) {
            add_role(&mut roles, &mut role_subs, "酸碱", "弱质子碱");
        } else {
            add_role(&mut roles, &mut role_subs, "酸碱", "弱质子酸");
        }
    }

    if e.category == "氧化与还原剂"
        || any_in(&e.typical_uses, &["强氧化", "温和氧化", "选择性氧化", "强还原", "温和还原", "氧化剂", "还原剂", "漂白", "还原性", "氧化性"])
        || starts_with_any(zh_trim, &["氧气","臭氧","氯气","氟气","溴","碘","双氧水","过氧化氢","高锰酸钾","重铬酸钾","铬酸","次氯酸钠","浓硝酸","mCPBA","间氯过氧苯甲酸","戴斯-马丁","DMP","PCC","PDC","四氧化锇","过硫酸","氢气","硼氢化钠","氢化铝锂","DIBAL-H","锌粉","铁粉","铝粉","钠","钾","肼","水合肼","亚硫酸钠","硫代硫酸钠","连二亚硫酸钠","铝热剂","王水","食人鱼","铬酸洗液"])
    {
        if any_in_ci(&full_l, &["硼氢化钠", "nabh4", "氰基硼氢化", "三乙酰氧基硼氢化", "亚硫酸", "硫代硫酸", "维生素c", "抗坏血酸", "锌粉", "铁粉", "温和还原"]) {
            add_role(&mut roles, &mut role_subs, "氧化还原剂", "温和还原剂");
        } else if any_in_ci(&full_l, &["氢化铝锂", "lialh4", "lah", "dibal", "nah", "氢气", "h2", "肼", "金属钠", "金属钾", "强还原", "氢化物", "铝热"]) {
            add_role(&mut roles, &mut role_subs, "氧化还原剂", "强还原剂");
        } else if any_in_ci(&full_l, &["mcpba", "dmp", "戴斯", "pcc", "pdc", "tempo", "mno2", "二氧化锰", "碘", "铁氰化钾", "斐林", "银氨", "托伦斯", "温和氧化", "选择性氧化"]) {
            add_role(&mut roles, &mut role_subs, "氧化还原剂", "温和氧化剂");
        } else {
            add_role(&mut roles, &mut role_subs, "氧化还原剂", "强氧化剂");
        }
    }

    let not_cat = e.category == "溶剂" || e.category == "药物与天然产物"
        || starts_with_any(zh_trim, &["乙腈","吡啶","乙酸","三乙胺","甲醇","乙醇","四氢呋喃","二氯甲烷","丙酮","甲苯","对苯醌","蒽醌","1,4-萘醌","邻苯醌","DDQ","2,3-二氯-5,6-二氰基对苯醌"])
        || any_in(&name_p, &["缩合剂", "偶联剂", "酰化剂", "保护基"]);
    let has_cat = any_in_ci(&name_p_l, &["催化剂","钯碳","pd/c","铂碳","pt/c","雷尼镍","raney","grubbs","wilkinson","pd(","rhcl","rucl","ir(","pph3","binap","dppf","dppp","dppe","xphos","sphos","ruphos","相转移","tbab","四丁基溴化铵","冠醚","18-冠-6","分子筛","配体","ligand"])
        || starts_with_any(zh_trim, &["醋酸钯","氯化钯","三苯基膦","2,2'-联吡啶","1,1'-双(二苯基膦)二茂铁"]);
    if !not_cat && has_cat {
        if any_in_ci(&name_all_l, &["配体","ligand","三苯基膦","pph3","binap","dppf","dppp","dppe","xphos","sphos","ruphos","联吡啶","bpy","菲啰啉"]) { add_role(&mut roles, &mut role_subs, "催化剂", "配体"); }
        else if any_in_ci(&name_all_l, &["相转移","tbab","四丁基溴化铵","冠醚","18-冠-6"]) { add_role(&mut roles, &mut role_subs, "催化剂", "相转移催化剂"); }
        else if any_in_ci(&name_all_l, &["pd/c","钯碳","pt/c","铂碳","雷尼镍","raney","多相","负载","铂黑","分子筛","二氧化锰"]) { add_role(&mut roles, &mut role_subs, "催化剂", "多相催化剂与载体"); }
        else if !has_metal || any_in_ci(&name_p_l, &["dmap","脯氨酸","有机催化","酸催化","碱催化","路易斯酸催化"]) { add_role(&mut roles, &mut role_subs, "催化剂", "有机与酸碱催化"); }
        else { add_role(&mut roles, &mut role_subs, "催化剂", "均相金属催化剂"); }
    }

    if any_in_ci(&full_l, &["缩合","偶联试剂","edci","edc","dcc","hatu","hbtu","hobt","cdi","nhs","酰化","磺酰化","卤化","草酰氯","氯化亚砜","socl2","pocl3","tf2o","nbs","ncs","nis","selectfluor","格氏","grignard","正丁基锂","n-buli","有机锂","boc2o","二碳酸二叔丁酯","tbscl","tmscl","保护基","脱保护","干燥剂","无水硫酸镁","无水硫酸钠","五氧化二磷"])
        || (e.category == "催化与金属试剂" && !roles.iter().any(|r| r == "催化剂"))
    {
        if any_in_ci(&full_l, &["edci","edc","dcc","hatu","hbtu","tbtu","hobt","cdi","nhs","pybop","缩合","多肽偶联"]) { add_role(&mut roles, &mut role_subs, "合成剂", "缩合偶联剂"); }
        else if any_in_ci(&full_l, &["草酰氯","氯化亚砜","socl2","pocl3","pcl5","pbr3","tf2o","tscl","mscl","nbs","ncs","nis","selectfluor","卤化","酰化","磺酰化"]) { add_role(&mut roles, &mut role_subs, "合成剂", "酰化/卤化活化剂"); }
        else if domain == "有机物" && any_in_ci(&name_all_l, &["格氏","grignard","buli","甲基锂","有机锂","有机铜","有机锌","试剂"]) { add_role(&mut roles, &mut role_subs, "合成剂", "金属有机亲核试剂"); }
        else if any_in_ci(&full_l, &["boc","fmoc","cbz","tbscl","tmscl","tbdms","保护基","脱保护"]) { add_role(&mut roles, &mut role_subs, "合成剂", "保护基与脱保护剂"); }
        else { add_role(&mut roles, &mut role_subs, "合成剂", "干燥与脱水剂"); }
    }

    if (!is_stub && e.category == "有机原料" && roles.is_empty())
        || any_in(&e.typical_uses, &["大宗化工","化工原料","合成砌块","原料","单体","聚合","染料","指示剂","酚酞","甲基橙","石蕊","溴百里酚蓝"])
    {
        if any_in_ci(&full_l, &["指示剂","染料","酚酞","甲基橙","亚甲蓝","荧光素"]) { add_role(&mut roles, &mut role_subs, "基础原料", "指示剂与染料"); }
        else if any_in_ci(&full_l, &["单体","聚合","乙烯","丙烯","苯乙烯","丙烯酸","氯乙烯","己内酰胺"]) { add_role(&mut roles, &mut role_subs, "基础原料", "高分子单体"); }
        else if any_in_ci(&full_l, &["大宗","基础化工","合成氨","纯碱","烧碱","工业原料"]) { add_role(&mut roles, &mut role_subs, "基础原料", "大宗化工原料"); }
        else { add_role(&mut roles, &mut role_subs, "基础原料", "有机合成砌块"); }
    }

    if e.category == "药物与天然产物"
        || any_in_ci(&full_l, &["药物","解热","镇痛","抗菌","抗炎","抗生素","生物碱","萜类","黄酮","甾体","天然产物","氨基酸","多肽","糖类","葡萄糖","蔗糖","核苷","atp","nad","辅酶","缓冲液","tris","hepes","pbs","维生素"])
    {
        if any_in_ci(&full_l, &["氨基酸","甘氨酸","丙氨酸","脯氨酸","半胱氨酸","谷氨酸","赖氨酸","多肽"]) { add_role(&mut roles, &mut role_subs, "生物学", "氨基酸与多肽"); }
        else if any_in_ci(&full_l, &["葡萄糖","果糖","蔗糖","核糖","脱氧核糖","腺苷","鸟苷","胞苷","尿苷","胸苷","核苷"]) { add_role(&mut roles, &mut role_subs, "生物学", "糖类与核苷"); }
        else if any_in_ci(&full_l, &["缓冲液","tris","hepes","mes","pbs","atp","nad","辅酶","维生素"]) { add_role(&mut roles, &mut role_subs, "生物学", "缓冲液与辅酶"); }
        else if any_in_ci(&full_l, &["天然产物","生物碱","咖啡因","青蒿素","紫杉醇","薄荷醇","樟脑","柠檬烯","槲皮素","白藜芦醇","姜黄素","大蒜素"]) { add_role(&mut roles, &mut role_subs, "生物学", "天然产物"); }
        else { add_role(&mut roles, &mut role_subs, "生物学", "小分子药物"); }
    }

    TaxonomyOutput {
        domain: domain.to_string(),
        domain_sub: domain_sub.to_string(),
        roles,
        role_subs,
        state_298_k: state_298_k.to_string(),
    }
}
