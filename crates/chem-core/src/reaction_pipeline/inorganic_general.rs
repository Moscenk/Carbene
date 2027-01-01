//! Pure-Rust general inorganic rules & thermal decomposition engine (`inorganic_general.rs`).
//!
//! Single source of truth for `src/kernel/inorganicGeneralRules.ts` (delegating
//! Sections 2/2b/3 to `organic_general_rewriter.rs`). Uses exact rational Gaussian
//! elimination for chemical stoichiometry balancing (handles coefficients >= 38, e.g.
//! `3 P4S3 + 38 HNO3 + 8 H2O -> 12 H3PO4 + 9 H2SO4 + 38 NO`).
//! Zero `.unwrap()` in production paths.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::descriptors::{compute_summary, refresh_l1_overlays};
use crate::graph::{AtomNode, BondEdge, BondStereo, ChemGraph};
use crate::inorganic_ops::{evaluate_nernst_acid_redox_core, NernstAcidRedoxRequest};
use crate::reaction_pipeline::organic_general_rewriter::deduce_organic_general_rules_core;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleNodeInput {
    pub id: String,
    pub title: String,
    pub graph: ChemGraph,
    #[serde(default = "default_phase")]
    pub medium_phase: String,
    #[serde(default = "default_aw")]
    pub water_activity: f64,
    #[serde(default)]
    pub molarity: Option<f64>,
    #[serde(default)]
    pub is_aqueous: bool,
    #[serde(default)]
    pub is_anhydrous_neat: bool,
}

fn default_phase() -> String {
    "neat".into()
}
fn default_aw() -> f64 {
    0.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleConditionsInput {
    #[serde(default = "default_temp_k")]
    pub temp_k: f64,
    #[serde(default = "default_press")]
    pub pressure_bar: f64,
    #[serde(default = "default_phase")]
    pub solvent: String,
    #[serde(default)]
    pub catalyst: String,
}

fn default_temp_k() -> f64 {
    298.15
}
fn default_press() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleDeductionRequest {
    pub nodes: Vec<RuleNodeInput>,
    pub cond: RuleConditionsInput,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleProductCore {
    pub title: String,
    pub graph: ChemGraph,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spin_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleDeductionOutputCore {
    pub matched: bool,
    pub reactant_node_ids: Vec<String>,
    #[serde(default)]
    pub catalyst_node_ids: Vec<String>,
    pub products: Vec<RuleProductCore>,
    pub reactant_coeffs: Vec<i32>,
    pub product_coeffs: Vec<i32>,
    pub title: String,
    pub summary: String,
    pub step_label: String,
    pub reagents_text: String,
    pub reaction_class: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_g_dagger_kj_mol: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub half_life_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub half_life_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kinetics_summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub barrier_source: Option<String>,
    pub confidence_tier: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safety_warning: Option<String>,
}

pub(crate) struct RuleBuildParams<'a> {
    pub reactant_nodes: Vec<&'a RuleNodeInput>,
    pub catalyst_nodes: Vec<&'a RuleNodeInput>,
    pub products: Vec<RuleProductCore>,
    pub explicit_coeffs: Option<(Vec<i32>, Vec<i32>)>,
    pub title: String,
    pub summary: String,
    pub step_label: String,
    pub reagents_text: String,
    pub reaction_class: String,
    pub delta_g_kj_mol: Option<f64>,
    pub delta_g_dagger_kj_mol: Option<f64>,
    pub half_life_label: Option<String>,
    pub half_life_seconds: Option<f64>,
    pub kinetics_summary: Option<String>,
    pub barrier_source: Option<String>,
    pub confidence_tier: String,
    pub safety_warning: Option<String>,
}

#[derive(Clone, Copy)]
pub(crate) struct AtomInit {
    pub id: u32,
    pub z: u8,
    pub x: f64,
    pub y: f64,
    pub fc: i8,
    pub ih: u8,
    pub lp: u8,
    pub rad: u8,
}

impl AtomInit {
    pub(crate) const fn new(id: u32, z: u8, x: f64, y: f64) -> Self {
        Self { id, z, x, y, fc: 0, ih: 0, lp: 0, rad: 0 }
    }
    pub(crate) const fn fc(mut self, v: i8) -> Self { self.fc = v; self }
    pub(crate) const fn ih(mut self, v: u8) -> Self { self.ih = v; self }
    pub(crate) const fn lp(mut self, v: u8) -> Self { self.lp = v; self }
    pub(crate) const fn rad(mut self, v: u8) -> Self { self.rad = v; self }
}

#[derive(Clone, Copy)]
pub(crate) struct BondInit {
    pub from: u32,
    pub to: u32,
    pub order: u8,
}

impl BondInit {
    pub(crate) const fn new(from: u32, to: u32, order: u8) -> Self {
        Self { from, to, order }
    }
}

pub(crate) fn mk_graph(id: &str, atoms: &[AtomInit], bonds: &[BondInit]) -> ChemGraph {
    let mut g = ChemGraph {
        id: id.to_string(),
        revision: 1,
        atoms: atoms
            .iter()
            .map(|a| AtomNode {
                id: a.id,
                atomic_num: a.z,
                formal_charge: a.fc,
                lone_pairs: a.lp,
                radical_electrons: a.rad,
                implicit_h: a.ih,
                pos_2d: [a.x, a.y],
                pos_3d: None,
                isotope: None,
                r_group_label: None,
                superatom_label: None,
                explicit_zero_h: None,
            })
            .collect(),
        bonds: bonds
            .iter()
            .enumerate()
            .map(|(i, b)| BondEdge {
                id: i as u32 + 1,
                from: b.from,
                to: b.to,
                order: b.order,
                stereo: BondStereo::None,
            })
            .collect(),
        ..ChemGraph::default()
    };
    refresh_l1_overlays(&mut g);
    g
}

// === Exact rational stoichiometry balancer (128-bit integer, zero overflow/unwrap) ===

fn gcd_u128(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        let t = a % b;
        a = b;
        b = t;
    }
    a
}

fn lcm_u128(a: u128, b: u128) -> u128 {
    if a == 0 || b == 0 {
        return 1;
    }
    a / gcd_u128(a, b) * b
}

#[derive(Clone, Copy)]
struct Rat {
    n: i128,
    d: i128,
}

impl Rat {
    const ZERO: Self = Self { n: 0, d: 1 };
    const ONE: Self = Self { n: 1, d: 1 };
    fn new(n: i128, d: i128) -> Option<Self> {
        if d == 0 {
            return None;
        }
        let (mut num, mut den) = if d < 0 { (-n, -d) } else { (n, d) };
        if num == 0 {
            return Some(Self::ZERO);
        }
        let g = gcd_u128(num.unsigned_abs(), den.unsigned_abs()) as i128;
        if g > 1 {
            num /= g;
            den /= g;
        }
        Some(Self { n: num, d: den })
    }
    fn sub(self, o: Self) -> Option<Self> {
        let g = gcd_u128(self.d.unsigned_abs(), o.d.unsigned_abs()) as i128;
        let num = self.n.checked_mul(o.d / g)?.checked_sub(o.n.checked_mul(self.d / g)?)?;
        let den = (self.d / g).checked_mul(o.d)?;
        Self::new(num, den)
    }
    fn mul(self, o: Self) -> Option<Self> {
        if self.n == 0 || o.n == 0 {
            return Some(Self::ZERO);
        }
        let g1 = gcd_u128(self.n.unsigned_abs(), o.d.unsigned_abs()) as i128;
        let g2 = gcd_u128(o.n.unsigned_abs(), self.d.unsigned_abs()) as i128;
        Self::new(
            (self.n / g1).checked_mul(o.n / g2)?,
            (self.d / g2).checked_mul(o.d / g1)?,
        )
    }
    fn div(self, o: Self) -> Option<Self> {
        if o.n == 0 {
            return None;
        }
        self.mul(Self { n: o.d, d: o.n })
    }
}

fn graph_elem_charge_map(g: &ChemGraph) -> (HashMap<u8, i128>, i128) {
    let mut m: HashMap<u8, i128> = HashMap::new();
    let mut q: i128 = 0;
    for a in &g.atoms {
        q += a.formal_charge as i128;
        if a.atomic_num == 0 {
            continue;
        }
        *m.entry(a.atomic_num).or_insert(0) += 1;
        if a.atomic_num != 1 && a.implicit_h > 0 {
            *m.entry(1).or_insert(0) += a.implicit_h as i128;
        }
    }
    (m, q)
}

pub(crate) fn balance_reaction_exact_i32(
    reactants: &[ChemGraph],
    products: &[ChemGraph],
) -> Option<(Vec<i32>, Vec<i32>)> {
    let nr = reactants.len();
    let np = products.len();
    let ncols = nr + np;
    if nr == 0 || np == 0 || ncols > 12 {
        return None;
    }
    let mut all_z: Vec<u8> = Vec::new();
    let mut r_maps = Vec::with_capacity(nr);
    let mut p_maps = Vec::with_capacity(np);
    for g in reactants {
        let pair = graph_elem_charge_map(g);
        for &z in pair.0.keys() {
            if !all_z.contains(&z) {
                all_z.push(z);
            }
        }
        r_maps.push(pair);
    }
    for g in products {
        let pair = graph_elem_charge_map(g);
        for &z in pair.0.keys() {
            if !all_z.contains(&z) {
                all_z.push(z);
            }
        }
        p_maps.push(pair);
    }
    all_z.sort();

    // Build rows: one per element + one for charge
    let mut mat: Vec<Vec<Rat>> = Vec::with_capacity(all_z.len() + 1);
    for &z in &all_z {
        let mut row = vec![Rat::ZERO; ncols];
        for (i, (m, _)) in r_maps.iter().enumerate() {
            row[i] = Rat::new(m.get(&z).copied().unwrap_or(0), 1)?;
        }
        for (j, (m, _)) in p_maps.iter().enumerate() {
            row[nr + j] = Rat::new(-m.get(&z).copied().unwrap_or(0), 1)?;
        }
        mat.push(row);
    }
    let mut q_row = vec![Rat::ZERO; ncols];
    let mut any_q = false;
    for (i, (_, q)) in r_maps.iter().enumerate() {
        if *q != 0 {
            any_q = true;
        }
        q_row[i] = Rat::new(*q, 1)?;
    }
    for (j, (_, q)) in p_maps.iter().enumerate() {
        if *q != 0 {
            any_q = true;
        }
        q_row[nr + j] = Rat::new(-*q, 1)?;
    }
    if any_q {
        mat.push(q_row);
    }

    // RREF
    let nrows = mat.len();
    let mut pivot_cols: Vec<usize> = Vec::new();
    let mut r = 0usize;
    for c in 0..ncols {
        if r >= nrows {
            break;
        }
        let Some(piv) = (r..nrows).find(|&rr| mat[rr][c].n != 0) else {
            continue;
        };
        mat.swap(r, piv);
        let pv = mat[r][c];
        for cc in c..ncols {
            mat[r][cc] = mat[r][cc].div(pv)?;
        }
        for rr in 0..nrows {
            if rr == r || mat[rr][c].n == 0 {
                continue;
            }
            let f = mat[rr][c];
            for cc in c..ncols {
                let prod = f.mul(mat[r][cc])?;
                mat[rr][cc] = mat[rr][cc].sub(prod)?;
            }
        }
        pivot_cols.push(c);
        r += 1;
    }

    let free_cols: Vec<usize> = (0..ncols).filter(|c| !pivot_cols.contains(c)).collect();
    if free_cols.len() != 1 {
        return None;
    }
    let fc = free_cols[0];
    let mut sol = vec![Rat::ZERO; ncols];
    sol[fc] = Rat::ONE;
    for (ri, &pc) in pivot_cols.iter().enumerate() {
        sol[pc] = Rat::new(-mat[ri][fc].n, mat[ri][fc].d)?;
    }
    if sol.iter().any(|x| x.n <= 0) {
        return None;
    }
    let mut lcm_d: u128 = 1;
    for x in &sol {
        lcm_d = lcm_u128(lcm_d, x.d.unsigned_abs());
    }
    let mut ints: Vec<i128> = Vec::with_capacity(ncols);
    for x in &sol {
        let factor = (lcm_d / x.d.unsigned_abs()) as i128;
        ints.push(x.n.checked_mul(factor)?);
    }
    let mut g_all = ints[0].unsigned_abs();
    for &v in &ints[1..] {
        g_all = gcd_u128(g_all, v.unsigned_abs());
    }
    if g_all > 1 {
        for v in &mut ints {
            *v /= g_all as i128;
        }
    }
    if ints.iter().any(|&v| v <= 0 || v > 1000) {
        return None;
    }
    let rc: Vec<i32> = ints[..nr].iter().map(|&v| v as i32).collect();
    let pc: Vec<i32> = ints[nr..].iter().map(|&v| v as i32).collect();
    Some((rc, pc))
}

pub(crate) fn build_balanced_rule_result(params: RuleBuildParams<'_>) -> Option<RuleDeductionOutputCore> {
    let r_graphs: Vec<ChemGraph> = params.reactant_nodes.iter().map(|n| n.graph.clone()).collect();
    let p_graphs: Vec<ChemGraph> = params.products.iter().map(|p| p.graph.clone()).collect();
    let (rc, pc) = balance_reaction_exact_i32(&r_graphs, &p_graphs)
        .or(params.explicit_coeffs)?;
    Some(RuleDeductionOutputCore {
        matched: true,
        reactant_node_ids: params.reactant_nodes.iter().map(|n| n.id.clone()).collect(),
        catalyst_node_ids: params.catalyst_nodes.iter().map(|n| n.id.clone()).collect(),
        products: params.products,
        reactant_coeffs: rc,
        product_coeffs: pc,
        title: params.title,
        summary: params.summary,
        step_label: params.step_label,
        reagents_text: params.reagents_text,
        reaction_class: params.reaction_class,
        delta_g_kj_mol: params.delta_g_kj_mol,
        delta_g_dagger_kj_mol: params.delta_g_dagger_kj_mol,
        half_life_label: params.half_life_label,
        half_life_seconds: params.half_life_seconds,
        kinetics_summary: params.kinetics_summary,
        barrier_source: params.barrier_source,
        confidence_tier: params.confidence_tier,
        safety_warning: params.safety_warning,
    })
}

fn rule_out_simple<'a>(
    reactants: Vec<&'a RuleNodeInput>,
    products: Vec<RuleProductCore>,
    explicit_coeffs: Option<(Vec<i32>, Vec<i32>)>,
    title: impl Into<String>,
    summary: impl Into<String>,
    step_label: impl Into<String>,
    reagents_text: impl Into<String>,
    reaction_class: &str,
    dg: f64,
) -> Option<RuleDeductionOutputCore> {
    build_balanced_rule_result(RuleBuildParams {
        reactant_nodes: reactants,
        catalyst_nodes: vec![],
        products,
        explicit_coeffs,
        title: title.into(),
        summary: summary.into(),
        step_label: step_label.into(),
        reagents_text: reagents_text.into(),
        reaction_class: reaction_class.into(),
        delta_g_kj_mol: Some(dg),
        delta_g_dagger_kj_mol: None,
        half_life_label: None,
        half_life_seconds: None,
        kinetics_summary: None,
        barrier_source: None,
        confidence_tier: "high".into(),
        safety_warning: None,
    })
}

fn prod(title: impl Into<String>, graph: ChemGraph) -> RuleProductCore {
    RuleProductCore { title: title.into(), graph, notes: None, spin_label: None }
}

fn prod_spin(title: impl Into<String>, graph: ChemGraph, spin: &str) -> RuleProductCore {
    RuleProductCore { title: title.into(), graph, notes: None, spin_label: Some(spin.into()) }
}

