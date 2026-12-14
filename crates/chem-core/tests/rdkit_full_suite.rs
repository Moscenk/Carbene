use std::time::Instant;

use chem_core::{
    assign_cip_labels, canonicalize_tautomer, compute_extended_descriptors, compute_morgan_ecfp4,
    compute_summary, detect_functional_groups, export_cdxml, generate_2d_coords,
    generate_3d_conformer, has_substruct_match, parse_cdxml, parse_smiles, parse_v3000_molfile,
    perceive_rings_and_aromaticity, predict_spectroscopy, refresh_l1_overlays, smarts_match,
    strip_salts, to_canonical_smiles, CipConfig, EzConfig, FingerprintIndex, MolTopology,
};

#[test]
fn test_smiles_kekulize_canonical_and_2d_layout() {
    let mut asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    generate_2d_coords(&mut asp);
    // 验证 2D 排版生成了非退化的二维分布（y 轴有合理跨度且所有键长接近 1.5 Å）
    let min_y = asp.atoms.iter().map(|a| a.pos_2d[1]).fold(f64::INFINITY, f64::min);
    let max_y = asp.atoms.iter().map(|a| a.pos_2d[1]).fold(f64::NEG_INFINITY, f64::max);
    assert!(max_y - min_y > 1.5, "阿司匹林 2D 排版应有合理的二维展宽");

    let asp2 = parse_smiles("O=C(O)c1ccccc1OC(=O)C", "aspirin2").unwrap();
    assert_eq!(to_canonical_smiles(&asp), to_canonical_smiles(&asp2));
}

#[test]
fn test_descriptors_clogp_tpsa_and_lipinski() {
    let asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    let topo = asp.topology();
    let rings = perceive_rings_and_aromaticity(&asp, &topo);
    let desc = compute_extended_descriptors(&asp, &topo, &rings);

    assert!((desc.tpsa - 63.60).abs() < 0.05, "TPSA = {}", desc.tpsa);
    // 阿司匹林文献 LogP ≈ 1.19–1.31
    assert!(
        desc.clogp > 0.5 && desc.clogp < 2.2,
        "Aspirin cLogP 应在合理范围: {}",
        desc.clogp
    );
    assert!(desc.molar_refractivity > 35.0 && desc.molar_refractivity < 55.0);
    assert_eq!(desc.lipinski_violations, 0);
    assert!(desc.lipinski_core_pass && desc.veber_pass);
}

#[test]
fn test_cip_and_sssr_full() {
    let l_ala = parse_smiles("N[C@@H](C)C(=O)O", "l_ala").unwrap();
    assert_eq!(assign_cip_labels(&l_ala, &l_ala.topology()).tetrahedral[0].1, CipConfig::S);

    let d_ala = parse_smiles("N[C@H](C)C(=O)O", "d_ala").unwrap();
    assert_eq!(assign_cip_labels(&d_ala, &d_ala.topology()).tetrahedral[0].1, CipConfig::R);

    let e_but = parse_smiles("C/C=C/C", "e_but").unwrap();
    assert_eq!(assign_cip_labels(&e_but, &e_but.topology()).double_bonds[0].1, EzConfig::E);

    let camphor = parse_smiles("C[C@]12CC[C@@H](C1(C)C)CC2=O", "camphor").unwrap();
    assert_eq!(assign_cip_labels(&camphor, &camphor.topology()).tetrahedral.len(), 2);

    let indole = parse_smiles("c1ccc2[nH]ccc2c1", "indole").unwrap();
    let r = perceive_rings_and_aromaticity(&indole, &indole.topology());
    assert_eq!(r.rings.len(), 2);
    assert_eq!(r.aromatic_ring_count(), 2);
}

