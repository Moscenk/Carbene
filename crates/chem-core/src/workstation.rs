//! 一站式离线化学工作站单遍实时分析包（< 0.1 ms / 分子）
//!
//! 一次调用完成：
//! 分子式/精确质量 + Ertl TPSA + Wildman-Crippen cLogP/MR + Lipinski/Veber +
//! CIP (R/S, E/Z) + 16 类 SMARTS 官能团 + 有机缩写检测 + 实时 ¹³C/¹H NMR & IR 预测 +
//! 规范 SMILES + ECFP4 2048-bit 紧凑十六进制指纹。

use serde::{Deserialize, Serialize};

use crate::cip::{assign_cip_labels, CipReport};
use crate::descriptors::{compute_extended_descriptors, refresh_l1_overlays, ExtendedDescriptors};
use crate::fingerprint::compute_morgan_ecfp4;
use crate::graph::ChemGraph;
use crate::pub_tools::{detect_contractible_groups, ContractibleGroupHit};
use crate::rings::perceive_rings_and_aromaticity;
use crate::smarts::{detect_functional_groups, FunctionalGroupHit};
use crate::smiles::to_canonical_smiles;
use crate::spectroscopy::{predict_spectroscopy, SpectroscopyPrediction};
use crate::topology::MolTopology;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkstationAnalysis {
    pub canonical_smiles: String,
    pub descriptors: ExtendedDescriptors,
    pub cip: CipReport,
    pub functional_groups: Vec<FunctionalGroupHit>,
    pub contractible_groups: Vec<ContractibleGroupHit>,
    pub spectroscopy: SpectroscopyPrediction,
    pub ecfp4_on_bits: u32,
    pub ecfp4_hex: String,
}

/// 对画布当前分子执行单遍全维度离线分析（供侧边栏实时联动与离线结构搜库）
pub fn analyze_molecule_workstation(graph: &mut ChemGraph) -> WorkstationAnalysis {
    let _ = refresh_l1_overlays(graph);
    let topo = MolTopology::from_graph(graph);
    let rings = perceive_rings_and_aromaticity(graph, &topo);

    let descriptors = compute_extended_descriptors(graph, &topo, &rings);
    let cip = assign_cip_labels(graph, &topo);
    let functional_groups = detect_functional_groups(graph);
    let contractible_groups = detect_contractible_groups(graph);
    let spectroscopy = predict_spectroscopy(graph);
    let canonical_smiles = to_canonical_smiles(graph);
    let fp = compute_morgan_ecfp4(graph, &topo, &rings);

    let bytes = fp.to_bytes();
    let mut ecfp4_hex = String::with_capacity(512);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut ecfp4_hex, "{b:02x}");
    }

    WorkstationAnalysis {
        canonical_smiles,
        descriptors,
        cip,
        functional_groups,
        contractible_groups,
        spectroscopy,
        ecfp4_on_bits: fp.on_bits(),
        ecfp4_hex,
    }
}