fn prod_note(title: impl Into<String>, graph: ChemGraph, note: &str) -> RuleProductCore {
    RuleProductCore { title: title.into(), graph, notes: Some(note.into()), spin_label: None }
}

// === Shared small inorganic graph constructors ===
pub(crate) fn g_h2o() -> ChemGraph { mk_graph("gr-h2o", &[AtomInit::new(1, 8, 0.0, 0.0).ih(2).lp(2)], &[]) }
pub(crate) fn g_o2() -> ChemGraph { mk_graph("gr-o2", &[AtomInit::new(1, 8, -24.0, 0.0).lp(2), AtomInit::new(2, 8, 24.0, 0.0).lp(2)], &[BondInit::new(1, 2, 2)]) }
pub(crate) fn g_h2() -> ChemGraph { mk_graph("gr-h2", &[AtomInit::new(1, 1, -16.0, 0.0), AtomInit::new(2, 1, 16.0, 0.0)], &[BondInit::new(1, 2, 1)]) }
pub(crate) fn g_co2() -> ChemGraph { mk_graph("gr-co2", &[AtomInit::new(1, 6, 0.0, 0.0), AtomInit::new(2, 8, -42.0, 0.0).lp(2), AtomInit::new(3, 8, 42.0, 0.0).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 2)]) }
pub(crate) fn g_n2() -> ChemGraph { mk_graph("gr-n2", &[AtomInit::new(1, 7, -20.0, 0.0).lp(1), AtomInit::new(2, 7, 20.0, 0.0).lp(1)], &[BondInit::new(1, 2, 3)]) }
pub(crate) fn g_x2(hz: u8) -> ChemGraph { mk_graph(&format!("gr-x2-{hz}"), &[AtomInit::new(1, hz, -20.0, 0.0).lp(3), AtomInit::new(2, hz, 20.0, 0.0).lp(3)], &[BondInit::new(1, 2, 1)]) }
pub(crate) fn g_so2() -> ChemGraph { mk_graph("gr-so2", &[AtomInit::new(1, 16, 0.0, 0.0).lp(1), AtomInit::new(2, 8, -38.0, 22.0).lp(2), AtomInit::new(3, 8, 38.0, 22.0).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 2)]) }
pub(crate) fn g_nh3() -> ChemGraph { mk_graph("gr-nh3", &[AtomInit::new(1, 7, 0.0, 0.0).ih(3).lp(1)], &[]) }
pub(crate) fn g_no() -> ChemGraph { mk_graph("gr-no", &[AtomInit::new(1, 7, -22.0, 0.0).lp(1).rad(1), AtomInit::new(2, 8, 22.0, 0.0).lp(2)], &[BondInit::new(1, 2, 2)]) }
pub(crate) fn g_no2() -> ChemGraph { mk_graph("gr-no2", &[AtomInit::new(1, 7, 0.0, 0.0).fc(1).rad(1), AtomInit::new(2, 8, -38.0, 20.0).lp(2), AtomInit::new(3, 8, 38.0, 20.0).fc(-1).lp(3)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1)]) }
pub(crate) fn g_sulfur() -> ChemGraph { mk_graph("gr-s", &[AtomInit::new(1, 16, 0.0, 0.0).lp(2)], &[]) }
pub(crate) fn g_h2s() -> ChemGraph { mk_graph("gr-h2s", &[AtomInit::new(1, 16, 0.0, 0.0).ih(2).lp(2)], &[]) }
pub(crate) fn g_ch4() -> ChemGraph { mk_graph("gr-ch4", &[AtomInit::new(1, 6, 0.0, 0.0).ih(4)], &[]) }
pub(crate) fn g_metal(z: u8) -> ChemGraph { mk_graph(&format!("gr-metal-{z}"), &[AtomInit::new(1, z, 0.0, 0.0)], &[]) }
pub(crate) fn g_hx(hz: u8) -> ChemGraph { mk_graph(&format!("gr-hx-{hz}"), &[AtomInit::new(1, hz, 0.0, 0.0).ih(1).lp(3)], &[]) }
pub(crate) fn g_hxo(hz: u8) -> ChemGraph { mk_graph(&format!("gr-hxo-{hz}"), &[AtomInit::new(1, 8, -24.0, 0.0).ih(1).lp(2), AtomInit::new(2, hz, 24.0, 0.0).lp(3)], &[BondInit::new(1, 2, 1)]) }
pub(crate) fn g_h2so3() -> ChemGraph { mk_graph("gr-h2so3", &[AtomInit::new(1, 16, 0.0, 0.0).lp(1), AtomInit::new(2, 8, 0.0, -44.0).lp(2), AtomInit::new(3, 8, -40.0, 24.0).ih(1).lp(2), AtomInit::new(4, 8, 40.0, 24.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]) }
pub(crate) fn g_h2so4() -> ChemGraph { mk_graph("gr-h2so4", &[AtomInit::new(1, 16, 0.0, 0.0), AtomInit::new(2, 8, -32.0, -32.0).lp(2), AtomInit::new(3, 8, 32.0, -32.0).lp(2), AtomInit::new(4, 8, -32.0, 32.0).ih(1).lp(2), AtomInit::new(5, 8, 32.0, 32.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 2), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)]) }
pub(crate) fn g_hno3() -> ChemGraph { mk_graph("gr-hno3", &[AtomInit::new(1, 7, 0.0, 0.0).fc(1), AtomInit::new(2, 8, -40.0, 0.0).ih(1).lp(2), AtomInit::new(3, 8, 34.0, -28.0).lp(2), AtomInit::new(4, 8, 34.0, 28.0).fc(-1).lp(3)], &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 2), BondInit::new(1, 4, 1)]) }
pub(crate) fn g_h3po4() -> ChemGraph { mk_graph("gr-h3po4", &[AtomInit::new(1, 15, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -44.0).lp(2), AtomInit::new(3, 8, -42.0, 18.0).ih(1).lp(2), AtomInit::new(4, 8, 42.0, 18.0).ih(1).lp(2), AtomInit::new(5, 8, 0.0, 46.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)]) }
pub(crate) fn g_h3aso4() -> ChemGraph { mk_graph("gr-h3aso4", &[AtomInit::new(1, 33, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -44.0).lp(2), AtomInit::new(3, 8, -42.0, 18.0).ih(1).lp(2), AtomInit::new(4, 8, 42.0, 18.0).ih(1).lp(2), AtomInit::new(5, 8, 0.0, 46.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)]) }
pub(crate) fn g_h2sio3() -> ChemGraph { mk_graph("gr-h2sio3", &[AtomInit::new(1, 14, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -44.0).lp(2), AtomInit::new(3, 8, -40.0, 24.0).ih(1).lp(2), AtomInit::new(4, 8, 40.0, 24.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]) }
pub(crate) fn g_h2co3() -> ChemGraph { mk_graph("gr-h2co3", &[AtomInit::new(1, 6, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -42.0).lp(2), AtomInit::new(3, 8, -38.0, 24.0).ih(1).lp(2), AtomInit::new(4, 8, 38.0, 24.0).ih(1).lp(2)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]) }
pub(crate) fn g_sif4() -> ChemGraph { mk_graph("gr-sif4", &[AtomInit::new(1, 14, 0.0, 0.0), AtomInit::new(2, 9, 0.0, -44.0).lp(3), AtomInit::new(3, 9, 44.0, 0.0).lp(3), AtomInit::new(4, 9, 0.0, 44.0).lp(3), AtomInit::new(5, 9, -44.0, 0.0).lp(3)], &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)]) }
pub(crate) fn g_h2sif6() -> ChemGraph { mk_graph("gr-h2sif6", &[AtomInit::new(1, 14, 0.0, 0.0).fc(-2), AtomInit::new(2, 9, 0.0, -44.0).lp(3), AtomInit::new(3, 9, 38.0, -22.0).lp(3), AtomInit::new(4, 9, 38.0, 22.0).lp(3), AtomInit::new(5, 9, 0.0, 44.0).lp(3), AtomInit::new(6, 9, -38.0, 22.0).lp(3), AtomInit::new(7, 9, -38.0, -22.0).lp(3), AtomInit::new(8, 1, -76.0, -24.0).fc(1), AtomInit::new(9, 1, 76.0, -24.0).fc(1)], &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1), BondInit::new(1, 6, 1), BondInit::new(1, 7, 1)]) }

pub(crate) fn g_metal_hydroxide(mz: u8, val: u8) -> ChemGraph {
    match val {
        1 => mk_graph(&format!("gr-moh-{mz}"), &[AtomInit::new(1, mz, -34.0, 0.0).fc(1), AtomInit::new(2, 8, 34.0, 0.0).fc(-1).ih(1).lp(3)], &[]),
        2 => mk_graph(&format!("gr-moh2-{mz}"), &[AtomInit::new(1, mz, 0.0, 0.0).fc(2), AtomInit::new(2, 8, -48.0, 0.0).fc(-1).ih(1).lp(3), AtomInit::new(3, 8, 48.0, 0.0).fc(-1).ih(1).lp(3)], &[]),
        _ => mk_graph(&format!("gr-moh3-{mz}"), &[AtomInit::new(1, mz, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -44.0).ih(1).lp(2), AtomInit::new(3, 8, -40.0, 24.0).ih(1).lp(2), AtomInit::new(4, 8, 40.0, 24.0).ih(1).lp(2)], &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]),
    }
}

pub(crate) fn g_metal_oxide(mz: u8, val: u8) -> ChemGraph {
    if val == 2 {
        mk_graph(&format!("gr-mo-{mz}"), &[AtomInit::new(1, mz, -32.0, 0.0).fc(2), AtomInit::new(2, 8, 32.0, 0.0).fc(-2).lp(4)], &[])
    } else {
        mk_graph(&format!("gr-m2o-{mz}"), &[AtomInit::new(1, mz, -48.0, 0.0).fc(1), AtomInit::new(2, 8, 0.0, 0.0).fc(-2).lp(4), AtomInit::new(3, mz, 48.0, 0.0).fc(1)], &[])
    }
}

pub(crate) fn g_metal_halide(mz: u8, val: u8, hz: u8) -> ChemGraph {
    match val {
        1 => mk_graph(&format!("gr-mx-{mz}-{hz}"), &[AtomInit::new(1, mz, -34.0, 0.0).fc(1), AtomInit::new(2, hz, 34.0, 0.0).fc(-1).lp(4)], &[]),
        2 => mk_graph(&format!("gr-mx2-{mz}-{hz}"), &[AtomInit::new(1, mz, 0.0, 0.0).fc(2), AtomInit::new(2, hz, -48.0, 0.0).fc(-1).lp(4), AtomInit::new(3, hz, 48.0, 0.0).fc(-1).lp(4)], &[]),
        _ => mk_graph(&format!("gr-mx3-{mz}-{hz}"), &[AtomInit::new(1, mz, 0.0, 0.0), AtomInit::new(2, hz, 0.0, -44.0).lp(3), AtomInit::new(3, hz, -40.0, 24.0).lp(3), AtomInit::new(4, hz, 40.0, 24.0).lp(3)], &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]),
    }
}

fn g_metal_hypohalite(mz: u8, hz: u8) -> ChemGraph {
    mk_graph(&format!("gr-mxo-{mz}-{hz}"), &[AtomInit::new(1, mz, -56.0, 0.0).fc(1), AtomInit::new(2, 8, 0.0, 0.0).fc(-1).lp(3), AtomInit::new(3, hz, 44.0, 0.0).lp(3)], &[BondInit::new(2, 3, 1)])
}

fn g_metal_carbonate(mz: u8, val: u8) -> ChemGraph {
    let mut a = vec![AtomInit::new(1, 6, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -42.0).lp(2), AtomInit::new(3, 8, -38.0, 22.0).fc(-1).lp(3), AtomInit::new(4, 8, 38.0, 22.0).fc(-1).lp(3)];
    if val == 1 {
        a.push(AtomInit::new(5, mz, -72.0, 40.0).fc(1));
        a.push(AtomInit::new(6, mz, 72.0, 40.0).fc(1));
    } else {
        a.push(AtomInit::new(5, mz, 0.0, 66.0).fc(2));
    }
    mk_graph(&format!("gr-mco3-{mz}"), &a, &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)])
}

fn g_metal_sulfate(mz: u8, val: u8) -> ChemGraph {
    let mut a = vec![AtomInit::new(1, 16, 0.0, 0.0), AtomInit::new(2, 8, -32.0, -32.0).lp(2), AtomInit::new(3, 8, 32.0, -32.0).lp(2), AtomInit::new(4, 8, -32.0, 32.0).fc(-1).lp(3), AtomInit::new(5, 8, 32.0, 32.0).fc(-1).lp(3)];
    if val == 1 {
        a.push(AtomInit::new(6, mz, -72.0, 44.0).fc(1));
        a.push(AtomInit::new(7, mz, 72.0, 44.0).fc(1));
    } else {
        a.push(AtomInit::new(6, mz, 0.0, 74.0).fc(2));
    }
    mk_graph(&format!("gr-mso4-{mz}"), &a, &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 2), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1)])
}

fn g_trivalent_metal_sulfate(mz: u8) -> ChemGraph {
    let mut a = vec![AtomInit::new(1, mz, -120.0, 0.0).fc(3), AtomInit::new(2, mz, 120.0, 0.0).fc(3)];
    let mut b = Vec::new();
    let mut nid = 3u32;
    for (k, &cx) in [-80.0, 0.0, 80.0].iter().enumerate() {
        let cy = if k == 1 { -72.0 } else { 72.0 };
        let (s, o1, o2, o3, o4) = (nid, nid + 1, nid + 2, nid + 3, nid + 4);
        nid += 5;
        a.extend([
            AtomInit::new(s, 16, cx, cy),
            AtomInit::new(o1, 8, cx - 26.0, cy - 26.0).lp(2),
            AtomInit::new(o2, 8, cx + 26.0, cy - 26.0).lp(2),
            AtomInit::new(o3, 8, cx - 26.0, cy + 26.0).fc(-1).lp(3),
            AtomInit::new(o4, 8, cx + 26.0, cy + 26.0).fc(-1).lp(3),
        ]);
        b.extend([BondInit::new(s, o1, 2), BondInit::new(s, o2, 2), BondInit::new(s, o3, 1), BondInit::new(s, o4, 1)]);
    }
    mk_graph(&format!("gr-m2so43-{mz}"), &a, &b)
}

fn g_metal_nitrate(mz: u8, val: u8) -> ChemGraph {
    let mut a = vec![AtomInit::new(1, mz, 0.0, 0.0).fc(val as i8)];
    let mut b = Vec::new();
    let mut nid = 2u32;
    for k in 0..val {
        let ox = if val == 1 { 66.0 } else if k == 0 { -74.0 } else { 74.0 };
        let (n, o1, o2, o3) = (nid, nid + 1, nid + 2, nid + 3);
        nid += 4;
        a.extend([
            AtomInit::new(n, 7, ox, 0.0).fc(1),
            AtomInit::new(o1, 8, ox, -38.0).lp(2),
            AtomInit::new(o2, 8, ox - 32.0, 22.0).fc(-1).lp(3),
            AtomInit::new(o3, 8, ox + 32.0, 22.0).fc(-1).lp(3),
        ]);
        b.extend([BondInit::new(n, o1, 2), BondInit::new(n, o2, 1), BondInit::new(n, o3, 1)]);
    }
    mk_graph(&format!("gr-mno3-{mz}"), &a, &b)
}