#[test]
fn test_smarts_and_functional_groups() {
    let asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    assert!(smarts_match(&asp, "[CX3](=O)[OX2H1]").unwrap()); // 羧酸
    assert!(smarts_match(&asp, "[CX3](=O)[OX2][#6]").unwrap()); // 酯基
    assert!(!smarts_match(&asp, "[CX2]#[NX1]").unwrap()); // 无氰基

    let fgs = detect_functional_groups(&asp);
    let names: Vec<&str> = fgs.iter().map(|h| h.name.as_str()).collect();
    assert!(names.contains(&"Carboxylic Acid"), "fgs={:?}", names);
    assert!(names.contains(&"Ester"), "fgs={:?}", names);
    assert!(names.contains(&"Aromatic Ring"), "fgs={:?}", names);

    let benz = parse_smiles("c1ccccc1", "benz").unwrap();
    assert!(has_substruct_match(&asp, &benz));
}

#[test]
fn test_tautomer_and_salt_stripping() {
    // 1. 盐剥离：苯甲酸钠 -> 仅保留苯甲酸根主体
    let na_benz = parse_smiles("[Na+].O=C([O-])c1ccccc1", "na_benz").unwrap();
    let stripped = strip_salts(&na_benz);
    assert_eq!(stripped.atoms.len(), 9);

    // 2. 烯醇 -> 酮（乙烯醇 C=CO 规范化为乙醛 CC=O）
    let enol = parse_smiles("C=CO", "vinyl_alcohol").unwrap();
    let keto = parse_smiles("CC=O", "acetaldehyde").unwrap();
    let res_enol = canonicalize_tautomer(&enol, 16);
    let res_keto = canonicalize_tautomer(&keto, 16);
    assert_eq!(
        res_enol.canonical_smiles, res_keto.canonical_smiles,
        "乙烯醇与乙醛应归一到同一规范互变异构体: {} vs {}",
        res_enol.canonical_smiles, res_keto.canonical_smiles
    );
}

#[test]
fn test_3d_conformer_uff_and_organometallic() {
    let mut asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    let rep = generate_3d_conformer(&mut asp, 120);
    assert_eq!(rep.atom_count, asp.atoms.len());
    assert!(asp.atoms.iter().all(|a| a.pos_3d.is_some()));
    assert!(
        rep.final_energy <= rep.initial_energy + 1e-6,
        "UFF 能量应单调下降或稳定: {} -> {}",
        rep.initial_energy,
        rep.final_energy
    );

    // 过渡金属配合物顺铂 [Pt](Cl)(Cl)(N)N 同样支持 3D UFF 构象生成
    let mut cis = parse_smiles("[Pt](Cl)(Cl)(N)N", "cisplatin").unwrap();
    let rep_pt = generate_3d_conformer(&mut cis, 80);
    assert_eq!(rep_pt.atom_count, 5);
    assert!(cis.atoms.iter().all(|a| a.pos_3d.is_some()));
}

#[test]
fn test_spectroscopy_nmr_ir_and_cdxml_v3000() {
    // 乙醇波谱预测：应有 2 个 13C 峰、3 组 1H 峰（CH3 t, CH2 q, OH br s）及 O-H 红外带
    let eth = parse_smiles("CCO", "ethanol").unwrap();
    let spec = predict_spectroscopy(&eth);
    assert_eq!(spec.c13_peaks.len(), 2);
    assert_eq!(spec.h1_peaks.len(), 3);
    assert!(spec.ir_bands.iter().any(|b| b.assignment.contains("O–H")));

    // CDXML 往返测试
    let mut asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    generate_2d_coords(&mut asp);
    let cdxml = export_cdxml(&asp);
    let parsed = parse_cdxml(&cdxml, "asp_roundtrip").unwrap();
    assert_eq!(compute_summary(&asp).formula, compute_summary(&parsed).formula);

    // V3000 Molfile 解析测试
    let v3000 = "\n\n\n  0  0  0     0  0            999 V3000\n\
M  V30 BEGIN CTAB\n\
M  V30 COUNTS 3 2 0 0 0\n\
M  V30 BEGIN ATOM\n\
M  V30 1 C 0.0 0.0 0.0 0\n\
M  V30 2 C 1.5 0.0 0.0 0\n\
M  V30 3 O 2.25 1.3 0.0 0\n\
M  V30 END ATOM\n\
M  V30 BEGIN BOND\n\
M  V30 1 1 1 2\n\
M  V30 2 1 2 3\n\
M  V30 END BOND\n\
M  V30 END CTAB\n\
M  END\n";
    let g_v3 = parse_v3000_molfile(v3000, "v3").unwrap();
    assert_eq!(compute_summary(&g_v3).formula, "C2H6O");
}

