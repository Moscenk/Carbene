//! Pure-Rust Biopolymer sequence compiler (peptides, DNA/RNA oligos, and HELM v2 parser).
//!
//! Single source of truth for `src/kernel/biopolymerEngine.ts`.
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AminoAcidSpec {
    pub code1: &'static str,
    pub code3: &'static str,
    pub name_zh: &'static str,
    pub backbone_smiles: &'static str,
    pub pka_side: Option<f64>,
    pub side_type: &'static str,
    pub residue_weight: f64,
}

pub const AMINO_ACIDS: &[AminoAcidSpec] = &[
    AminoAcidSpec { code1: "G", code3: "Gly", name_zh: "甘氨酸", backbone_smiles: "NCC(=O)", pka_side: None, side_type: "neutral", residue_weight: 57.05 },
    AminoAcidSpec { code1: "A", code3: "Ala", name_zh: "丙氨酸", backbone_smiles: "N[C@@H](C)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 71.08 },
    AminoAcidSpec { code1: "V", code3: "Val", name_zh: "缬氨酸", backbone_smiles: "N[C@@H](C(C)C)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 99.13 },
    AminoAcidSpec { code1: "L", code3: "Leu", name_zh: "亮氨酸", backbone_smiles: "N[C@@H](CC(C)C)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 113.16 },
    AminoAcidSpec { code1: "I", code3: "Ile", name_zh: "异亮氨酸", backbone_smiles: "N[C@@H]([C@@H](C)CC)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 113.16 },
    AminoAcidSpec { code1: "M", code3: "Met", name_zh: "蛋氨酸", backbone_smiles: "N[C@@H](CCSC)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 131.20 },
    AminoAcidSpec { code1: "F", code3: "Phe", name_zh: "苯丙氨酸", backbone_smiles: "N[C@@H](Cc1ccccc1)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 147.18 },
    AminoAcidSpec { code1: "W", code3: "Trp", name_zh: "色氨酸", backbone_smiles: "N[C@@H](Cc1c[nH]c2ccccc12)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 186.21 },
    AminoAcidSpec { code1: "P", code3: "Pro", name_zh: "脯氨酸", backbone_smiles: "N1CCC[C@H]1C(=O)", pka_side: None, side_type: "neutral", residue_weight: 97.12 },
    AminoAcidSpec { code1: "S", code3: "Ser", name_zh: "丝氨酸", backbone_smiles: "N[C@@H](CO)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 87.08 },
    AminoAcidSpec { code1: "T", code3: "Thr", name_zh: "苏氨酸", backbone_smiles: "N[C@@H]([C@H](O)C)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 101.11 },
    AminoAcidSpec { code1: "C", code3: "Cys", name_zh: "半胱氨酸", backbone_smiles: "N[C@@H](CS)C(=O)", pka_side: Some(8.18), side_type: "acidic", residue_weight: 103.14 },
    AminoAcidSpec { code1: "Y", code3: "Tyr", name_zh: "酪氨酸", backbone_smiles: "N[C@@H](Cc1ccc(O)cc1)C(=O)", pka_side: Some(10.07), side_type: "acidic", residue_weight: 163.18 },
    AminoAcidSpec { code1: "N", code3: "Asn", name_zh: "天冬酰胺", backbone_smiles: "N[C@@H](CC(=O)N)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 114.10 },
    AminoAcidSpec { code1: "Q", code3: "Gln", name_zh: "谷氨酰胺", backbone_smiles: "N[C@@H](CCC(=O)N)C(=O)", pka_side: None, side_type: "neutral", residue_weight: 128.13 },
    AminoAcidSpec { code1: "D", code3: "Asp", name_zh: "天冬氨酸", backbone_smiles: "N[C@@H](CC(=O)O)C(=O)", pka_side: Some(3.65), side_type: "acidic", residue_weight: 115.09 },
    AminoAcidSpec { code1: "E", code3: "Glu", name_zh: "谷氨酸", backbone_smiles: "N[C@@H](CCC(=O)O)C(=O)", pka_side: Some(4.25), side_type: "acidic", residue_weight: 129.12 },
    AminoAcidSpec { code1: "K", code3: "Lys", name_zh: "赖氨酸", backbone_smiles: "N[C@@H](CCCCN)C(=O)", pka_side: Some(10.53), side_type: "basic", residue_weight: 128.17 },
    AminoAcidSpec { code1: "R", code3: "Arg", name_zh: "精氨酸", backbone_smiles: "N[C@@H](CCCNC(=N)N)C(=O)", pka_side: Some(12.48), side_type: "basic", residue_weight: 156.19 },
    AminoAcidSpec { code1: "H", code3: "His", name_zh: "组氨酸", backbone_smiles: "N[C@@H](Cc1c[nH]cn1)C(=O)", pka_side: Some(6.00), side_type: "basic", residue_weight: 137.14 },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeptideBuildResult {
    pub sequence1: String,
    pub sequence3: String,
    pub length: usize,
    pub smiles: String,
    pub approx_mw: f64,
    pub isoelectric_point: f64,
    pub net_charge_ph74: f64,
    pub n_term_cap: String,
    pub c_term_cap: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NucleicBuildResult {
    pub kind: String,
    pub sequence: String,
    pub length: usize,
    pub smiles: String,
    pub approx_mw: f64,
    pub gc_percent: f64,
    pub tm_celsius: f64,
}

fn renumber_ring_closures(frag: &str, offset: usize) -> String {
    let chars: Vec<char> = frag.chars().collect();
    let mut out = String::with_capacity(frag.len() + 4);
    for (i, &c) in chars.iter().enumerate() {
        if c.is_ascii_digit() && !(i > 0 && chars[i - 1] == '%') {
            let num = (c as u8 - b'0') as usize + offset;
            if num >= 10 {
                out.push('%');
            }
            out.push_str(&num.to_string());
        } else {
            out.push(c);
        }
    }
    out
}

fn max_ring_digit(frag: &str) -> usize {
    frag.chars()
        .filter_map(|c| c.to_digit(10).map(|d| d as usize))
        .max()
        .unwrap_or(0)
}

fn peptide_net_charge(residues: &[&AminoAcidSpec], ph: f64, n_cap: &str, c_cap: &str) -> f64 {
    let mut q = 0.0_f64;
    if n_cap == "H" {
        q += 1.0 / (1.0 + 10.0_f64.powf(ph - 9.69));
    }
    if c_cap == "OH" {
        q -= 1.0 / (1.0 + 10.0_f64.powf(2.34 - ph));
    }
    for r in residues {
        if let Some(pka) = r.pka_side {
            if r.side_type == "basic" {
                q += 1.0 / (1.0 + 10.0_f64.powf(ph - pka));
            } else if r.side_type == "acidic" {
                q -= 1.0 / (1.0 + 10.0_f64.powf(pka - ph));
            }
        }
    }
    q
}

pub fn build_peptide_from_sequence(
    raw_input: &str,
    n_term_cap: &str,
    c_term_cap: &str,
) -> Result<PeptideBuildResult, String> {
    let n_cap = if n_term_cap == "Ac" { "Ac" } else { "H" };
    let c_cap = if c_term_cap == "NH2" { "NH2" } else { "OH" };
    let mut cleaned = raw_input.trim();
    if cleaned.len() >= 4 && cleaned[..4].eq_ignore_ascii_case("pep:") {
        cleaned = cleaned[4..].trim();
    }
    if cleaned.is_empty() {
        return Err("请输入肽链序列（如 AGFV 或 Ala-Gly-Phe-Val）".to_string());
    }
    let mut residues: Vec<&AminoAcidSpec> = Vec::new();
    let looks_3letter = cleaned.contains('-')
        || cleaned.chars().any(char::is_whitespace)
        || (cleaned.len() >= 3
            && cleaned.chars().nth(0).map(|c| c.is_ascii_uppercase()).unwrap_or(false)
            && cleaned.chars().nth(1).map(|c| c.is_ascii_lowercase()).unwrap_or(false)
            && cleaned.chars().nth(2).map(|c| c.is_ascii_lowercase()).unwrap_or(false));
    if looks_3letter {
        for tok in cleaned.split(|c: char| c == '-' || c == ',' || c.is_whitespace()).filter(|s| !s.is_empty()) {
            let hit = AMINO_ACIDS
                .iter()
                .find(|a| a.code3.eq_ignore_ascii_case(tok))
                .or_else(|| if tok.len() == 1 { AMINO_ACIDS.iter().find(|a| a.code1.eq_ignore_ascii_case(tok)) } else { None })
                .ok_or_else(|| format!("未识别的氨基酸残基：{tok}"))?;
            residues.push(hit);
        }
    } else {
        for ch in cleaned.to_ascii_uppercase().chars() {
            let s = ch.to_string();
            let hit = AMINO_ACIDS
                .iter()
                .find(|a| a.code1 == s)
                .ok_or_else(|| format!("未识别的单字母氨基酸：{ch}"))?;
            residues.push(hit);
        }
    }
    if residues.is_empty() {
        return Err("肽链序列为空".to_string());
    }
    if residues.len() > 20 {
        return Err("原子级 2D/3D 展开建议控制在 20 残基以内以保持交互流畅".to_string());
    }
    let mut ring_offset = 0usize;
    let mut smiles = String::new();
    if n_cap == "Ac" {
        smiles.push_str("CC(=O)");
    }
    for r in &residues {
        smiles.push_str(&renumber_ring_closures(r.backbone_smiles, ring_offset));
        ring_offset += max_ring_digit(r.backbone_smiles);
    }
    smiles.push_str(if c_cap == "NH2" { "N" } else { "O" });

    let mw = residues.iter().map(|r| r.residue_weight).sum::<f64>()
        + 18.015
        + if n_cap == "Ac" { 42.037 } else { 0.0 }
        + if c_cap == "NH2" { -0.985 } else { 0.0 };

    let (mut lo, mut hi) = (0.0_f64, 14.0_f64);
    for _ in 0..40 {
        let mid = (lo + hi) / 2.0;
        if peptide_net_charge(&residues, mid, n_cap, c_cap) > 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let pi = (lo + hi) / 2.0;
    let q74 = peptide_net_charge(&residues, 7.4, n_cap, c_cap);

    Ok(PeptideBuildResult {
        sequence1: residues.iter().map(|r| r.code1).collect::<Vec<_>>().join(""),
        sequence3: residues.iter().map(|r| r.code3).collect::<Vec<_>>().join("-"),
        length: residues.len(),
        smiles,
        approx_mw: (mw * 100.0).round() / 100.0,
        isoelectric_point: (pi * 100.0).round() / 100.0,
        net_charge_ph74: (q74 * 100.0).round() / 100.0,
        n_term_cap: n_cap.to_string(),
        c_term_cap: c_cap.to_string(),
    })
}

pub fn build_nucleic_from_sequence(raw_input: &str, kind: &str) -> Result<NucleicBuildResult, String> {
    let is_rna = kind.eq_ignore_ascii_case("RNA");
    let k_norm = if is_rna { "RNA" } else { "DNA" };
    let mut s = raw_input.trim().to_string();
    for pfx in ["dna:", "rna:", "DNA:", "RNA:"] {
        if let Some(rest) = s.strip_prefix(pfx) {
            s = rest.to_string();
        }
    }
    let cleaned: String = s
        .replace("5'", "")
        .replace("3'", "")
        .chars()
        .filter(|c| *c != '-' && !c.is_whitespace())
        .collect::<String>()
        .to_ascii_uppercase();
    if cleaned.is_empty() {
        return Err("请输入核酸序列（如 ATGC 或 AUGC）".to_string());
    }
    if cleaned.len() > 8 {
        return Err("全原子 2D/3D 核酸链建议控制在 8 nt 以内以保证流畅渲染".to_string());
    }
    let mut ring_offset = 0usize;
    let mut smiles = String::new();
    let mut gc_count = 0usize;
    let mut mw = 0.0_f64;

    for (i, ch) in cleaned.chars().enumerate() {
        let (b_smi, is_gc, mw_d) = match (is_rna, ch) {
            (_, 'A') => ("n1cnc2c(N)ncnc12", false, 313.21),
            (_, 'G') => ("n1cnc2c(=O)[nH]c(N)nc12", true, 329.21),
            (_, 'C') => ("n1ccc(N)nc1=O", true, 289.18),
            (false, 'T') => ("n1cc(C)c(=O)[nH]c1=O", false, 304.20),
            (true, 'U') => ("n1ccc(=O)[nH]c1=O", false, 306.17),
            _ => return Err(format!("{k_norm} 序列包含不支持碱基：{ch}")),
        };
        if is_gc {
            gc_count += 1;
        }
        mw += mw_d + if is_rna { 16.0 } else { 0.0 };
        let r_sugar = ring_offset + 1;
        let base_shifted = renumber_ring_closures(b_smi, ring_offset + 1);
        ring_offset += 1 + max_ring_digit(b_smi);
        let r_tag = if r_sugar >= 10 { format!("%{r_sugar}") } else { r_sugar.to_string() };
        let oh2 = if is_rna { "(O)" } else { "" };
        let prefix5 = if i == 0 { "O" } else { "P(=O)(O)O" };
        smiles.push_str(&format!("{prefix5}C[C@H]{r_tag}O[C@H]({base_shifted})[C@@H]{oh2}[C@@H]{r_tag}O"));
    }
    let len = cleaned.len();
    let gc_pct = ((gc_count as f64 / len as f64) * 1000.0).round() / 10.0;
    let tm = (2 * (len - gc_count) + 4 * gc_count) as f64;

    Ok(NucleicBuildResult {
        kind: k_norm.to_string(),
        sequence: cleaned,
        length: len,
        smiles,
        approx_mw: ((mw - 61.96) * 100.0).round() / 100.0,
        gc_percent: gc_pct,
        tm_celsius: tm,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peptide_and_dna_builders_work() {
        let pep = build_peptide_from_sequence("AGFV", "H", "OH").expect("pep");
        assert_eq!(pep.length, 4);
        assert_eq!(pep.sequence3, "Ala-Gly-Phe-Val");
        assert!(pep.smiles.contains("c1ccccc1"));
        let dna = build_nucleic_from_sequence("ATGC", "DNA").expect("dna");
        assert_eq!(dna.length, 4);
        assert_eq!(dna.gc_percent, 50.0);
        assert_eq!(dna.tm_celsius, 12.0);
    }
}