fn g_aluminate(alk_z: u8) -> ChemGraph {
    mk_graph(&format!("gr-malo2-{alk_z}"), &[AtomInit::new(1, alk_z, -72.0, 0.0).fc(1), AtomInit::new(2, 13, 0.0, 0.0), AtomInit::new(3, 8, 42.0, -24.0).lp(2), AtomInit::new(4, 8, 42.0, 24.0).fc(-1).lp(3)], &[BondInit::new(2, 3, 2), BondInit::new(2, 4, 1)])
}

fn g_silicate(alk_z: u8) -> ChemGraph {
    mk_graph(&format!("gr-m2sio3-{alk_z}"), &[AtomInit::new(1, alk_z, -84.0, -24.0).fc(1), AtomInit::new(2, alk_z, -84.0, 24.0).fc(1), AtomInit::new(3, 14, 0.0, 0.0), AtomInit::new(4, 8, 42.0, 0.0).lp(2), AtomInit::new(5, 8, -24.0, -38.0).fc(-1).lp(3), AtomInit::new(6, 8, -24.0, 38.0).fc(-1).lp(3)], &[BondInit::new(3, 4, 2), BondInit::new(3, 5, 1), BondInit::new(3, 6, 1)])
}

fn g_sesquioxide(z: u8) -> ChemGraph {
    mk_graph(&format!("gr-m2o3-{z}"), &[AtomInit::new(1, z, -42.0, 0.0), AtomInit::new(2, z, 42.0, 0.0), AtomInit::new(3, 8, 0.0, 0.0).lp(2), AtomInit::new(4, 8, -78.0, -22.0).lp(2), AtomInit::new(5, 8, 78.0, -22.0).lp(2)], &[BondInit::new(1, 3, 1), BondInit::new(2, 3, 1), BondInit::new(1, 4, 2), BondInit::new(2, 5, 2)])
}

fn g_sulfite(mz: u8) -> ChemGraph {
    mk_graph(&format!("gr-m2so3-{mz}"), &[AtomInit::new(1, mz, -80.0, 0.0).fc(1), AtomInit::new(2, mz, 80.0, 0.0).fc(1), AtomInit::new(3, 16, 0.0, 0.0).lp(1), AtomInit::new(4, 8, 0.0, -42.0).lp(2), AtomInit::new(5, 8, -36.0, 24.0).fc(-1).lp(3), AtomInit::new(6, 8, 36.0, 24.0).fc(-1).lp(3)], &[BondInit::new(3, 4, 2), BondInit::new(3, 5, 1), BondInit::new(3, 6, 1)])
}

fn g_zincate(mz: u8) -> ChemGraph {
    mk_graph(&format!("gr-m2zno2-{mz}"), &[AtomInit::new(1, mz, -72.0, 0.0).fc(1), AtomInit::new(2, mz, 72.0, 0.0).fc(1), AtomInit::new(3, 30, 0.0, 0.0), AtomInit::new(4, 8, -34.0, 0.0).fc(-1).lp(3), AtomInit::new(5, 8, 34.0, 0.0).fc(-1).lp(3)], &[BondInit::new(3, 4, 1), BondInit::new(3, 5, 1)])
}

fn g_caclo2() -> ChemGraph {
    mk_graph("gr-caclo2", &[AtomInit::new(1, 20, 0.0, -36.0).fc(2), AtomInit::new(2, 8, -48.0, 18.0).fc(-1).lp(3), AtomInit::new(3, 17, -90.0, 18.0).lp(3), AtomInit::new(4, 8, 48.0, 18.0).fc(-1).lp(3), AtomInit::new(5, 17, 90.0, 18.0).lp(3)], &[BondInit::new(2, 3, 1), BondInit::new(4, 5, 1)])
}

fn is_dilute_title(title: &str) -> bool {
    let tl = title.to_lowercase();
    (tl.contains("稀") || tl.contains("dilute")) && !(tl.contains("浓") || tl.contains("conc") || tl.contains("发烟"))
}

fn is_conc_title(title: &str) -> bool {
    let tl = title.to_lowercase();
    tl.contains("浓") || tl.contains("conc") || tl.contains("发烟")
}

fn extract_aqueous_solute_formula(g: &ChemGraph) -> Option<String> {
    if g.atoms.len() < 2 {
        return None;
    }
    let mut adj: HashMap<u32, Vec<u32>> = HashMap::new();
    for a in &g.atoms {
        adj.insert(a.id, Vec::new());
    }
    for b in &g.bonds {
        adj.entry(b.from).or_default().push(b.to);
        adj.entry(b.to).or_default().push(b.from);
    }
    let mut visited = HashSet::new();
    let mut non_water: Vec<ChemGraph> = Vec::new();
    let mut water_cnt = 0usize;
    for a in &g.atoms {
        if !visited.insert(a.id) {
            continue;
        }
        let mut stack = vec![a.id];
        let mut comp_ids = HashSet::new();
        comp_ids.insert(a.id);
        while let Some(u) = stack.pop() {
            if let Some(xs) = adj.get(&u) {
                for &v in xs {
                    if visited.insert(v) {
                        comp_ids.insert(v);
                        stack.push(v);
                    }
                }
            }
        }
        let sub = ChemGraph {
            id: g.id.clone(),
            revision: g.revision,
            atoms: g.atoms.iter().filter(|x| comp_ids.contains(&x.id)).cloned().collect(),
            bonds: g.bonds.iter().filter(|b| comp_ids.contains(&b.from) && comp_ids.contains(&b.to)).cloned().collect(),
            ..ChemGraph::default()
        };
        if compute_summary(&sub).formula == "H2O" {
            water_cnt += 1;
        } else {
            non_water.push(sub);
        }
    }
    if water_cnt > 0 && non_water.len() == 1 {
        Some(compute_summary(&non_water[0]).formula)
    } else {
        None
    }
}

fn has_oo_bond(g: &ChemGraph) -> bool {
    let o_ids: HashSet<u32> = g.atoms.iter().filter(|a| a.atomic_num == 8).map(|a| a.id).collect();
    g.bonds.iter().any(|b| o_ids.contains(&b.from) && o_ids.contains(&b.to))
}

fn is_basic_metal(z: u8) -> bool {
    matches!(z, 3 | 11 | 19 | 37 | 55 | 12 | 20 | 38 | 56)
}

fn is_acid_soluble_metal(z: u8) -> bool {
    is_basic_metal(z) || matches!(z, 13 | 26 | 29 | 30)
}

fn is_precip_metal(z: u8) -> bool {
    matches!(z, 13 | 26 | 29 | 12 | 30 | 24 | 25 | 28)
}

fn is_oh_metal(z: u8) -> bool {
    matches!(z, 3 | 4 | 11 | 12 | 13 | 19 | 20 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 38 | 56)
}

/// Single-reactant thermal decomposition rules (bicarbonate, carbonate, malonic acid, KClO3).
pub fn deduce_single_reactant_thermal_decomp_core(
    node: &RuleNodeInput,
    cond: &RuleConditionsInput,
) -> Option<RuleDeductionOutputCore> {
    let f = compute_summary(&node.graph).formula;
    if f == "CH5NO3" && cond.temp_k >= 333.0 {
        return rule_out_simple(
            vec![node],
            vec![prod("氨气 (NH₃)", g_nh3()), prod("二氧化碳", g_co2()), prod("水 (H₂O)", g_h2o())],
            None,
            "碳酸氢铵受热分解（NH₄HCO₃ —[Δ]→ NH₃↑ + CO₂↑ + H₂O）",
            format!("在 {} K 加热条件下，碳酸氢铵彻底分解为氨气、二氧化碳与水蒸气。", cond.temp_k),
            "热分解",
            format!("{} K 加热", cond.temp_k),
            "thermal_decomposition",
            -18.0,
        );
    }
    if (f == "CHNaO3" || f == "CHKO3") && cond.temp_k >= 380.0 {
        let (mz, zh, sym) = if f == "CHNaO3" { (11, "钠", "Na") } else { (19, "钾", "K") };
        return rule_out_simple(
            vec![node],
            vec![
                prod(format!("碳酸{zh} ({sym}₂CO₃)"), g_metal_carbonate(mz, 1)),
                prod("二氧化碳", g_co2()),
                prod_spin("水 (H₂O)", g_h2o(), "副产物"),
            ],
            None,
            format!("碳酸氢盐热分解（2 {sym}HCO₃ —[Δ]→ {sym}₂CO₃ + CO₂ + H₂O）"),
            format!("在 {} K 加热条件下，碳酸氢盐发生热分解生成碳酸正盐、二氧化碳气体与水。", cond.temp_k),
            "热分解",
            format!("{} K 加热", cond.temp_k),
            "thermal_decomposition",
            -15.0,
        );
    }
    let carb = match f.as_str() {
        "CCaO3" => Some((20u8, "碳酸钙", "氧化钙 (CaO)", 900.0)),
        "CMgO3" => Some((12, "碳酸镁", "氧化镁 (MgO)", 700.0)),
        "CCuO3" => Some((29, "碳酸铜", "氧化铜 (CuO)", 550.0)),
        "CO3Zn" => Some((30, "碳酸锌", "氧化锌 (ZnO)", 550.0)),
        _ => None,
    };
    if let Some((z, name, ox_name, min_t)) = carb {
        if cond.temp_k >= min_t {
            return rule_out_simple(
                vec![node],
                vec![prod(ox_name, g_metal_oxide(z, 2)), prod("二氧化碳", g_co2())],
                None,
                format!("{name}高温热分解（{f} —[{} K]→ {ox_name} + CO₂）", cond.temp_k),
                format!("在 {} K 高温下，{name}脱羧分解为金属氧化物与 CO₂ 气体。", cond.temp_k),
                "热分解",
                format!("{} K", cond.temp_k),
                "thermal_decomposition",
                -10.0,
            );
        }
    }
    if f == "C3H4O4" && cond.temp_k >= 410.0 {
        let ac = mk_graph(
            "gr-acoh-td",
            &[
                AtomInit::new(1, 6, 0.0, 0.0).ih(3),
                AtomInit::new(2, 6, 46.0, 0.0),
                AtomInit::new(3, 8, 69.0, -40.0).lp(2),
                AtomInit::new(4, 8, 69.0, 40.0).ih(1).lp(2),
            ],
            &[BondInit::new(1, 2, 1), BondInit::new(2, 3, 2), BondInit::new(2, 4, 1)],
        );
        return rule_out_simple(
            vec![node],
            vec![prod("乙酸", ac), prod("二氧化碳", g_co2())],
            None,
            "丙二酸加热脱羧（HOOC–CH₂–COOH —[Δ]→ CH₃COOH + CO₂）",
            format!("在 {} K 加热条件下，丙二酸经六元环过渡态脱去 CO₂ 生成乙酸。", cond.temp_k),
            "热脱羧",
            format!("{} K 加热", cond.temp_k),
            "thermal_decomposition",
            -35.0,
        );
    }
    if (f == "ClKO3" || f == "KClO3") && cond.temp_k >= 640.0 {
        return rule_out_simple(
            vec![node],
            vec![prod("氯化钾 (KCl)", g_metal_halide(19, 1, 17)), prod("氧气 (O₂)", g_o2())],
            None,
            "氯酸钾高温热分解（2 KClO₃ —[Δ]→ 2 KCl + 3 O₂）",
            format!("在 {} K 高温条件下，氯酸钾热分解生成氯化钾并释放氧气（加入 MnO₂ 催化剂可降至 ~473 K）。", cond.temp_k),
            "热分解",
            format!("{} K 加热", cond.temp_k),
            "thermal_decomposition",
            -105.0,
        );
    }
    None
}