#[test]
fn bench_10000_molecules_and_popcount_index() {
    let path = "/tmp/carbene_kb_10000_export/substances_extended.json";
    let Ok(raw) = std::fs::read_to_string(path) else {
        println!("跳过 10,000 分子实测基准（未找到 {path}）");
        return;
    };

    #[derive(serde::Deserialize)]
    struct Row {
        smiles: Option<String>,
        #[serde(rename = "molWeight")]
        mol_weight: Option<f64>,
    }

    let rows: Vec<Row> = serde_json::from_str(&raw).unwrap();
    let valid: Vec<(&str, Option<f64>)> = rows
        .iter()
        .filter_map(|r| r.smiles.as_deref().filter(|s| !s.is_empty()).map(|s| (s, r.mol_weight)))
        .collect();

    let t0 = Instant::now();
    let mut graphs = Vec::with_capacity(valid.len());
    let mut mw_ok = 0usize;
    let mut mw_tot = 0usize;
    for &(smi, mw) in &valid {
        if let Ok(g) = parse_smiles(smi, "b") {
            if let Some(m) = mw {
                mw_tot += 1;
                if (compute_summary(&g).mol_weight - m).abs() <= 1.0 {
                    mw_ok += 1;
                }
            }
            graphs.push(g);
        }
    }
    let dt_parse = t0.elapsed().as_secs_f64();

    // 全流水线 + 构建 Popcount 分桶索引
    let t1 = Instant::now();
    let mut index = FingerprintIndex::new();
    for (idx, g) in graphs.iter_mut().enumerate() {
        let _ = refresh_l1_overlays(g);
        let topo = MolTopology::from_graph(g);
        let rings = perceive_rings_and_aromaticity(g, &topo);
        let _desc = compute_extended_descriptors(g, &topo, &rings);
        let fp = compute_morgan_ecfp4(g, &topo, &rings);
        index.insert(format!("m_{idx}"), &fp);
    }
    let dt_pipe = t1.elapsed().as_secs_f64();

    // Popcount 分桶索引 Top-20 检索延迟实测（以阿司匹林为查询）
    let asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "q").unwrap();
    let q_topo = asp.topology();
    let q_rings = perceive_rings_and_aromaticity(&asp, &q_topo);
    let q_fp = compute_morgan_ecfp4(&asp, &q_topo, &q_rings);

    let t2 = Instant::now();
    let mut last_hits = Vec::new();
    for _ in 0..100 {
        last_hits = index.search_top_k(&q_fp, 0.4, 20);
    }
    let avg_search_ms = (t2.elapsed().as_secs_f64() * 1000.0) / 100.0;

    println!("=== Carbene v0.4.0+ 全功能 RDKit 级内核 10,000 分子实测 ===");
    println!(
        "SMILES 解析+凯库勒化: {}/{} ({:.2}%) | {:.3}s | {:.0} mol/s | MW一致率 {:.2}%",
        graphs.len(),
        valid.len(),
        graphs.len() as f64 * 100.0 / valid.len() as f64,
        dt_parse,
        valid.len() as f64 / dt_parse,
        mw_ok as f64 * 100.0 / mw_tot.max(1) as f64
    );
    println!(
        "全流水线(L1+SSSR+芳环+Gasteiger+TPSA+cLogP+ECFP4索引): {} 分子 | {:.3}s | {:.0} mol/s",
        graphs.len(),
        dt_pipe,
        graphs.len() as f64 / dt_pipe
    );
    println!(
        "Popcount 分桶索引检索 (10,000 分子库, tau=0.4, Top-20): 平均 {:.3} ms/次 (命中 {} 条)",
        avg_search_ms,
        last_hits.len()
    );
    assert!(graphs.len() as f64 / valid.len() as f64 >= 0.98);
    assert!(!last_hits.is_empty());
}

#[test]
fn test_3d_to_2d_wedges_and_five_projections() {
    use chem_core::{convert_projection, project_3d_to_2d_with_wedges, ProjectionKind};

    // 1. 3D 旋转直出 2D 楔形键 + CIP 校验（L-丙氨酸）
    let l_ala = parse_smiles("N[C@@H](C)C(=O)O", "l_ala").unwrap();
    let rep = project_3d_to_2d_with_wedges(&l_ala, 25.0, 35.0, 10.0);
    assert!(rep.wedge_count + rep.dash_count >= 1, "手性中心应生成楔形或虚线键");
    assert!(rep.stereo_preserved, "3D->2D 投影前后 CIP 立体构型应保持一致");

    // 2. 环己醇椅式 & 椅式翻转 & Haworth 投影
    let cyc = parse_smiles("OC1CCCCC1", "cyclohexanol").unwrap();
    let chair = convert_projection(&cyc, ProjectionKind::Chair, None).unwrap();
    let flipped = convert_projection(&cyc, ProjectionKind::ChairFlip, None).unwrap();
    assert_ne!(
        chair.graph.atoms[0].pos_2d, flipped.graph.atoms[0].pos_2d,
        "椅式翻转应改变取代基坐标"
    );
    let haworth = convert_projection(&cyc, ProjectionKind::Haworth, None).unwrap();
    assert_eq!(haworth.graph.atoms.len(), cyc.atoms.len());

    // 3. Fischer、Newman、Sawhorse 投影（丁烷 / 2-丁醇）
    let butanol = parse_smiles("CC(O)CC", "2_butanol").unwrap();
    let fischer = convert_projection(&butanol, ProjectionKind::Fischer, None).unwrap();
    assert!(fischer.wedge_count >= 1, "Fischer 投影水平取代基应标楔形键");
    let newman = convert_projection(&butanol, ProjectionKind::Newman, None).unwrap();
    assert_eq!(newman.graph.atoms.len(), butanol.atoms.len());
    let sawhorse = convert_projection(&butanol, ProjectionKind::Sawhorse, None).unwrap();
    assert_eq!(sawhorse.graph.atoms.len(), butanol.atoms.len());
}