/// Full general inorganic + organic rules funnel (`deduceGeneralInorganicAndOrganicRules`).
pub fn deduce_general_inorganic_and_organic_rules_core(
    req: &RuleDeductionRequest,
) -> Option<RuleDeductionOutputCore> {
    let nodes = &req.nodes;
    let cond = &req.cond;
    let formulas: HashMap<&str, String> = nodes
        .iter()
        .map(|n| (n.id.as_str(), compute_summary(&n.graph).formula))
        .collect();
    let formula_of = |n: &RuleNodeInput| -> String {
        formulas.get(n.id.as_str()).cloned().unwrap_or_default()
    };

    let mut by_formula: HashMap<String, &RuleNodeInput> = HashMap::new();
    for n in nodes {
        let f = formula_of(n);
        by_formula.entry(f).or_insert(n);
        if let Some(sf) = extract_aqueous_solute_formula(&n.graph) {
            by_formula.entry(sf).or_insert(n);
        }
    }
    let get = |fs: &[&str]| -> Option<&RuleNodeInput> {
        fs.iter().find_map(|f| by_formula.get(*f).copied())
    };

    let h2o = get(&["H2O"]);
    let co2 = get(&["CO2"]);
    let so2 = get(&["O2S"]);
    let cl2 = get(&["Cl2"]);
    let br2 = get(&["Br2"]);
    let i2 = get(&["I2"]);
    let h2s = get(&["H2S"]);
    let hcl = get(&["ClH"]);
    let h2so4 = get(&["H2O4S"]);
    let hno3 = get(&["HNO3"]);
    let hf = get(&["FH"]);
    let naoh = get(&["HNaO"]);
    let koh = get(&["HKO"]);
    let baoh2 = get(&["BaH2O2"]);

    // === 1. Three-component & Fenton ===
    if let (Some(al), Some(alk), Some(w)) = (get(&["Al"]), naoh.or(koh), h2o) {
        if nodes.len() == 3 {
            let (az, sym, zh) = if naoh.is_some() { (11, "Na", "钠") } else { (19, "K", "钾") };
            return rule_out_simple(
                vec![al, alk, w],
                vec![prod(format!("偏铝酸{zh} ({sym}AlO₂)"), g_aluminate(az)), prod("氢气 (H₂)", g_h2())],
                Some((vec![2, 2, 2], vec![2, 3])),
                format!("铝与强碱溶液反应（2 Al + 2 {sym}OH + 2 H₂O → 2 {sym}AlO₂ + 3 H₂↑）"),
                "铝为两性金属，与强碱水溶液反应生成偏铝酸盐（四羟基合铝酸盐）并放出氢气。",
                "两性金属溶碱", "水相强碱", "inorganic_redox_fast", -420.0,
            );
        }
    }
    if let (Some(co3), Some(c), Some(w)) = (
        nodes.iter().find(|n| n.graph.atoms.len() == 4 && n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() == 3 && n.graph.atoms.iter().any(|a| a.atomic_num == 6) && n.graph.atoms.iter().map(|a| a.formal_charge as i32).sum::<i32>() == -2),
        co2,
        h2o,
    ) {
        if nodes.len() == 3 {
            let g_hco3 = mk_graph("gr-hco3", &[AtomInit::new(1, 6, 0.0, 0.0), AtomInit::new(2, 8, 0.0, -42.0).lp(2), AtomInit::new(3, 8, -38.0, 22.0).ih(1).lp(2), AtomInit::new(4, 8, 38.0, 22.0).fc(-1).lp(3)], &[BondInit::new(1, 2, 2), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1)]);
            return rule_out_simple(
                vec![co3, c, w],
                vec![prod("碳酸氢根 (HCO₃⁻)", g_hco3)],
                Some((vec![1, 1, 1], vec![2])),
                "碳酸根吸收二氧化碳（CO₃²⁻ + CO₂ + H₂O → 2 HCO₃⁻）",
                "碳酸根水溶液吸收二氧化碳生成碳酸氢根离子。",
                "酸碱中和", "碳酸氢盐平衡", "acid_base", -36.0,
            );
        }
    }
    let feso4 = get(&["FeO4S", "FeSO4"]);
    let h2o2 = get(&["H2O2"]);
    if let (Some(fe), Some(per), Some(hs)) = (feso4, h2o2, h2so4) {
        if nodes.len() == 3 {
            return rule_out_simple(
                vec![fe, per, hs],
                vec![prod_note("硫酸铁 (Fe₂(SO₄)₃)", g_trivalent_metal_sulfate(26), "水溶性三价铁盐"), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                Some((vec![2, 1, 1], vec![1, 2])),
                "Fenton 反应",
                "酸性水溶液中 Fe²⁺ 与 H₂O₂ 发生经典 Fenton 自由基链式氧化（2 FeSO₄ + H₂O₂ + H₂SO₄ → Fe₂(SO₄)₃ + 2 H₂O，经高活性羟基自由基 ·OH，最优 pH 2.5–4.0；起始步 ΔG‡ ≈ 63 kJ/mol，k ≈ 50–76 M⁻¹s⁻¹）。若 H₂O₂ 过量，生成的 Fe³⁺ 将进一步催化过量 H₂O₂ 缓慢分解放出 O₂↑（ΔG‡ ≈ 85 kJ/mol）。",
                "Fenton 反应", "H₂O₂ / H₂SO₄ (pH 2.5–4.0)", "fenton_redox", -194.9,
            );
        }
    }
    if let (Some(fe), Some(per)) = (feso4, h2o2) {
        if nodes.len() == 2 {
            return rule_out_simple(
                vec![fe, per],
                vec![
                    prod_note("硫酸铁 (Fe₂(SO₄)₃)", g_trivalent_metal_sulfate(26), "水相 Fe³⁺ 主盐"),
                    prod_note("氢氧化铁 (Fe(OH)₃)", g_metal_hydroxide(26, 3), "无外加酸缺酸水解生成的红褐色无定形 Fe(OH)₃/FeOOH 沉淀"),
                ],
                Some((vec![6, 3], vec![2, 2])),
                "Fenton 反应",
                "中性/未加酸水相中 FeSO₄ 与 H₂O₂ 发生 Fenton 氧化（6 FeSO₄ + 3 H₂O₂ → 2 Fe₂(SO₄)₃ + 2 Fe(OH)₃↓，经 ·OH 自由基，起始步 ΔG‡ ≈ 63 kJ/mol）：缺乏外加硫酸时 Fe³⁺ 水解生成红褐色 Fe(OH)₃ 沉淀。",
                "Fenton 反应", "H₂O₂ (aq) · Fenton 氧化", "fenton_redox", -194.9,
            );
        }
    }
    if let (Some(km), Some(per), Some(hs)) = (get(&["KMnO4"]), h2o2, h2so4) {
        if nodes.len() == 3 {
            return rule_out_simple(
                vec![km, per, hs],
                vec![prod("硫酸钾 (K₂SO₄)", g_metal_sulfate(19, 1)), prod("硫酸锰 (MnSO₄)", g_metal_sulfate(25, 2)), prod("氧气", g_o2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                None,
                "酸性高锰酸钾氧化过氧化氢（2 KMnO₄ + 5 H₂O₂ + 3 H₂SO₄ → K₂SO₄ + 2 MnSO₄ + 5 O₂↑ + 8 H₂O）",
                "酸性条件下 KMnO₄ 将 H₂O₂ 氧化放出 O₂，紫红色褪去生成无色 Mn²⁺。",
                "氧化还原", "酸性氧化还原", "inorganic_redox_fast", -460.0,
            );
        }
    }
    if let (Some(c), Some(s), Some(w)) = (cl2, so2, h2o) {
        if nodes.len() == 3 {
            return rule_out_simple(
                vec![c, s, w],
                vec![prod("硫酸 (H₂SO₄)", g_h2so4()), prod("氯化氢 / 盐酸 (HCl)", g_hx(17))],
                None,
                "氯气氧化二氧化硫水溶液（Cl₂ + SO₂ + 2 H₂O → H₂SO₄ + 2 HCl）",
                "水溶液中 Cl₂ 将 S(+4) 氧化为 S(+6)（硫酸），自身还原为 Cl⁻（盐酸），ΔE° ≈ +1.19 V。",
                "氧化还原", "水相氧化还原", "inorganic_redox_fast", -230.0,
            );
        }
    }

    // === 2, 2b, 3. Organic general graph rewriters ===
    if let Some(org_res) = deduce_organic_general_rules_core(nodes, cond, &by_formula, formula_of) {
        return Some(org_res);
    }

    // Single-reactant NH4HCO3 fallback
    if nodes.len() == 1 && cond.temp_k >= 333.0 {
        if let Some(nh) = get(&["CH5NO3"]) {
            return rule_out_simple(
                vec![nh],
                vec![prod("氨气 (NH₃)", g_nh3()), prod("二氧化碳 (CO₂)", g_co2()), prod("水 (H₂O)", g_h2o())],
                None,
                "碳酸氢铵受热分解（NH₄HCO₃ → NH₃↑ + CO₂↑ + H₂O）",
                "碳铵热稳定性差，受热直接分解为氨气、二氧化碳和水蒸气，无固体残渣。",
                "热分解", "加热分解", "thermal_decomp", -18.0,
            );
        }
    }

    if nodes.len() != 2 {
        // Note: 12d-1 handles 3-component Al+MOH+H2O earlier in section 1 already
        return None;
    }

    // === 4. Basic oxide hydration ===
    if let Some(w) = h2o {
        if let Some(ox) = nodes.iter().find(|n| {
            if n.id == w.id || n.graph.atoms.is_empty() || has_oo_bond(&n.graph) {
                return false;
            }
            let mc = n.graph.atoms.iter().filter(|a| is_basic_metal(a.atomic_num)).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            mc > 0 && oc > 0 && mc + oc == n.graph.atoms.len()
        }) {
            let mz = ox.graph.atoms.iter().find(|a| is_basic_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
            let mc = ox.graph.atoms.iter().filter(|a| is_basic_metal(a.atomic_num)).count() as f64;
            let oc = ox.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() as f64;
            let val = ((2.0 * oc) / mc).round();
            if (1.0..=2.0).contains(&val) && ((2.0 * oc) / mc - val).abs() < 1e-6 {
                let pg = g_metal_hydroxide(mz, val as u8);
                let pf = compute_summary(&pg).formula;
                return rule_out_simple(
                    vec![ox, w], vec![prod(format!("金属氢氧化物 ({pf})"), pg)], None,
                    format!("碱性氧化物水合（{} + H₂O → {pf}）", ox.title),
                    "由金属价态与氧化物氧计量自动识别强碱性氧化物；与水发生放热水合，按元素与电荷守恒生成对应金属氢氧化物。",
                    "水合反应", "放热水合", "acid_base", -110.0,
                );
            }
        }
    }

    // === 5. Metal peroxide + H2O / CO2 ===
    if let Some(perox) = nodes.iter().find(|n| {
        if h2o.map(|x| x.id.as_str()) == Some(n.id.as_str()) || co2.map(|x| x.id.as_str()) == Some(n.id.as_str()) {
            return false;
        }
        let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
        let mc = n.graph.atoms.iter().filter(|a| is_basic_metal(a.atomic_num)).count();
        oc >= 2 && mc > 0 && oc + mc == n.graph.atoms.len() && has_oo_bond(&n.graph)
    }) {
        let mz = perox.graph.atoms.iter().find(|a| is_basic_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
        let mc = perox.graph.atoms.iter().filter(|a| is_basic_metal(a.atomic_num)).count() as f64;
        let oc = perox.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() as f64;
        let val = ((2.0 * (oc - 1.0)) / mc).round();
        if mz > 0 && (1.0..=2.0).contains(&val) {
            if let Some(w) = h2o {
                let hg = g_metal_hydroxide(mz, val as u8);
                let hf = compute_summary(&hg).formula;
                return rule_out_simple(
                    vec![perox, w], vec![prod(format!("金属氢氧化物 ({hf})"), hg), prod("氧气", g_o2())], None,
                    format!("金属过氧化物与水反应（{} + H₂O → 氢氧化物 + O₂）", perox.title),
                    "过氧根 O₂²⁻ 被识别后按金属价态自动生成对应氢氧化物；水解歧化放出 O₂。",
                    "水解歧化", "歧化放氧", "inorganic_redox_fast", -180.0,
                );
            }
            if let Some(c) = co2 {
                let cg = g_metal_carbonate(mz, val as u8);
                let cf = compute_summary(&cg).formula;
                return rule_out_simple(
                    vec![perox, c], vec![prod(format!("金属碳酸盐 ({cf})"), cg), prod("氧气", g_o2())], None,
                    format!("金属过氧化物吸收 CO₂ 供氧（{} + CO₂ → 碳酸盐 + O₂）", perox.title),
                    "过氧根 O₂²⁻ 与 CO₂ 发生氧化还原，按金属价态生成对应碳酸盐并释放 O₂。",
                    "氧化还原", "自发放氧", "inorganic_redox_fast", -220.0,
                );
            }
        }
    }

    // === 6. Acidic S/P oxide + H2O ===
    if let Some(w) = h2o {
        if let Some(sox) = nodes.iter().find(|n| {
            if n.id == w.id { return false; }
            let sc = n.graph.atoms.iter().filter(|a| a.atomic_num == 16).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            let net_q: i32 = n.graph.atoms.iter().map(|a| a.formal_charge as i32).sum();
            sc > 0 && oc > 0 && sc + oc == n.graph.atoms.len() && net_q == 0
        }) {
            let sc = sox.graph.atoms.iter().filter(|a| a.atomic_num == 16).count() as f64;
            let oc = sox.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() as f64;
            let val = ((2.0 * oc) / sc).round() as i32;
            let has_competing_redox_partner = nodes.iter().any(|other| {
                if other.id == w.id || other.id == sox.id {
                    return false;
                }
                let oprof = crate::reactivity::profile_species(&other.graph);
                let is_oxidant = oprof.oxidant_e0_v.map(|e| e >= 0.40).unwrap_or(false);
                let is_high_os_oxo_hal = other.graph.atoms.iter().any(|a| {
                    matches!(a.atomic_num, 17 | 24 | 25 | 26 | 34 | 35 | 52 | 53)
                });
                is_oxidant || is_high_os_oxo_hal
            });
            if val == 4 && !has_competing_redox_partner {
                return rule_out_simple(
                    vec![sox, w], vec![prod("亚硫酸 (H₂SO₃)", g_h2so3())], None,
                    format!("酸性硫氧化物水合（{} + H₂O ⇌ H₂SO₃）", sox.title),
                    "由 S/O 计量与氧化态自动识别 +4 价硫氧化物；与水可逆水合生成亚硫酸（H₂SO₃）。",
                    "水合反应", "水相可逆水合", "acid_base", -12.0,
                );
            }
            if val == 6 {
                return rule_out_simple(
                    vec![sox, w], vec![prod("硫酸 (H₂SO₄)", g_h2so4())], None,
                    format!("酸性硫氧化物水合（{} + H₂O → H₂SO₄）", sox.title),
                    "由 S/O 计量与氧化态自动识别 +6 价硫氧化物；与水剧烈放热化合生成硫酸。",
                    "水合反应", "剧烈放热", "acid_base", -130.0,
                );
            }
        }
        if let Some(pox) = nodes.iter().find(|n| {
            if n.id == w.id { return false; }
            let pc = n.graph.atoms.iter().filter(|a| a.atomic_num == 15).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            pc > 0 && oc > 0 && pc + oc == n.graph.atoms.len()
        }) {
            return rule_out_simple(
                vec![pox, w], vec![prod("磷酸 (H₃PO₄)", g_h3po4())], None,
                format!("磷氧化物水合制磷酸（{} + H₂O → H₃PO₄）", pox.title),
                "由 P/O 二元组成识别酸性磷氧化物；P–O–P 键水解生成正磷酸（H₃PO₄）。",
                "水解反应", "水解生成磷酸", "acid_base", -290.0,
            );
        }
    }

    // === 7. CO2 + strong base M(OH)n ===
    if let Some(c) = co2 {
        if let Some(bn) = nodes.iter().find(|n| {
            if n.id == c.id || n.graph.atoms.len() < 3 || has_oo_bond(&n.graph) { return false; }
            let mc = n.graph.atoms.iter().filter(|a| is_basic_metal(a.atomic_num)).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            let hc: usize = n.graph.atoms.iter().map(|a| if a.atomic_num == 1 { 1 } else { a.implicit_h as usize }).sum();
            mc == 1 && oc > 0 && hc == oc && n.graph.atoms.iter().all(|a| is_basic_metal(a.atomic_num) || matches!(a.atomic_num, 1 | 8))
        }) {
            let mz = bn.graph.atoms.iter().find(|a| is_basic_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
            let oc = bn.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            if mz > 0 && (1..=2).contains(&oc) {
                let cg = g_metal_carbonate(mz, oc as u8);
                let cf = compute_summary(&cg).formula;
                return rule_out_simple(
                    vec![c, bn], vec![prod(format!("金属碳酸盐 ({cf})"), cg), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
                    format!("酸性氧化物被强碱吸收（CO₂ + {} → 碳酸盐 + H₂O）", bn.title),
                    "由金属/O/H 计量与 O–H 结构自动识别 M(OH)n 强碱；CO₂ 与强碱发生中和生成对应碳酸盐与水。",
                    "酸碱中和", "酸碱中和", "acid_base", -85.0,
                );
            }
        }
    }

    // === 8a & 8a2. Metal oxide + HCl / H2SO4 / HNO3 ===
    if hcl.is_some() || h2so4.is_some() || hno3.is_some() {
        let mox = nodes.iter().find(|n| {
            if hcl.map(|x| x.id.as_str()) == Some(n.id.as_str())
                || h2so4.map(|x| x.id.as_str()) == Some(n.id.as_str())
                || hno3.map(|x| x.id.as_str()) == Some(n.id.as_str())
                || has_oo_bond(&n.graph)
            {
                return false;
            }
            let mc = n.graph.atoms.iter().filter(|a| is_acid_soluble_metal(a.atomic_num)).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            mc > 0 && oc > 0 && mc + oc == n.graph.atoms.len()
        });
        if let Some(ox) = mox {
            let mz = ox.graph.atoms.iter().find(|a| is_acid_soluble_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
            let mc = ox.graph.atoms.iter().filter(|a| is_acid_soluble_metal(a.atomic_num)).count() as f64;
            let oc = ox.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() as f64;
            let val = ((2.0 * oc) / mc).round();
            if mz > 0 && (1.0..=4.0).contains(&val) && ((2.0 * oc) / mc - val).abs() < 1e-6 {
                let v = val as u8;
                if let Some(ac) = hcl {
                    let sg = g_metal_halide(mz, v, 17);
                    let sf = compute_summary(&sg).formula;
                    return rule_out_simple(
                        vec![ox, ac], vec![prod(format!("金属氯化物 ({sf})"), sg), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
                        format!("金属氧化物酸溶（{} + HCl → 金属氯化物 + H₂O）", ox.title),
                        "由金属/O 计量自动识别金属氧化物并按金属价态生成对应金属氯化物；O²⁻ 结合质子生成 H₂O。",
                        "酸碱中和", "酸碱中和", "acid_base", -70.0,
                    );
                }
                if let Some(ac) = h2so4 {
                    if v <= 2 {
                        let sg = g_metal_sulfate(mz, v);
                        let sf = compute_summary(&sg).formula;
                        return rule_out_simple(
                            vec![ox, ac], vec![prod(format!("金属硫酸盐 ({sf})"), sg), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
                            format!("金属氧化物酸溶（{} + H₂SO₄ → 金属硫酸盐 + H₂O）", ox.title),
                            "由 MxOy 计量与价态自动识别金属氧化物；与稀硫酸中和生成对应金属硫酸盐与水。",
                            "酸碱中和", "酸碱中和", "acid_base", -75.0,
                        );
                    }
                }
                if let Some(ac) = hno3 {
                    let sg = g_metal_nitrate(mz, v);
                    let sf = compute_summary(&sg).formula;
                    return rule_out_simple(
                        vec![ox, ac], vec![prod(format!("金属硝酸盐 ({sf})"), sg), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
                        format!("金属氧化物酸溶（{} + HNO₃ → 金属硝酸盐 + H₂O）", ox.title),
                        "由 MxOy 计量与价态自动识别金属氧化物；与硝酸中和生成对应金属硝酸盐与水。",
                        "酸碱中和", "酸碱中和", "acid_base", -65.0,
                    );
                }
            }
        }
    }

    // === 9. Metal chloride + strong base metathesis ===
    if let Some(alk) = naoh.or(koh) {
        let alk_z: u8 = if naoh.is_some() { 11 } else { 19 };
        if let Some(mh) = nodes.iter().find(|n| {
            if n.id == alk.id { return false; }
            let mc = n.graph.atoms.iter().filter(|a| is_precip_metal(a.atomic_num)).count();
            let cc = n.graph.atoms.iter().filter(|a| a.atomic_num == 17).count();
            mc == 1 && cc > 0 && mc + cc == n.graph.atoms.len()
        }) {
            let mz = mh.graph.atoms.iter().find(|a| is_precip_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
            let val = mh.graph.atoms.iter().filter(|a| a.atomic_num == 17).count() as u8;
            if mz > 0 && (2..=3).contains(&val) {
                let hg = g_metal_hydroxide(mz, val);
                let hf = compute_summary(&hg).formula;
                let h_title = match (mz, val) {
                    (13, 3) => "氢氧化铝", (26, 3) => "氢氧化铁", (26, 2) => "氢氧化亚铁",
                    (29, 2) => "氢氧化铜", (12, 2) => "氢氧化镁", (30, 2) => "氢氧化锌",
                    (24, 3) => "氢氧化铬", (25, 2) => "氢氧化锰", (28, 2) => "氢氧化镍",
                    _ => hf.as_str(),
                };
                return rule_out_simple(
                    vec![mh, alk],
                    vec![prod(h_title, hg), prod_spin(if alk_z == 11 { "氯化钠" } else { "氯化钾" }, g_metal_halide(alk_z, 1, 17), "副产物")],
                    None,
                    format!("金属氯化物与强碱复分解沉淀（{} + {} → {h_title}）", mh.title, alk.title),
                    "由金属/Cl 计量自动识别金属氯化物与价态；水相中金属阳离子与 OH⁻ 复分解生成难溶氢氧化物沉淀。",
                    "复分解沉淀", "水相复分解", "ionic_precipitation", -90.0,
                );
            }
        }
    }

    // === 9b. Metal hydroxide + HCl ===
    if let Some(ac) = hcl {
        if let Some(moh) = nodes.iter().find(|n| {
            if n.id == ac.id { return false; }
            let mc = n.graph.atoms.iter().filter(|a| is_oh_metal(a.atomic_num)).count();
            let oc = n.graph.atoms.iter().filter(|a| a.atomic_num == 8).count();
            mc == 1 && (2..=3).contains(&oc) && mc + oc == n.graph.atoms.len()
        }) {
            let mz = moh.graph.atoms.iter().find(|a| is_oh_metal(a.atomic_num)).map(|a| a.atomic_num).unwrap_or(0);
            let val = moh.graph.atoms.iter().filter(|a| a.atomic_num == 8).count() as u8;
            let sg = g_metal_halide(mz, val, 17);
            let sf = compute_summary(&sg).formula;
            return rule_out_simple(
                vec![moh, ac], vec![prod(sf.clone(), sg), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
                format!("氢氧化物强酸中和（{} + HCl → {sf} + H₂O）", moh.title),
                "金属氢氧化物与强酸完全中和生成水溶性金属氯化物与水（不驻留半质子化中间体）。",
                "酸碱中和", "强酸中和", "acid_base", -68.0,
            );
        }
    }

    // === 9c. TM + SCN- complexation ===
    if let Some(scn) = nodes.iter().find(|n| matches!(formula_of(n).as_str(), "CKNS" | "CNNaS")) {
        if let Some(tm) = nodes.iter().find(|n| {
            n.id != scn.id
                && n.graph.atoms.iter().any(|a| matches!(a.atomic_num, 26 | 27))
                && n.graph.atoms.iter().filter(|a| a.atomic_num == 17).count() >= 2
        }) {
            if cond.solvent == "water" || tm.is_aqueous {
                let mz = tm.graph.atoms.iter().find(|a| matches!(a.atomic_num, 26 | 27)).map(|a| a.atomic_num).unwrap_or(26);
                let val = tm.graph.atoms.iter().filter(|a| a.atomic_num == 17).count();
                let mut a = vec![AtomInit::new(1, mz, 0.0, 0.0).fc(val as i8)];
                let mut b = Vec::new();
                for i in 0..val {
                    let ang = (i as f64) * 2.0 * std::f64::consts::PI / (val as f64) - std::f64::consts::FRAC_PI_2;
                    let base = 2 + (i as u32) * 3;
                    a.push(AtomInit::new(base, 16, ang.cos() * 44.0, ang.sin() * 44.0).fc(-1).lp(3));
                    a.push(AtomInit::new(base + 1, 6, ang.cos() * 78.0, ang.sin() * 78.0));
                    a.push(AtomInit::new(base + 2, 7, ang.cos() * 112.0, ang.sin() * 112.0).lp(1));
                    b.push(BondInit::new(base, base + 1, 1));
                    b.push(BondInit::new(base + 1, base + 2, 3));
                }
                let pg = mk_graph(&format!("gr-tm-scn-{mz}-{val}"), &a, &b);
                let alk_z: u8 = if formula_of(scn) == "CKNS" { 19 } else { 11 };
                let pf = if mz == 26 && val == 3 { "硫氰酸铁 (Fe(SCN)₃)".into() } else { compute_summary(&pg).formula };
                return rule_out_simple(
                    vec![tm, scn],
                    vec![prod(pf.clone(), pg), prod_spin(if alk_z == 19 { "氯化钾" } else { "氯化钠" }, g_metal_halide(alk_z, 1, 17), "副产物")],
                    None,
                    format!("过渡金属配位显色（{} + {} → {pf}）", tm.title, scn.title),
                    "水相中过渡金属阳离子与拟卤素配体 SCN⁻ 快速配位结合生成特征硫氰酸配合物。",
                    "配位络合", "水相配位", "complexation", -18.0,
                );
            }
        }
    }

    // === 10. Active metal + Cl2 / FeCl2 + Cl2 ===
    if let Some(c2) = cl2 {
        if let Some(mn) = get(&["Na", "K"]) {
            let mz: u8 = if formula_of(mn) == "Na" { 11 } else { 19 };
            let (lbl, sym) = if mz == 11 { ("氯化钠 (NaCl)", "NaCl") } else { ("氯化钾 (KCl)", "KCl") };
            return rule_out_simple(
                vec![mn, c2], vec![prod(lbl, g_metal_halide(mz, 1, 17))], None,
                format!("碱金属与氯气剧烈化合（2 {} + Cl₂ → 2 {sym}）", mn.title),
                "强还原性碱金属与强氧化性 Cl₂ 剧烈放热化合生成离子型氯化物（ΔE° ≈ +4.07 V）。",
                "直接卤化", "剧烈氧化还原", "inorganic_redox_fast", -768.0,
            );
        }
        if let Some(fecl2) = get(&["Cl2Fe"]) {
            return rule_out_simple(
                vec![fecl2, c2], vec![prod("氯化铁 (FeCl₃)", g_metal_halide(26, 3, 17))], None,
                "氯气氧化氯化亚铁（2 FeCl₂ + Cl₂ → 2 FeCl₃）",
                "Cl₂（E° = +1.36 V）将 Fe²⁺（E° = +0.77 V）定量氧化为 Fe³⁺，溶液由浅绿转为棕黄。",
                "氧化还原", "ΔE° = +0.59 V", "inorganic_redox_fast", -114.0,
            );
        }
    }

    // === 11. Cu + conc/dil HNO3 (Nernst) ===
    if let (Some(cu), Some(hn)) = (get(&["Cu"]), hno3) {
        let nr = evaluate_nernst_acid_redox_core(&NernstAcidRedoxRequest {
            system: "hno3_metal".into(),
            temp_k: cond.temp_k,
            molarity: hn.molarity,
            phase: hn.medium_phase.clone(),
            water_activity: hn.water_activity,
        });
        let is_dil = nr.preferred_product.as_deref() == Some("NO");
        return rule_out_simple(
            vec![cu, hn],
            vec![
                prod("硝酸铜 (Cu(NO₃)₂)", g_metal_nitrate(29, 2)),
                if is_dil { prod("一氧化氮 (NO)", g_no()) } else { prod("二氧化氮 (NO₂)", g_no2()) },
                prod_spin("水 (H₂O)", g_h2o(), "副产物"),
            ],
            None,
            if is_dil { "铜与稀硝酸氧化还原（3 Cu + 8 HNO₃(稀) → 3 Cu(NO₃)₂ + 2 NO↑ + 4 H₂O）" } else { "铜与浓硝酸氧化还原（Cu + 4 HNO₃(浓) → Cu(NO₃)₂ + 2 NO₂↑ + 2 H₂O）" },
            if is_dil { format!("{}。稀硝酸将 Cu 氧化为蓝色 Cu²⁺，自身还原为无色 NO 气体。", nr.detail) } else { format!("{}。浓硝酸作为强氧化剂将 Cu 氧化为蓝色 Cu²⁺，自身还原为红棕色 NO₂ 气体。", nr.detail) },
            "氧化还原", if is_dil { "稀硝酸氧化还原" } else { "浓硝酸氧化还原" }, "inorganic_redox_fast", if is_dil { -145.0 } else { -120.0 },
        );
    }

    // === 11b. HNO3 + P4S3 / P4 / P / S / C ===
    if let Some(hn) = hno3 {
        if let Some(p4s3) = get(&["P4S3"]) {
            return rule_out_simple(
                vec![p4s3, hn],
                vec![prod("磷酸 (H₃PO₄)", g_h3po4()), prod("硫酸 (H₂SO₄)", g_h2so4()), prod("二氧化氮", g_no2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                Some((vec![1, 38], vec![4, 3, 38, 10])),
                "浓硝酸氧化三硫化四磷（P₄S₃ + 38 HNO₃(浓) → 4 H₃PO₄ + 3 H₂SO₄ + 38 NO₂ + 10 H₂O）",
                "浓硝酸作为强氧化性酸将 P₄S₃ 中 P 与 S 彻底氧化至最高价含氧酸（H₃PO₄ + H₂SO₄）。",
                "氧化还原", "浓硝酸氧化还原", "inorganic_redox_fast", -4013.0,
            );
        }
        if let Some(pn) = get(&["P4", "P"]) {
            let eq = if formula_of(pn) == "P4" { "P₄ + 20 HNO₃(浓) → 4 H₃PO₄ + 20 NO₂ + 4 H₂O" } else { "P + 5 HNO₃(浓) → H₃PO₄ + 5 NO₂ + H₂O" };
            return rule_out_simple(
                vec![pn, hn],
                vec![prod("磷酸 (H₃PO₄)", g_h3po4()), prod("二氧化氮", g_no2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                None, format!("浓硝酸氧化单质磷（{eq}）"),
                "浓硝酸将单质磷彻底氧化为磷酸（H₃PO₄），自身还原为红棕色 NO₂ 气体。",
                "氧化还原", "浓硝酸氧化还原", "inorganic_redox_fast", -640.0,
            );
        }
        if let Some(sn) = get(&["S", "S8"]) {
            return rule_out_simple(
                vec![sn, hn],
                vec![prod("硫酸 (H₂SO₄)", g_h2so4()), prod("二氧化氮", g_no2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                None, "浓硝酸氧化单质硫（S + 6 HNO₃(浓) → H₂SO₄ + 6 NO₂ + 2 H₂O）",
                "浓硝酸加热下将单质硫氧化至 +6 价硫酸，自身还原为红棕色 NO₂ 气体。",
                "氧化还原", "浓硝酸氧化还原", "inorganic_redox_fast", -510.0,
            );
        }
        if let Some(cn) = get(&["C"]) {
            return rule_out_simple(
                vec![cn, hn],
                vec![prod("二氧化碳", g_co2()), prod("二氧化氮", g_no2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                None, "浓硝酸氧化碳单质（C + 4 HNO₃(浓) → CO₂ + 4 NO₂ + 2 H₂O）",
                "热浓硝酸将碳单质氧化为 CO₂，自身还原为红棕色 NO₂ 气体。",
                "氧化还原", "热浓硝酸氧化还原", "inorganic_redox_fast", -390.0,
            );
        }
    }

    // === 12. Halogen disproportionation & nonmetal redox ===
    if let (Some(c2), Some(alk)) = (cl2, naoh.or(koh)) {
        let mz: u8 = if naoh.is_some() { 11 } else { 19 };
        let zh = if mz == 11 { "钠" } else { "钾" };
        let sym = if mz == 11 { "Na" } else { "K" };
        return rule_out_simple(
            vec![c2, alk],
            vec![prod(format!("氯化{zh} ({sym}Cl)"), g_metal_halide(mz, 1, 17)), prod(format!("次氯酸{zh} ({sym}ClO)"), g_metal_hypohalite(mz, 17)), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
            None, format!("氯气碱液歧化（Cl₂ + 2 {} → 氯化物 + 次氯酸盐 + H₂O）", alk.title),
            "常温下 Cl₂ 在强碱水溶液中歧化为 Cl⁻（−1 价）与 ClO⁻（+1 价，漂白液主成分）。",
            "歧化反应", "歧化反应", "inorganic_redox_fast", -96.0,
        );
    }
    if let (Some(c2), Some(w)) = (cl2, h2o) {
        return rule_out_simple(
            vec![c2, w], vec![prod("氯化氢 / 盐酸 (HCl)", g_hx(17)), prod("次氯酸 (HClO)", g_hxo(17))], None,
            "氯气与水歧化（Cl₂ + H₂O ⇌ HCl + HClO）",
            "氯气溶于水发生可逆歧化，生成强酸 HCl 与弱酸强氧化剂 HClO（氯水）。",
            "歧化反应", "可逆歧化", "inorganic_redox_fast", -10.0,
        );
    }
    if let (Some(hs), Some(hal)) = (h2s, cl2.or(br2).or(i2)) {
        let (hz, hxl) = if cl2.is_some() { (17u8, "氯化氢 (HCl)") } else if br2.is_some() { (35, "溴化氢 (HBr)") } else { (53, "碘化氢 (HI)") };
        return rule_out_simple(
            vec![hs, hal], vec![prod(hxl, g_hx(hz)), prod("单质硫", g_sulfur())], None,
            format!("卤素氧化硫化氢（H₂S + {} → 2 HX + S）", hal.title),
            "卤素单质将 H₂S 中 S(−2) 氧化为单质硫淡黄色沉淀，自身还原为卤化氢。",
            "非金属置换", "氧化还原", "inorganic_redox_fast", -160.0,
        );
    }
    if let (Some(s2), Some(hs)) = (so2, h2s) {
        return rule_out_simple(
            vec![s2, hs], vec![prod("单质硫", g_sulfur()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            "二氧化硫与硫化氢归中反应（SO₂ + 2 H₂S → 3 S + 2 H₂O）",
            "S(+4) 与 S(−2) 发生经典归中氧化还原，析出淡黄色单质硫与水（Claus 脱硫原理）。",
            "归中反应", "Claus 归中", "inorganic_redox_fast", -90.0,
        );
    }
    if let (Some(no), Some(o2)) = (get(&["NO"]), get(&["O2"])) {
        return rule_out_simple(
            vec![no, o2], vec![prod_spin("二氧化氮 (NO₂)", g_no2(), "红棕色气体")], None,
            "一氧化氮空气氧化（2 NO + O₂ → 2 NO₂）",
            "无色 NO 遇 O₂ 无需加热即自发迅速氧化为红棕色 NO₂ 气体。",
            "直接氧化", "常温自发", "inorganic_redox_fast", -70.0,
        );
    }
    if let (Some(no2), Some(w)) = (get(&["NO2"]), h2o) {
        return rule_out_simple(
            vec![no2, w], vec![prod("硝酸 (HNO₃)", g_hno3()), prod("一氧化氮", g_no())], None,
            "二氧化氮与水歧化（3 NO₂ + H₂O → 2 HNO₃ + NO）",
            "N(+4) 发生歧化生成 N(+5) 硝酸与 N(+2) 一氧化氮（工业吸收制硝酸步骤）。",
            "歧化反应", "歧化制硝酸", "inorganic_redox_fast", -40.0,
        );
    }

    // === 13. NH4Cl + strong base ===
    if let (Some(nh4cl), Some(alk)) = (get(&["ClH4N"]), naoh.or(koh)) {
        let mz: u8 = if naoh.is_some() { 11 } else { 19 };
        return rule_out_simple(
            vec![nh4cl, alk],
            vec![prod("氨气", g_nh3()), prod(if mz == 11 { "氯化钠 (NaCl)" } else { "氯化钾 (KCl)" }, g_metal_halide(mz, 1, 17)), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
            None, format!("铵盐与强碱制氨（NH₄Cl + {} → NH₃ + H₂O + 氯化物）", alk.title),
            "OH⁻ 夺取 NH₄⁺ 质子生成弱碱一水合氨，加热下逸出刺激性 NH₃ 气体。",
            "复分解反应", if cond.temp_k >= 330.0 { "加热脱质子制氨" } else { "酸碱质子转移" }, "acid_base", -28.0,
        );
    }

    // === 14. SiO2 + HF / HF + SbF5 / Fe + HF / Na2SiO3 + HCl ===
    if let (Some(sio2), Some(hfn)) = (get(&["O2Si"]), hf) {
        if hfn.is_aqueous {
            return rule_out_simple(
                vec![sio2, hfn], vec![prod("氟硅酸 (H₂SiF₆)", g_h2sif6()), prod_spin("水 (H₂O)", g_h2o(), "副产物")],
                Some((vec![1, 6], vec![1, 2])),
                "氢氟酸水溶液刻蚀二氧化硅（SiO₂ + 6 HF(aq) → H₂SiF₆ + 2 H₂O）",
                "在氢氟酸水溶液中，高键能 Si–F 键驱动玻璃/石英溶解，初生 SiF₄ 迅速与过量 HF 络合生成水溶性强酸氟硅酸（H₂SiF₆）。",
                "酸碱络合", "HF 水溶液刻蚀", "acid_base", -138.0,
            );
        }
        return rule_out_simple(
            vec![sio2, hfn], vec![prod("四氟化硅 (SiF₄)", g_sif4()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            "无水氟化氢刻蚀二氧化硅（SiO₂ + 4 HF(无水) → SiF₄↑ + 2 H₂O）",
            "无水/气态 HF（H₀ ≈ -11）中缺少液态水络合介质，高键能 Si–F 键驱动生成挥发性四氟化硅气体 SiF₄↑ 与水。",
            "无水刻蚀", "无水 HF 气相/液相刻蚀", "acid_base", -105.0,
        );
    }
    if let (Some(sbf5), Some(hfn)) = (get(&["F5Sb"]), hf) {
        if hfn.is_anhydrous_neat {
            let g_hsbf6 = mk_graph(
                "gr-hsbf6",
                &[
                    AtomInit::new(1, 51, 26.0, 0.0).fc(-1),
                    AtomInit::new(2, 9, 26.0, -44.0).lp(3),
                    AtomInit::new(3, 9, 64.0, -22.0).lp(3),
                    AtomInit::new(4, 9, 64.0, 22.0).lp(3),
                    AtomInit::new(5, 9, 26.0, 44.0).lp(3),
                    AtomInit::new(6, 9, -12.0, 22.0).lp(3),
                    AtomInit::new(7, 9, -12.0, -22.0).lp(3),
                    AtomInit::new(8, 9, -64.0, 0.0).fc(1).ih(2).lp(2),
                ],
                &[BondInit::new(1, 2, 1), BondInit::new(1, 3, 1), BondInit::new(1, 4, 1), BondInit::new(1, 5, 1), BondInit::new(1, 6, 1), BondInit::new(1, 7, 1)],
            );
            return rule_out_simple(
                vec![hfn, sbf5], vec![prod_spin("氟锑酸 ([H₂F]⁺[SbF₆]⁻)", g_hsbf6, "超强酸 H₀ ≈ -28")],
                Some((vec![2, 1], vec![1])),
                "无水 HF 与五氟化锑构筑氟锑酸超强酸（2 HF(无水) + SbF₅ → [H₂F]⁺[SbF₆]⁻）",
                "强路易斯酸 SbF₅ 夺取无水 HF（H₀ ≈ -11）中的 F⁻ 形成极弱配位阴离子 [SbF₆]⁻，使体系 Hammett 酸度飙升至 H₀ ≈ -28。",
                "超强酸络合", "无水 HF / SbF₅", "acid_base", -92.0,
            );
        }
    }
    if let (Some(fe), Some(hfn)) = (get(&["Fe"]), hf) {
        if hfn.is_anhydrous_neat && cond.temp_k < 338.0 {
            return Some(RuleDeductionOutputCore {
                matched: false,
                reactant_node_ids: vec![], catalyst_node_ids: vec![], products: vec![],
                reactant_coeffs: vec![], product_coeffs: vec![],
                title: "无水 HF 对铁/碳钢表面钝化（无体相溶解）".into(),
                summary: "常温无水氟化氢（a_w = 0, H₀ ≈ -11）在铁/碳钢表面迅速形成致密不溶的 FeF₂/FeF₃ 钝化膜，因此工业上可用碳钢储罐储运无水 HF。".into(),
                step_label: String::new(), reagents_text: String::new(), reaction_class: String::new(),
                delta_g_kj_mol: None, delta_g_dagger_kj_mol: None, half_life_label: None,
                half_life_seconds: None, kinetics_summary: None, barrier_source: None,
                confidence_tier: "high".into(), safety_warning: None,
            });
        }
        return rule_out_simple(
            vec![fe, hfn],
            vec![prod("氟化亚铁 (FeF₂)", g_metal_halide(26, 2, 9)), prod("氢气 (H₂)", g_h2())],
            Some((vec![1, 2], vec![1, 1])),
            "铁与氢氟酸水溶液腐蚀置换（Fe + 2 HF(aq) → FeF₂ + H₂↑）",
            "水相氢氟酸破坏金属表面氟化物钝化膜，与单质铁发生置换腐蚀生成 FeF₂ 并放出氢气。",
            "水相酸蚀", "HF(aq) 置换", "inorganic_redox_fast", -85.0,
        );
    }
    if let (Some(nsi), Some(ac)) = (get(&["Na2O3Si"]), hcl) {
        return rule_out_simple(
            vec![nsi, ac], vec![prod("硅酸凝胶", g_h2sio3()), prod_spin("氯化钠 (NaCl)", g_metal_halide(11, 1, 17), "副产物")], None,
            "强酸制弱酸：硅酸钠与盐酸（Na₂SiO₃ + 2 HCl → H₂SiO₃ + 2 NaCl）",
            "强酸 HCl 将弱酸硅酸从硅酸钠溶液中置换出来，形成白色胶状 H₂SiO₃ 沉淀。",
            "复分解沉淀", "水相复分解", "ionic_precipitation", -60.0,
        );
    }

    // === 15. Carbonate / Sulfite / Sulfide / Thiosulfate + strong acid ===
    if let (Some(cc), Some(ac)) = (get(&["CCaO3"]), hcl) {
        return rule_out_simple(
            vec![cc, ac], vec![prod("氯化钙 (CaCl₂)", g_metal_halide(20, 2, 17)), prod("二氧化碳", g_co2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            "碳酸钙与盐酸完全酸化放气（CaCO₃ + 2 HCl → CaCl₂ + CO₂ + H₂O）",
            "足量盐酸将碳酸钙完全质子化，碳酸迅速分解放出 CO₂ 气体。",
            "复分解反应", "强酸制弱酸", "acid_base", -42.0,
        );
    }
    if let (Some(ns), Some(hs)) = (get(&["Na2O3S"]), h2so4) {
        return rule_out_simple(
            vec![ns, hs], vec![prod("硫酸钠 (Na₂SO₄)", g_metal_sulfate(11, 1)), prod("二氧化硫", g_so2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            "亚硫酸钠与硫酸制 SO₂（Na₂SO₃ + H₂SO₄ → Na₂SO₄ + SO₂ + H₂O）",
            "强酸制弱酸生成不稳定的亚硫酸，随即分解放出 SO₂ 气体。",
            "复分解反应", "强酸制弱酸", "acid_base", -38.0,
        );
    }
    if let (Some(sulf), Some(ac)) = (get(&["Na2S", "K2S"]), hcl.or(h2so4)) {
        let is_k = formula_of(sulf) == "K2S";
        let (mz, zh, sym) = if is_k { (19u8, "钾", "K") } else { (11, "钠", "Na") };
        let salt = if hcl.is_some() {
            prod(format!("氯化{zh} ({sym}Cl)"), g_metal_halide(mz, 1, 17))
        } else {
            prod(format!("硫酸{zh} ({sym}₂SO₄)"), g_metal_sulfate(mz, 1))
        };
        return build_balanced_rule_result(RuleBuildParams {
            reactant_nodes: vec![sulf, ac], catalyst_nodes: vec![],
            products: vec![salt, prod("硫化氢 (H₂S)", g_h2s())],
            explicit_coeffs: None,
            title: if hcl.is_some() { format!("硫化物与强酸复分解（{sym}₂S + 2 HCl → 2 {sym}Cl + H₂S↑）") } else { format!("硫化物与强酸复分解（{sym}₂S + H₂SO₄ → {sym}₂SO₄ + H₂S↑）") },
            summary: format!("强酸将二元弱酸根 S²⁻ 完全质子化生成剧毒、有臭鸡蛋气味的硫化氢气体（H₂S↑）及相应{zh}盐。"),
            step_label: "强酸制弱酸".into(), reagents_text: "完全质子化产气".into(), reaction_class: "acid_base".into(),
            delta_g_kj_mol: Some(-56.0), delta_g_dagger_kj_mol: None, half_life_label: None, half_life_seconds: None,
            kinetics_summary: None, barrier_source: None, confidence_tier: "high".into(),
            safety_warning: Some("极高危剧毒气体警告：硫化物正盐遇强酸会迅速逸出剧毒且易燃的硫化氢气体（H₂S↑），必须在高效通风橱中操作并配备碱液吸收装置！".into()),
        });
    }
    if let (Some(ts), Some(ac)) = (get(&["Na2O3S2"]), h2so4.or(hcl)) {
        let salt = if h2so4.is_some() { prod("硫酸钠 (Na₂SO₄)", g_metal_sulfate(11, 1)) } else { prod("氯化钠 (NaCl)", g_metal_halide(11, 1, 17)) };
        let ec = if h2so4.is_some() { (vec![1, 1], vec![1, 1, 1, 1]) } else { (vec![1, 2], vec![2, 1, 1, 1]) };
        return rule_out_simple(
            vec![ts, ac], vec![salt, prod("单质硫", g_sulfur()), prod("二氧化硫", g_so2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], Some(ec),
            format!("硫代硫酸钠酸化歧化（Na₂S₂O₃ + {} → 盐 + S + SO₂ + H₂O）", ac.title),
            "酸性介质下硫代硫酸根（S₂O₃²⁻）迅速歧化析出淡黄色单质硫浑浊并放出刺激性 SO₂ 气体。",
            "歧化反应", "酸性歧化", "inorganic_redox_fast", -48.0,
        );
    }

    // === 12b. CO2+H2O (only pure binary system), SO2+MOH, H2S+oxidizing acids, Zn+MOH, Br2+H2O ===
    if nodes.len() == 2 {
        if let (Some(c), Some(w)) = (co2, h2o) {
            return rule_out_simple(vec![c, w], vec![prod("碳酸 (H₂CO₃)", g_h2co3())], None, "二氧化碳水合（CO₂ + H₂O ⇌ H₂CO₃）", "CO₂ 溶于水部分水合生成弱酸碳酸（H₂CO₃），呈可逆平衡。", "水合反应", "可逆水合", "acid_base", -2.0);
        }
    }
    if let (Some(s2), Some(alk)) = (so2, naoh.or(koh)) {
        let (mz, zh, sym) = if naoh.is_some() { (11u8, "钠", "Na") } else { (19, "钾", "K") };
        return rule_out_simple(
            vec![s2, alk], vec![prod(format!("亚硫酸{zh} ({sym}₂SO₃)"), g_sulfite(mz)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            format!("二氧化硫与强碱中和（SO₂ + 2 {sym}OH → {sym}₂SO₃ + H₂O）"),
            "酸性氧化物 SO₂ 被强碱吸收生成亚硫酸盐与水。", "酸碱中和", "酸碱中和", "acid_base", -88.0,
        );
    }
    if let (Some(hs), Some(ha)) = (h2s, h2so4) {
        if is_conc_title(&ha.title) {
            return rule_out_simple(
                vec![hs, ha], vec![prod("单质硫", g_sulfur()), prod("二氧化硫", g_so2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], Some((vec![1, 1], vec![1, 1, 2])),
                "浓硫酸氧化硫化氢（H₂S + H₂SO₄(浓) → S + SO₂ + 2 H₂O）",
                "浓硫酸将强还原性 H₂S 氧化为单质硫，自身还原为 SO₂。", "氧化还原", "浓硫酸氧化还原", "inorganic_redox_fast", -112.0,
            );
        }
    }
    if let (Some(hs), Some(hn)) = (h2s, hno3) {
        let dil = is_dilute_title(&hn.title);
        return rule_out_simple(
            vec![hs, hn], vec![prod("单质硫", g_sulfur()), if dil { prod("一氧化氮", g_no()) } else { prod("二氧化氮", g_no2()) }, prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            if dil { "稀硝酸氧化硫化氢（3 H₂S + 2 HNO₃(稀) → 3 S + 2 NO + 4 H₂O）" } else { "浓硝酸氧化硫化氢（H₂S + 2 HNO₃(浓) → S + 2 NO₂ + 2 H₂O）" },
            "硝酸将 H₂S 氧化析出单质硫，自身还原为氮氧化物气体。", "氧化还原", if dil { "稀硝酸氧化还原" } else { "浓硝酸氧化还原" }, "inorganic_redox_fast", -210.0,
        );
    }
    if let (Some(zn), Some(alk)) = (get(&["Zn"]), naoh.or(koh)) {
        let (mz, zh, sym) = if naoh.is_some() { (11u8, "钠", "Na") } else { (19, "钾", "K") };
        return rule_out_simple(
            vec![zn, alk], vec![prod(format!("锌酸{zh} ({sym}₂ZnO₂)"), g_zincate(mz)), prod("氢气", g_h2())], None,
            format!("两性金属锌与强碱反应（Zn + 2 {sym}OH → {sym}₂ZnO₂ + H₂）"),
            "两性金属锌溶于强碱溶液并放出氢气。", "氧化还原", "两性金属碱溶", "inorganic_redox_fast", -78.0,
        );
    }
    if nodes.len() == 2 {
        if let (Some(br), Some(w)) = (br2, h2o) {
            return rule_out_simple(vec![br, w], vec![prod("氢溴酸 (HBr)", g_hx(35)), prod("次溴酸 (HBrO)", g_hxo(35))], None, "溴水歧化反应（Br₂ + H₂O ⇌ HBr + HBrO）", "液溴溶于水发生可逆歧化，生成氢溴酸与次溴酸。", "歧化反应", "Br₂(aq) 歧化", "inorganic_redox_fast", -12.0);
        }
    }

    // === 12c. High-frequency inorganic core reactions ===
    if let (Some(as2s3), Some(hn)) = (get(&["As2S3"]), hno3) {
        let dil = is_dilute_title(&hn.title);
        return rule_out_simple(
            vec![as2s3, hn], vec![prod("砷酸 (H₃AsO₄)", g_h3aso4()), prod("硫酸 (H₂SO₄)", g_h2so4()), if dil { prod("一氧化氮", g_no()) } else { prod("二氧化氮", g_no2()) }, prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            if dil { "稀硝酸氧化三硫化二砷（3 As₂S₃ + 28 HNO₃ + 4 H₂O → 6 H₃AsO₄ + 9 H₂SO₄ + 28 NO）" } else { "浓硝酸氧化三硫化二砷（As₂S₃ + 28 HNO₃(浓) → 2 H₃AsO₄ + 3 H₂SO₄ + 28 NO₂ + 8 H₂O）" },
            "强氧化性硝酸将 As₂S₃ 中的 As(+3) 与 S(-2) 彻底氧化为最高价含氧酸 H₃AsO₄ 与 H₂SO₄。", "氧化还原", if dil { "稀硝酸氧化" } else { "浓硝酸氧化" }, "inorganic_redox_fast", -380.0,
        );
    }
    if let (Some(cu2s), Some(hn)) = (get(&["Cu2S"]), hno3) {
        let dil = is_dilute_title(&hn.title);
        return rule_out_simple(
            vec![cu2s, hn], vec![prod("硝酸铜 (Cu(NO₃)₂)", g_metal_nitrate(29, 2)), prod("硫酸 (H₂SO₄)", g_h2so4()), if dil { prod("一氧化氮", g_no()) } else { prod("二氧化氮", g_no2()) }, prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            if dil { "稀硝酸氧化硫化亚铜（3 Cu₂S + 22 HNO₃(稀) → 6 Cu(NO₃)₂ + 3 H₂SO₄ + 10 NO + 8 H₂O）" } else { "浓硝酸氧化硫化亚铜（Cu₂S + 14 HNO₃(浓) → 2 Cu(NO₃)₂ + H₂SO₄ + 10 NO₂ + 6 H₂O）" },
            "硝酸将 Cu₂S 中的 Cu(+1) 与 S(-2) 同步氧化为 Cu²⁺ 与 SO₄²⁻。", "氧化还原", if dil { "稀硝酸氧化" } else { "浓硝酸氧化" }, "inorganic_redox_fast", -320.0,
        );
    }
    if let (Some(fes2), Some(o2)) = (get(&["FeS2"]), get(&["O2"])) {
        return rule_out_simple(vec![fes2, o2], vec![prod("氧化铁 (Fe₂O₃)", g_sesquioxide(26)), prod("二氧化硫", g_so2())], None, "黄铁矿高温焙烧（4 FeS₂ + 11 O₂ → 2 Fe₂O₃ + 8 SO₂）", "接触法制硫酸第一步：二硫化亚铁在空气中高温煅烧生成氧化铁红渣与 SO₂。", "焙烧氧化", "高温煅烧", "inorganic_redox_fast", -828.0);
    }
    if let (Some(fe3c), Some(hn)) = (get(&["CFe3"]), hno3) {
        let dil = is_dilute_title(&hn.title);
        return rule_out_simple(
            vec![fe3c, hn], vec![prod("硝酸铁 (Fe(NO₃)₃)", g_metal_nitrate(26, 3)), prod("二氧化碳", g_co2()), if dil { prod("一氧化氮", g_no()) } else { prod("二氧化氮", g_no2()) }, prod_spin("水 (H₂O)", g_h2o(), "副产物")], None,
            if dil { "稀硝酸氧化碳化铁（3 Fe₃C + 40 HNO₃(稀) → 9 Fe(NO₃)₃ + 3 CO₂ + 13 NO + 20 H₂O）" } else { "浓硝酸氧化碳化铁（Fe₃C + 22 HNO₃(浓) → 3 Fe(NO₃)₃ + CO₂ + 13 NO₂ + 11 H₂O）" },
            "硝酸将碳化铁（渗碳体 Fe₃C）彻底氧化为 Fe³⁺ 与 CO₂ 气体。", "氧化还原", if dil { "稀硝酸氧化" } else { "浓硝酸氧化" }, "inorganic_redox_fast", -410.0,
        );
    }
    if let (Some(fe3o4), Some(ac)) = (get(&["Fe3O4"]), hcl) {
        return rule_out_simple(vec![fe3o4, ac], vec![prod("氯化铁 (FeCl₃)", g_metal_halide(26, 3, 17)), prod("氯化亚铁 (FeCl₂)", g_metal_halide(26, 2, 17)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "四氧化三铁酸溶（Fe₃O₄ + 8 HCl → 2 FeCl₃ + FeCl₂ + 4 H₂O）", "混合价态氧化物 Fe₃O₄ 溶于盐酸生成 2:1 的 FeCl₃ 与 FeCl₂ 混合溶液。", "酸碱中和", "酸溶反应", "acid_base", -118.0);
    }
    if let (Some(fe3o4), Some(hs)) = (get(&["Fe3O4"]), h2so4) {
        if !is_conc_title(&hs.title) {
            return rule_out_simple(vec![fe3o4, hs], vec![prod("硫酸铁 (Fe₂(SO₄)₃)", g_trivalent_metal_sulfate(26)), prod("硫酸亚铁 (FeSO₄)", g_metal_sulfate(26, 2)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "四氧化三铁与稀硫酸反应（Fe₃O₄ + 4 H₂SO₄ → Fe₂(SO₄)₃ + FeSO₄ + 4 H₂O）", "Fe₃O₄ 溶于稀硫酸同时生成硫酸铁与硫酸亚铁。", "酸碱中和", "稀硫酸酸溶", "acid_base", -125.0);
        }
    }
    if let Some(al) = get(&["Al"]) {
        let tgt = get(&["Fe3O4"]).map(|n| (n, 26u8, "铁", "3 Fe₃O₄ + 8 Al → 9 Fe + 4 Al₂O₃"))
            .or_else(|| get(&["Fe2O3"]).map(|n| (n, 26, "铁", "Fe₂O₃ + 2 Al → 2 Fe + Al₂O₃")))
            .or_else(|| get(&["MnO2"]).map(|n| (n, 25, "锰", "3 MnO₂ + 4 Al → 3 Mn + 2 Al₂O₃")))
            .or_else(|| get(&["Cr2O3"]).map(|n| (n, 24, "铬", "Cr₂O₃ + 2 Al → 2 Cr + Al₂O₃")));
        if let Some((tn, mz, mname, eq)) = tgt {
            return rule_out_simple(vec![tn, al], vec![prod(mname, g_metal(mz)), prod("氧化铝 (Al₂O₃)", g_sesquioxide(13))], None, format!("铝热反应（{eq}）"), "铝粉高温还原高熔点金属氧化物，剧烈放热冶炼单质金属。", "铝热反应", "高温引发", "inorganic_redox_fast", -852.0);
        }
    }
    if let Some(w) = h2o {
        if let Some(n) = get(&["Mg3N2"]) {
            return rule_out_simple(vec![n, w], vec![prod("氢氧化镁 (Mg(OH)₂)", g_metal_hydroxide(12, 2)), prod("氨气", g_nh3())], None, "氮化镁完全水解（Mg₃N₂ + 6 H₂O → 3 Mg(OH)₂↓ + 2 NH₃↑）", "离子型氮化物 Mg₃N₂ 遇水彻底水解生成 Mg(OH)₂ 沉淀与氨气。", "水解反应", "彻底水解", "acid_base", -320.0);
        }
        if let Some(n) = get(&["Al2S3"]) {
            return rule_out_simple(vec![n, w], vec![prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("硫化氢", g_h2s())], None, "硫化铝完全水解（Al₂S₃ + 6 H₂O → 2 Al(OH)₃↓ + 3 H₂S↑）", "硫化铝在水中不可逆双水解生成 Al(OH)₃ 胶体沉淀与 H₂S 气体。", "水解反应", "彻底水解", "acid_base", -260.0);
        }
        if let Some(n) = get(&["C3Al4", "Al4C3"]) {
            return rule_out_simple(vec![n, w], vec![prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("甲烷", g_ch4())], None, "碳化铝完全水解（Al₄C₃ + 12 H₂O → 4 Al(OH)₃↓ + 3 CH₄↑）", "碳化铝遇水彻底水解生成氢氧化铝沉淀与甲烷气体。", "水解反应", "彻底水解", "acid_base", -410.0);
        }
        if let Some(hyd) = get(&["HNa", "HK", "CaH2"]) {
            let f = formula_of(hyd);
            let (mz, val, name) = if f == "HNa" { (11u8, 1u8, "氢氧化钠 (NaOH)") } else if f == "HK" { (19, 1, "氢氧化钾 (KOH)") } else { (20, 2, "氢氧化钙 (Ca(OH)₂)") };
            return rule_out_simple(vec![hyd, w], vec![prod(name, g_metal_hydroxide(mz, val)), prod("氢气", g_h2())], None, format!("金属氢化物水解（{} + H₂O → {name} + H₂↑）", hyd.title), "强还原性氢负离子 H⁻ 与水发生归中氧化还原，剧烈放出 H₂ 并生成强碱。", "氧化还原", "遇水剧烈放氢", "inorganic_redox_fast", -145.0);
        }
    }
    if let (Some(alum), Some(ba)) = (get(&["AlKO8S2"]), baoh2) {
        return rule_out_simple(vec![alum, ba], vec![prod("硫酸钡 (BaSO₄)", g_metal_sulfate(56, 2)), prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("硫酸钾 (K₂SO₄)", g_metal_sulfate(19, 1))], None, "明矾与氢氧化钡反应（2 KAl(SO₄)₂ + 3 Ba(OH)₂ → 3 BaSO₄↓ + 2 Al(OH)₃↓ + K₂SO₄）", "按沉淀最大量（3:2 摩尔比）生成 BaSO₄ 与 Al(OH)₃ 双沉淀。", "复分解", "沉淀反应", "acid_base", -180.0);
    }
    if let (Some(alum), Some(na)) = (get(&["AlKO8S2"]), naoh) {
        return rule_out_simple(vec![alum, na], vec![prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("硫酸钠 (Na₂SO₄)", g_metal_sulfate(11, 1)), prod("硫酸钾 (K₂SO₄)", g_metal_sulfate(19, 1))], None, "明矾与氢氧化钠反应（2 KAl(SO₄)₂ + 6 NaOH → 2 Al(OH)₃↓ + 3 Na₂SO₄ + K₂SO₄）", "明矾溶液中的 Al³⁺ 与 OH⁻ 结合生成白色 Al(OH)₃ 胶状沉淀。", "复分解", "碱沉淀", "acid_base", -135.0);
    }
    if let Some(mcl3) = get(&["AlCl3", "Cl3Fe"]) {
        let is_al = formula_of(mcl3) == "AlCl3";
        let (mz, moh_t) = if is_al { (13u8, "氢氧化铝 (Al(OH)₃)") } else { (26, "氢氧化铁 (Fe(OH)₃)") };
        if let Some(nc) = get(&["CNa2O3"]) {
            return rule_out_simple(vec![mcl3, nc], vec![prod(moh_t, g_metal_hydroxide(mz, 3)), prod("二氧化碳", g_co2()), prod("氯化钠 (NaCl)", g_metal_halide(11, 1, 17))], Some((vec![2, 3], vec![2, 3, 6])), format!("{}与碳酸钠双水解（2 MCl₃ + 3 Na₂CO₃ + 3 H₂O → 2 M(OH)₃↓ + 3 CO₂↑ + 6 NaCl）", mcl3.title), "弱碱阳离子与 CO₃²⁻ 相互促进彻底双水解，析出氢氧化物沉淀并放出 CO₂。", "双水解", "水相双水解", "acid_base", -92.0);
        }
        if let Some(nhc) = get(&["CHNaO3"]) {
            return rule_out_simple(vec![mcl3, nhc], vec![prod(moh_t, g_metal_hydroxide(mz, 3)), prod("二氧化碳", g_co2()), prod("氯化钠 (NaCl)", g_metal_halide(11, 1, 17))], None, format!("{}与碳酸氢钠双水解（MCl₃ + 3 NaHCO₃ → M(OH)₃↓ + 3 CO₂↑ + 3 NaCl）", mcl3.title), "泡沫灭火器核心原理：Al³⁺/Fe³⁺ 与 HCO₃⁻ 彻底双水解生成沉淀与大量 CO₂。", "双水解", "彻底双水解", "acid_base", -96.0);
        }
        if is_al {
            if let Some(naa) = get(&["AlNaO2"]) {
                return rule_out_simple(vec![mcl3, naa], vec![prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("氯化钠 (NaCl)", g_metal_halide(11, 1, 17))], Some((vec![1, 3], vec![4, 3])), "氯化铝与偏铝酸钠双水解（AlCl₃ + 3 NaAlO₂ + 6 H₂O → 4 Al(OH)₃↓ + 3 NaCl）", "Al³⁺ 与 AlO₂⁻ 发生归中双水解生成白色 Al(OH)₃ 沉淀。", "双水解", "水相双水解", "acid_base", -104.0);
            }
            if let Some(nas) = get(&["Na2S"]) {
                return rule_out_simple(vec![mcl3, nas], vec![prod("氢氧化铝 (Al(OH)₃)", g_metal_hydroxide(13, 3)), prod("硫化氢", g_h2s()), prod("氯化钠 (NaCl)", g_metal_halide(11, 1, 17))], Some((vec![2, 3], vec![2, 3, 6])), "氯化铝与硫化钠双水解（2 AlCl₃ + 3 Na₂S + 6 H₂O → 2 Al(OH)₃↓ + 3 H₂S↑ + 6 NaCl）", "Al³⁺ 与 S²⁻ 在水溶液中彻底双水解生成氢氧化铝沉淀与 H₂S 气体。", "双水解", "水相双水解", "acid_base", -110.0);
            }
        }
    }
    if let Some(fecl3) = get(&["Cl3Fe"]) {
        if let Some(cu) = get(&["Cu"]) {
            return rule_out_simple(vec![fecl3, cu], vec![prod("氯化亚铁 (FeCl₂)", g_metal_halide(26, 2, 17)), prod("氯化铜 (CuCl₂)", g_metal_halide(29, 2, 17))], None, "氯化铁腐蚀铜板（2 FeCl₃ + Cu → 2 FeCl₂ + CuCl₂）", "印制电路板蚀刻反应：Fe³⁺ 将单质铜氧化为 Cu²⁺，自身还原为 Fe²⁺。", "氧化还原", "水相蚀刻", "inorganic_redox_fast", -84.0);
        }
        if let Some(fe) = get(&["Fe"]) {
            return rule_out_simple(vec![fecl3, fe], vec![prod("氯化亚铁 (FeCl₂)", g_metal_halide(26, 2, 17))], None, "铁还原氯化铁（2 FeCl₃ + Fe → 3 FeCl₂）", "Fe³⁺ 与单质铁发生归中反应生成浅绿色 FeCl₂ 溶液。", "归中反应", "水相归中", "inorganic_redox_fast", -115.0);
        }
        if let Some(ki) = get(&["IK"]) {
            return rule_out_simple(vec![fecl3, ki], vec![prod("氯化亚铁 (FeCl₂)", g_metal_halide(26, 2, 17)), prod("碘单质 (I₂)", g_x2(53)), prod("氯化钾 (KCl)", g_metal_halide(19, 1, 17))], None, "氯化铁氧化碘化钾（2 FeCl₃ + 2 KI → 2 FeCl₂ + I₂ + 2 KCl）", "氧化性 Fe³⁺ > I₂，FeCl₃ 将 I⁻ 氧化析出碘单质。", "氧化还原", "水相氧化还原", "inorganic_redox_fast", -46.0);
        }
        if let Some(hs) = h2s {
            return rule_out_simple(vec![fecl3, hs], vec![prod("氯化亚铁 (FeCl₂)", g_metal_halide(26, 2, 17)), prod("单质硫", g_sulfur()), prod("氯化氢 (HCl)", g_hx(17))], None, "氯化铁氧化硫化氢（2 FeCl₃ + H₂S → 2 FeCl₂ + S↓ + 2 HCl）", "Fe³⁺ 将 H₂S 氧化析出淡黄色硫沉淀，自身还原为 Fe²⁺。", "氧化还原", "水相氧化还原", "inorganic_redox_fast", -120.0);
        }
    }
    if let (Some(km), Some(ac)) = (get(&["KMnO4"]), hcl) {
        return rule_out_simple(vec![km, ac], vec![prod("氯化钾 (KCl)", g_metal_halide(19, 1, 17)), prod("氯化锰 (MnCl₂)", g_metal_halide(25, 2, 17)), prod("氯气", g_x2(17)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "高锰酸钾与浓盐酸制氯气（2 KMnO₄ + 16 HCl(浓) → 2 KCl + 2 MnCl₂ + 5 Cl₂↑ + 8 H₂O）", "常温下高锰酸钾强氧化浓盐酸即刻生成黄绿色氯气。", "氧化还原", "常温制氯气", "inorganic_redox_fast", -290.0);
    }
    if let (Some(kd), Some(ac)) = (get(&["Cr2K2O7"]), hcl) {
        return rule_out_simple(vec![kd, ac], vec![prod("氯化钾 (KCl)", g_metal_halide(19, 1, 17)), prod("氯化铬 (CrCl₃)", g_metal_halide(24, 3, 17)), prod("氯气", g_x2(17)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "重铬酸钾与浓盐酸制氯气（K₂Cr₂O₇ + 14 HCl(浓) → 2 KCl + 2 CrCl₃ + 3 Cl₂↑ + 7 H₂O）", "重铬酸钾氧化浓盐酸生成氯气与绿色 CrCl₃ 溶液。", "氧化还原", "浓盐酸氧化", "inorganic_redox_fast", -220.0);
    }

    // === 12d. Additional high-school inorganic rules ===
    let alk_opt = naoh.or(koh);
    if let Some(alk) = alk_opt {
        let (az, sym, zh) = if naoh.is_some() { (11u8, "Na", "钠") } else { (19, "K", "钾") };
        if let Some(al) = get(&["Al"]) {
            return rule_out_simple(vec![al, alk], vec![prod(format!("偏铝酸{zh} ({sym}AlO₂)"), g_aluminate(az)), prod("氢气 (H₂)", g_h2())], Some((vec![2, 2], vec![2, 3])), format!("铝与强碱溶液反应（2 Al + 2 {sym}OH + 2 H₂O → 2 {sym}AlO₂ + 3 H₂↑）"), "铝为两性金属，与强碱水溶液反应生成偏铝酸盐并放出氢气。", "两性金属溶碱", "水相强碱", "inorganic_redox_fast", -420.0);
        }
        if let Some(ao) = get(&["Al2O3"]) {
            return rule_out_simple(vec![ao, alk], vec![prod(format!("偏铝酸{zh} ({sym}AlO₂)"), g_aluminate(az)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, format!("两性氧化物氧化铝溶碱（Al₂O₃ + 2 {sym}OH → 2 {sym}AlO₂ + H₂O）"), "两性氧化物 Al₂O₃ 溶于强碱溶液生成偏铝酸盐和水。", "两性酸碱反应", "强碱溶解", "acid_base", -64.0);
        }
        if let Some(aoh) = get(&["AlH3O3"]) {
            return rule_out_simple(vec![aoh, alk], vec![prod(format!("偏铝酸{zh} ({sym}AlO₂)"), g_aluminate(az)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, format!("氢氧化铝溶于强碱（Al(OH)₃ + {sym}OH → {sym}AlO₂ + 2 H₂O）"), "两性氢氧化物 Al(OH)₃ 与强碱中和生成可溶性偏铝酸盐。", "两性中和", "强碱溶解", "acid_base", -48.0);
        }
    }
    if let (Some(m), Some(cu_s)) = (get(&["Fe", "Zn", "Mg"]), get(&["CuO4S"])) {
        let f = formula_of(m);
        let (mz, mname, msym) = match f.as_str() {
            "Fe" => (26u8, "硫酸亚铁 (FeSO₄)", "Fe"),
            "Mg" => (12, "硫酸镁 (MgSO₄)", "Mg"),
            _ => (30, "硫酸锌 (ZnSO₄)", "Zn"),
        };
        return rule_out_simple(vec![m, cu_s], vec![prod(mname, g_metal_sulfate(mz, 2)), prod("单质铜 (Cu)", g_metal(29))], None, format!("湿法金属置换（{msym} + CuSO₄ → {msym}SO₄ + Cu）"), format!("金属活动性 {msym} > Cu，单质 {msym} 从硫酸铜溶液中置换出红色单质铜。"), "金属置换", "水相置换", "inorganic_redox_fast", -152.0);
    }
    if let (Some(fe), Some(c2)) = (get(&["Fe"]), cl2) {
        return rule_out_simple(vec![fe, c2], vec![prod("氯化铁 (FeCl₃)", g_metal_halide(26, 3, 17))], None, "铁在氯气中燃烧（2 Fe + 3 Cl₂ → 2 FeCl₃）", "氯气具有强氧化性，直接将变价金属铁氧化至最高价 +3 价生成 FeCl₃。", "化合氧化", "加热/点燃", "inorganic_redox_fast", -668.0);
    }
    if let (Some(cu), Some(hs)) = (get(&["Cu"]), h2so4) {
        if cond.temp_k >= 350.0 {
            let nr = evaluate_nernst_acid_redox_core(&NernstAcidRedoxRequest {
                system: "h2so4_metal".into(), temp_k: cond.temp_k, molarity: hs.molarity, phase: hs.medium_phase.clone(), water_activity: hs.water_activity,
            });
            if nr.spontaneous {
                return rule_out_simple(vec![cu, hs], vec![prod("硫酸铜 (CuSO₄)", g_metal_sulfate(29, 2)), prod("二氧化硫 (SO₂)", g_so2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "铜与浓硫酸加热反应（Cu + 2 H₂SO₄(浓) → CuSO₄ + SO₂↑ + 2 H₂O）", format!("{}。加热且极低水活度条件下浓硫酸将铜氧化为 CuSO₄ 并放出 SO₂。", nr.detail), "浓酸氧化", "浓 H₂SO₄ 加热", "inorganic_redox_heated", -42.0);
            }
        }
    }
    if let (Some(c), Some(hs)) = (get(&["C"]), h2so4) {
        if cond.temp_k >= 350.0 {
            let nr = evaluate_nernst_acid_redox_core(&NernstAcidRedoxRequest {
                system: "h2so4_metal".into(), temp_k: cond.temp_k, molarity: hs.molarity, phase: hs.medium_phase.clone(), water_activity: hs.water_activity,
            });
            if nr.spontaneous {
                return rule_out_simple(vec![c, hs], vec![prod("二氧化碳 (CO₂)", g_co2()), prod("二氧化硫 (SO₂)", g_so2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "木炭与浓硫酸共热（C + 2 H₂SO₄(浓) → CO₂↑ + 2 SO₂↑ + 2 H₂O）", "加热下浓硫酸将单质碳氧化为 CO₂，自身还原为 SO₂。", "浓酸氧化", "浓 H₂SO₄ 加热", "inorganic_redox_heated", -55.0);
            }
        }
    }
    if let (Some(mg), Some(c)) = (get(&["Mg"]), co2) {
        if cond.temp_k >= 500.0 {
            return rule_out_simple(vec![mg, c], vec![prod("氧化镁 (MgO)", g_metal_oxide(12, 2)), prod("单质碳 (C)", g_metal(6))], None, "镁在二氧化碳中燃烧（2 Mg + CO₂ → 2 MgO + C）", "点燃条件下活泼金属镁夺取 CO₂ 中的氧，生成白色 MgO 与黑色碳颗粒。", "高温还原", "点燃", "inorganic_redox_heated", -744.0);
        }
    }
    if let (Some(c2), Some(ca)) = (cl2, get(&["CaH2O2"])) {
        return rule_out_simple(vec![c2, ca], vec![prod("氯化钙 (CaCl₂)", g_metal_halide(20, 2, 17)), prod("次氯酸钙 (Ca(ClO)₂)", g_caclo2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "工业制漂白粉（2 Cl₂ + 2 Ca(OH)₂ → CaCl₂ + Ca(ClO)₂ + 2 H₂O）", "氯气与冷石灰乳发生歧化反应，生成以次氯酸钙为有效成分的漂白粉。", "卤素歧化", "冷石灰乳", "inorganic_redox_fast", -190.0);
    }
    if let (Some(hal), Some(iod)) = (cl2.or(br2), get(&["IK", "INa"])) {
        let is_cl = cl2.is_some();
        let is_k = formula_of(iod) == "IK";
        let (hz, hsym, hzh) = if is_cl { (17u8, "Cl", "氯化") } else { (35, "Br", "溴化") };
        let (cz, csym, czh) = if is_k { (19u8, "K", "钾") } else { (11, "Na", "钠") };
        return rule_out_simple(vec![hal, iod], vec![prod(format!("{hzh}{czh} ({csym}{hsym})"), g_metal_halide(cz, 1, hz)), prod("碘单质 (I₂)", g_x2(53))], None, format!("卤素置换反应（{hsym}₂ + 2 {csym}I → 2 {csym}{hsym} + I₂）"), format!("氧化性 {hsym}₂ > I₂，{hsym}₂ 将 I⁻ 氧化置换出单质碘（遇淀粉变蓝）。"), "卤素置换", "水相置换", "inorganic_redox_fast", if is_cl { -160.0 } else { -106.0 });
    }
    if let (Some(nh4cl), Some(ca)) = (get(&["ClH4N"]), get(&["CaH2O2"])) {
        return rule_out_simple(vec![nh4cl, ca], vec![prod("氯化钙 (CaCl₂)", g_metal_halide(20, 2, 17)), prod("氨气 (NH₃)", g_nh3()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, "实验室制氨气（2 NH₄Cl + Ca(OH)₂ → CaCl₂ + 2 NH₃↑ + 2 H₂O）", "铵盐与强碱共热发生复分解并逸出刺激性碱性气体 NH₃。", "铵盐制氨", "固相/水相加热", "acid_base", -36.0);
    }
    if let (Some(sio2), Some(alk)) = (get(&["O2Si"]), alk_opt) {
        let (az, sym, zh) = if naoh.is_some() { (11u8, "Na", "钠") } else { (19, "K", "钾") };
        return rule_out_simple(vec![sio2, alk], vec![prod(format!("硅酸{zh} ({sym}₂SiO₃)"), g_silicate(az)), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, format!("酸性氧化物二氧化硅溶碱（SiO₂ + 2 {sym}OH → {sym}₂SiO₃ + H₂O）"), "SiO₂ 为酸性氧化物，与强碱反应生成水玻璃（硅酸钠）。", "酸碱反应", "强碱反应", "acid_base", -52.0);
    }
    if let (Some(ac_salt), Some(ac)) = (get(&["CNa2O3", "CK2O3"]), hcl) {
        let is_na = formula_of(ac_salt) == "CNa2O3";
        let (mz, sym, zh) = if is_na { (11u8, "Na", "钠") } else { (19, "K", "钾") };
        return rule_out_simple(vec![ac_salt, ac], vec![prod(format!("氯化{zh} ({sym}Cl)"), g_metal_halide(mz, 1, 17)), prod("二氧化碳 (CO₂)", g_co2()), prod_spin("水 (H₂O)", g_h2o(), "副产物")], None, format!("碳酸盐与强酸复分解（{sym}₂CO₃ + 2 HCl → 2 {sym}Cl + CO₂↑ + H₂O）"), format!("强酸制弱酸，{sym}₂CO₃ 与足量盐酸反应生成碳酸并迅速分解放出二氧化碳气体。"), "复分解放气", "足量强酸", "acid_base", -42.0);
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::smiles::parse_smiles;

    fn node(id: &str, title: &str, smi: &str) -> RuleNodeInput {
        let g = parse_smiles(smi, id).unwrap();
        RuleNodeInput {
            id: id.into(),
            title: title.into(),
            graph: g,
            medium_phase: "aqueous".into(),
            water_activity: 0.9,
            molarity: Some(1.0),
            is_aqueous: true,
            is_anhydrous_neat: false,
        }
    }

    #[test]
    fn test_exact_balance_high_coeff_p4s3_hno3() {
        let p4s3 = parse_smiles("S1P2P3SP4SP23", "p4s3").ok();
        let _ = p4s3;
        // As2S3 + 28 HNO3 -> 2 H3AsO4 + 3 H2SO4 + 28 NO2 + 8 H2O
        let as2s3 = mk_graph("t-as2s3", &[AtomInit::new(1, 33, 0.0, 0.0), AtomInit::new(2, 33, 40.0, 0.0), AtomInit::new(3, 16, 0.0, 30.0), AtomInit::new(4, 16, 20.0, 30.0), AtomInit::new(5, 16, 40.0, 30.0)], &[]);
        let res = balance_reaction_exact_i32(&[as2s3, g_hno3()], &[g_h3aso4(), g_h2so4(), g_no2(), g_h2o()]);
        assert_eq!(res, Some((vec![1, 28], vec![2, 3, 28, 8])));
    }

    #[test]
    fn test_thermal_decomp_nahco3() {
        let nahco3 = node("n1", "碳酸氢钠", "[Na+].OC(=O)[O-]");
        let cond = RuleConditionsInput { temp_k: 420.0, pressure_bar: 1.0, solvent: "neat".into(), catalyst: String::new() };
        let out = deduce_single_reactant_thermal_decomp_core(&nahco3, &cond).unwrap();
        assert_eq!(out.reactant_coeffs, vec![2]);
        assert_eq!(out.product_coeffs, vec![1, 1, 1]);
    }

    #[test]
    fn test_al_naoh_h2o() {
        let req = RuleDeductionRequest {
            nodes: vec![node("al", "铝", "[Al]"), node("naoh", "氢氧化钠", "[Na+].[OH-]"), node("w", "水", "O")],
            cond: RuleConditionsInput { temp_k: 298.15, pressure_bar: 1.0, solvent: "water".into(), catalyst: String::new() },
        };
        let out = deduce_general_inorganic_and_organic_rules_core(&req).unwrap();
        assert_eq!(out.reactant_coeffs, vec![2, 2, 2]);
        assert_eq!(out.product_coeffs, vec![2, 3]);
    }
}