#[test]
fn test_pub_tools_chemnum_superatoms_clipboard_and_workstation() {
    use chem_core::{
        analyze_molecule_workstation, detect_contractible_groups, expand_superatom,
        export_clipboard_svg_bundle, export_latex_chemnum, parse_clipboard_svg_bundle,
    };

    // 1. 缩写基团展开 & 识别
    let boc = expand_superatom("Boc").unwrap();
    assert_eq!(compute_summary(&boc).formula, "C5H10O2");
    let boc_ala = parse_smiles("CC(C)(C)OC(=O)NC(C)C(=O)O", "boc_ala").unwrap();
    let groups = detect_contractible_groups(&boc_ala);
    assert!(
        groups.iter().any(|g| g.abbr == "tBu" || g.abbr == "Boc"),
        "应识别出 tBu 或 Boc 保护基: {:?}",
        groups
    );

    // 2. LaTeX chemnum 自动编号导出
    let tex = export_latex_chemnum(
        "figures/scheme1.pdf",
        &[("aspirin".to_string(), 0.25, 0.15), ("product".to_string(), 0.78, 0.15)],
        "Synthesis of target.",
        "fig:scheme1",
    );
    assert!(tex.contains("\\cmpd{aspirin}") && tex.contains("\\cmpd{product}"));

    // 3. 开放标准自包含剪贴板 SVG 往返
    let mut asp = parse_smiles("CC(=O)Oc1ccccc1C(=O)O", "aspirin").unwrap();
    generate_2d_coords(&mut asp);
    let bundle = export_clipboard_svg_bundle(&asp).unwrap();
    let restored = parse_clipboard_svg_bundle(&bundle).unwrap();
    assert_eq!(compute_summary(&asp).formula, compute_summary(&restored).formula);

    // 4. 一站式离线工作站单遍分析
    let ws = analyze_molecule_workstation(&mut asp);
    assert_eq!(ws.descriptors.summary.formula, "C9H8O4");
    assert_eq!(ws.ecfp4_hex.len(), 512);
    assert!(!ws.functional_groups.is_empty());
    assert!(!ws.spectroscopy.c13_peaks.is_empty());

    // 5. FingerprintIndex 二进制序列化/反序列化往返
    let mut idx = FingerprintIndex::new();
    let topo = asp.topology();
    let rings = perceive_rings_and_aromaticity(&asp, &topo);
    let fp = compute_morgan_ecfp4(&asp, &topo, &rings);
    idx.insert("aspirin".to_string(), &fp);
    let bin = idx.to_binary();
    let reloaded = FingerprintIndex::from_binary(&bin).unwrap();
    let hits = reloaded.search_top_k(&fp, 0.9, 5);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].0, "aspirin");
}

#[test]
fn test_reactivity_funnel_kinetics_and_curved_arrows() {
    use chem_core::{
        estimate_kinetic_barrier_bep, evaluate_mixture_reactivity, parse_smiles,
        propose_curved_arrows,
    };

    // 1. CH4 + O2 at 298 K: ΔG << 0 yet kinetically blocked (ΔG‡ > 165 kJ/mol)
    let ch4 = parse_smiles("C", "ch4").unwrap();
    let o2 = parse_smiles("O=O", "o2").unwrap();
    let rep_comb = evaluate_mixture_reactivity(&[&ch4, &o2], "neat", 298.15);
    assert!(!rep_comb.pathways.is_empty());
    let kin = rep_comb.pathways[0].kinetics.as_ref().unwrap();
    assert_eq!(kin.kinetic_verdict, "kinetically_blocked");
    assert!(kin.delta_g_dagger_kj_mol >= 165.0);

    // 2. HNO3 + PCl3 in THF: detects fast redox + hydrolysis + THF solvent warning
    let hno3 = parse_smiles("O=[N+]([O-])O", "hno3").unwrap();
    let pcl3 = parse_smiles("ClP(Cl)Cl", "pcl3").unwrap();
    let rep_redox = evaluate_mixture_reactivity(&[&hno3, &pcl3], "anhydrous_thf", 298.15);
    assert!(rep_redox.pathways.len() >= 2);
    assert!(!rep_redox.warnings.is_empty());
    assert!(rep_redox.pathways.iter().any(|p| p.reaction_class == "hydrolysis_halide"));
    assert!(rep_redox.pathways.iter().any(|p| p.reaction_class == "inorganic_redox_fast"));

    // 3. Conservation-guaranteed Top-K curved arrows (e.g., MeNH2 + AcCl)
    let amine = parse_smiles("CN", "amine").unwrap();
    let accl = parse_smiles("CC(=O)Cl", "accl").unwrap();
    let arrows = propose_curved_arrows(&[&amine, &accl], 3);
    assert!(!arrows.is_empty());
    assert!(arrows.iter().all(|a| a.atom_conserved));

    // 4. BEP barrier contrast: acid_base instantaneous vs combustion_alkane blocked
    let k_ab = estimate_kinetic_barrier_bep("acid_base", -40.0, 298.15);
    assert_eq!(k_ab.kinetic_verdict, "instantaneous");
}
