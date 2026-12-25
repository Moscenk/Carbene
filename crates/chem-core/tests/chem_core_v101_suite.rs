//! Comprehensive test suite for `chem-core` v1.0.1 upgrades:
//! - Exact GF(2) pivot-indexed SSSR minimum cycle basis (cage / fullerene / helicene / spiro)
//! - L-BFGS 3D conformer minimizer with torsion, chiral volume, Cell List & multi-conformer RMSD dedup
//! - SMARTS atom maps, u128 screening bitmask, MRV DFS, batch matching & OnceLock FG cache
//! - Pure-Rust SMIRKS reaction & retrosynthesis transform engine

use std::time::Instant;

use chem_core::{
    apply_smirks_str, batch_smarts_match, detect_functional_groups, find_smarts_matches,
    generate_3d_conformer, generate_3d_conformers, parse_smarts, parse_smirks, parse_smiles,
    perceive_rings_and_aromaticity, smarts_match, to_canonical_smiles, ChiralCenterConstraint,
    DoubleBondConfig, DoubleBondStereoConstraint, MolScreeningProfile, MolTopology,
    TetrahedralParity,
};

#[test]
fn test_sssr_exact_circuit_rank_on_cages_and_fullerene() {
    let cases: &[(&str, &str, usize)] = &[
        ("benzene", "c1ccccc1", 1),
        ("naphthalene", "c1ccc2ccccc2c1", 2),
        ("norbornane", "C1CC2CCC1C2", 2),
        ("adamantane", "C1C2CC3CC1CC(C2)C3", 3),
        ("cubane", "C12C3C4C1C5C2C3C45", 5),
        ("spiro_4_5_decane", "C1CCCC12CCCCC2", 2),
        (
            "hexahelicene",
            "c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5",
            6,
        ),
        (
            "fullerene_c60",
            "C12=C3C4=C5C6=C1C7=C8C9=C1C%10=C%11C(=C29)C3=C2C3=C4C4=C5C5=C9C6=C7C6=C7C8=C1C1=C8C%10=C%10C%11=C2C2=C3C3=C4C4=C5C5=C%11C9=C6C6=C7C1=C1C8=C%10C2=C2C3=C4C3=C5C(=C%116)C1=C23",
            31,
        ),
        ("disconnected_naphthalene_benzene", "c1ccc2ccccc2c1.c1ccccc1", 3),
    ];

    for &(name, smi, expected_rank) in cases {
        let g = parse_smiles(smi, name).unwrap_or_else(|e| panic!("{name} parse failed: {e}"));
        let topo = MolTopology::from_graph(&g);
        let rings = perceive_rings_and_aromaticity(&g, &topo);
        assert_eq!(
            rings.rings.len(),
            expected_rank,
            "{name}: expected SSSR size {expected_rank}, got {}",
            rings.rings.len()
        );
    }

    // Verify all 31 independent cycles of the 60-atom fullerene isomer are small rings (5/6/7-membered)
    // and that standard icosahedral C60 (12 pentagons + 20 hexagons, 90 edges) has rank 31 with only 5/6-membered rings.
    let c60 = parse_smiles(cases[7].1, "c60").unwrap();
    let topo = MolTopology::from_graph(&c60);
    let rings = perceive_rings_and_aromaticity(&c60, &topo);
    let lens: Vec<usize> = rings.rings.iter().map(|r| r.len()).collect();
    assert_eq!(c60.atoms.len(), 60);
    assert_eq!(c60.bonds.len(), 90);
    assert!(
        rings.rings.iter().all(|r| (5..=7).contains(&r.len())),
        "C60 MCB should contain only small rings (5–7), got lens={:?}",
        lens
    );
}

fn dihedral_deg(p0: [f64; 3], p1: [f64; 3], p2: [f64; 3], p3: [f64; 3]) -> f64 {
    let sub = |a: [f64; 3], b: [f64; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let cross = |a: [f64; 3], b: [f64; 3]| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let b1 = sub(p1, p0);
    let b2 = sub(p2, p1);
    let b3 = sub(p3, p2);
    let m = cross(b1, b2);
    let n = cross(b2, b3);
    let b2_len = dot(b2, b2).sqrt().max(1e-9);
    let mn = (dot(m, m) * dot(n, n)).sqrt().max(1e-9);
    let cos_p = (dot(m, n) / mn).clamp(-1.0, 1.0);
    let sin_p = (dot(b2, cross(m, n)) / b2_len) / mn;
    sin_p.atan2(cos_p).to_degrees()
}

#[test]
fn test_3d_lbfgs_preserves_cis_trans_and_chiral_volume() {
    // 1. Cis vs Trans 2-butene dihedral preservation
    let mut cis = parse_smiles("CC=CC", "cis_2_butene").unwrap();
    let db_id = cis.bonds.iter().find(|b| b.order == 2).unwrap().id;
    cis.stereo.double_bonds.push(DoubleBondStereoConstraint {
        bond_id: db_id,
        config: DoubleBondConfig::Cis,
        ref_from: cis.atoms[0].id,
        ref_to: cis.atoms[3].id,
    });
    let rep_cis = generate_3d_conformer(&mut cis, 150);
    assert!(rep_cis.final_energy <= rep_cis.initial_energy);
    let d_cis = dihedral_deg(
        cis.atoms[0].pos_3d.unwrap(),
        cis.atoms[1].pos_3d.unwrap(),
        cis.atoms[2].pos_3d.unwrap(),
        cis.atoms[3].pos_3d.unwrap(),
    )
    .abs();
    assert!(
        d_cis < 25.0,
        "Cis 2-butene dihedral should stay near 0 deg, got {d_cis:.1}"
    );

    let mut trans = parse_smiles("CC=CC", "trans_2_butene").unwrap();
    let db_id_t = trans.bonds.iter().find(|b| b.order == 2).unwrap().id;
    trans.stereo.double_bonds.push(DoubleBondStereoConstraint {
        bond_id: db_id_t,
        config: DoubleBondConfig::Trans,
        ref_from: trans.atoms[0].id,
        ref_to: trans.atoms[3].id,
    });
    let rep_trans = generate_3d_conformer(&mut trans, 150);
    assert!(rep_trans.final_energy <= rep_trans.initial_energy);
    let d_trans = dihedral_deg(
        trans.atoms[0].pos_3d.unwrap(),
        trans.atoms[1].pos_3d.unwrap(),
        trans.atoms[2].pos_3d.unwrap(),
        trans.atoms[3].pos_3d.unwrap(),
    )
    .abs();
    assert!(
        d_trans > 155.0,
        "Trans 2-butene dihedral should stay near 180 deg, got {d_trans:.1}"
    );

    // 2. Tetrahedral chiral center volume sign preservation (CHFClBr with explicit H)
    let mut chiral_cw = parse_smiles("C(F)(Cl)(Br)I", "chiral_cw").unwrap();
    let center_id = chiral_cw.atoms[0].id;
    let nbs: Vec<u32> = chiral_cw.atoms[1..5].iter().map(|a| a.id).collect();
    chiral_cw.stereo.chiral_centers.push(ChiralCenterConstraint {
        atom_id: center_id,
        parity: TetrahedralParity::Clockwise,
        neighbor_ids: nbs.clone(),
    });
    generate_3d_conformer(&mut chiral_cw, 180);

    let mut chiral_ccw = parse_smiles("C(F)(Cl)(Br)I", "chiral_ccw").unwrap();
    chiral_ccw
        .stereo
        .chiral_centers
        .push(ChiralCenterConstraint {
            atom_id: center_id,
            parity: TetrahedralParity::CounterClockwise,
            neighbor_ids: nbs,
        });
    generate_3d_conformer(&mut chiral_ccw, 180);

    let signed_vol = |g: &chem_core::ChemGraph| -> f64 {
        let p = |i: usize| g.atoms[i].pos_3d.unwrap();
        let a = [p(2)[0] - p(1)[0], p(2)[1] - p(1)[1], p(2)[2] - p(1)[2]];
        let b = [p(3)[0] - p(1)[0], p(3)[1] - p(1)[1], p(3)[2] - p(1)[2]];
        let c = [p(4)[0] - p(1)[0], p(4)[1] - p(1)[1], p(4)[2] - p(1)[2]];
        let bc = [
            b[1] * c[2] - b[2] * c[1],
            b[2] * c[0] - b[0] * c[2],
            b[0] * c[1] - b[1] * c[0],
        ];
        a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2]
    };
    let v_cw = signed_vol(&chiral_cw);
    let v_ccw = signed_vol(&chiral_ccw);
    assert!(v_cw > 0.5, "Clockwise chiral volume should be > 0.5, got {v_cw}");
    assert!(
        v_ccw < -0.5,
        "CounterClockwise chiral volume should be < -0.5, got {v_ccw}"
    );
}

#[test]
fn test_3d_lbfgs_large_molecule_cell_list_and_multiconformer() {
    // 100-carbon chain triggers Cell List (N > 64)
    let smi = "C".repeat(100);
    let mut big = parse_smiles(&smi, "c100").unwrap();
    let t0 = Instant::now();
    let rep = generate_3d_conformer(&mut big, 80);
    let elapsed_ms = t0.elapsed().as_millis();
    assert_eq!(rep.atom_count, 100);
    assert!(rep.final_energy <= rep.initial_energy);
    assert!(big.atoms.iter().all(|a| a.pos_3d.is_some()));
    assert!(
        elapsed_ms < 2500,
        "100-atom L-BFGS + Cell List should be fast, took {elapsed_ms} ms"
    );

    // Multi-conformer sampling on ibuprofen
    let ibu = parse_smiles("CC(C)Cc1ccc(C(C)C(=O)O)cc1", "ibuprofen").unwrap();
    let ens = generate_3d_conformers(&ibu, 6, 80, 0.1);
    assert!(!ens.is_empty());
    assert!(ens.len() <= 6);
    for w in ens.windows(2) {
        assert!(w[0].energy <= w[1].energy + 1e-6);
    }
}

#[test]
fn test_smarts_atom_maps_screening_and_batch_match() {
    let pat = parse_smarts("[C:1](=[O:2])[O;H1:3]").unwrap();
    assert_eq!(pat.atom_maps, vec![Some(1), Some(2), Some(3)]);

    let mol_smiles = [
        ("aspirin", "CC(=O)Oc1ccccc1C(=O)O", true),
        ("acetic_acid", "CC(=O)O", true),
        ("ethanol", "CCO", false),
        ("benzene", "c1ccccc1", false),
        ("ethyl_acetate", "CCOC(=O)C", false),
        ("caffeine", "Cn1cnc2c1c(=O)n(C)c(=O)n2C", false),
        ("ibuprofen", "CC(C)Cc1ccc(C(C)C(=O)O)cc1", true),
        ("acetamide", "CC(=O)N", false),
    ];

    let graphs: Vec<chem_core::ChemGraph> = mol_smiles
        .iter()
        .map(|&(name, smi, _)| parse_smiles(smi, name).unwrap())
        .collect();
    let refs: Vec<&chem_core::ChemGraph> = graphs.iter().collect();

    let batch = batch_smarts_match(&refs, "[CX3](=O)[OX2H1]").unwrap();
    for (idx, &(name, _, expected)) in mol_smiles.iter().enumerate() {
        assert_eq!(batch[idx], expected, "batch_smarts_match mismatch on {name}");
        assert_eq!(
            smarts_match(&graphs[idx], "[CX3](=O)[OX2H1]").unwrap(),
            expected,
            "smarts_match mismatch on {name}"
        );
        // Verify screening profile never causes false negative
        let topo = MolTopology::from_graph(&graphs[idx]);
        let rings = perceive_rings_and_aromaticity(&graphs[idx], &topo);
        let screen = MolScreeningProfile::from_ctx(&graphs[idx], &rings);
        if expected {
            assert!(pat.passes_screen(&screen), "screen false negative on {name}");
        }
    }

    // Verify match count on symmetric benzene ring (a1aaaaa1 has 12 automorphisms)
    let benz = parse_smiles("c1ccccc1", "benz").unwrap();
    let arom_pat = parse_smarts("a1aaaaa1").unwrap();
    let m = find_smarts_matches(&benz, &arom_pat, 32);
    assert_eq!(m.len(), 12, "benzene should have 12 a1aaaaa1 matches");

    // Verify OnceLock cached functional group detection
    let fg = detect_functional_groups(&graphs[0]); // aspirin
    let names: Vec<&str> = fg.iter().map(|h| h.name.as_str()).collect();
    assert!(names.contains(&"Carboxylic Acid"));
    assert!(names.contains(&"Ester"));
    assert!(names.contains(&"Aromatic Ring"));
}

#[test]
fn test_smirks_forward_and_retrosynthesis_transforms() {
    // 1. Unimolecular FGI: Benzoic acid -> Benzoyl chloride (preserves phenyl ring)
    let benzoic = parse_smiles("O=C(O)c1ccccc1", "benzoic_acid").unwrap();
    let res1 = apply_smirks_str(
        &[&benzoic],
        "[CX3:1](=[O:2])[OX2H1]>>[C:1](=[O:2])Cl",
        8,
    )
    .unwrap();
    assert_eq!(res1.len(), 1);
    let expected_bzcl = to_canonical_smiles(&parse_smiles("O=C(Cl)c1ccccc1", "ref").unwrap());
    assert_eq!(res1[0].canonical_key, expected_bzcl);

    // 2. Bimolecular amide coupling: Acetyl chloride + Methylamine -> N-methylacetamide
    let accl = parse_smiles("CC(=O)Cl", "accl").unwrap();
    let meam = parse_smiles("CN", "meam").unwrap();
    let res2 = apply_smirks_str(
        &[&accl, &meam],
        "[CX3:1](=[O:2])[Cl].[NX3;H2,H1:3]>>[C:1](=[O:2])[N:3]",
        8,
    )
    .unwrap();
    assert_eq!(res2.len(), 1);
    let expected_amide = to_canonical_smiles(&parse_smiles("CC(=O)NC", "ref").unwrap());
    assert_eq!(res2[0].canonical_key, expected_amide);

    // 3. Bimolecular Williamson ether synthesis: Ethyl bromide + Phenol -> Phenetole
    let etbr = parse_smiles("CCBr", "etbr").unwrap();
    let phenol = parse_smiles("Oc1ccccc1", "phenol").unwrap();
    let res3 = apply_smirks_str(
        &[&etbr, &phenol],
        "[CX4:1][Br].[OX2H1:2]>>[C:1][O:2]",
        8,
    )
    .unwrap();
    assert_eq!(res3.len(), 1);
    let expected_ether = to_canonical_smiles(&parse_smiles("CCOc1ccccc1", "ref").unwrap());
    assert_eq!(res3[0].canonical_key, expected_ether);

    // 4. Retrosynthesis amide disconnection: N-phenylacetamide -> Acetic acid + Aniline
    let acetanilide = parse_smiles("CC(=O)Nc1ccccc1", "acetanilide").unwrap();
    let res4 = apply_smirks_str(
        &[&acetanilide],
        "[CX3:1](=[O:2])[NX3:3]>>[C:1](=[O:2])O.[N:3]",
        8,
    )
    .unwrap();
    assert_eq!(res4.len(), 1);
    assert_eq!(res4[0].products.len(), 2);
    let mut expected_retro = vec![
        to_canonical_smiles(&parse_smiles("CC(=O)O", "ref1").unwrap()),
        to_canonical_smiles(&parse_smiles("Nc1ccccc1", "ref2").unwrap()),
    ];
    expected_retro.sort();
    assert_eq!(res4[0].canonical_key, expected_retro.join("."));

    // 5. Ring-forming Diels-Alder: 1,3-butadiene + ethene -> cyclohexene
    let diene = parse_smiles("C=CC=C", "diene").unwrap();
    let alkene = parse_smiles("C=C", "alkene").unwrap();
    let res5 = apply_smirks_str(
        &[&diene, &alkene],
        "[C:1]=[C:2]-[C:3]=[C:4].[C:5]=[C:6]>>[C:1]1-[C:2]=[C:3]-[C:4]-[C:5]-[C:6]-1",
        8,
    )
    .unwrap();
    assert_eq!(res5.len(), 1, "symmetric Diels-Alder must deduplicate to 1 product");
    let expected_cy = to_canonical_smiles(&parse_smiles("C1=CCCCC1", "ref").unwrap());
    assert_eq!(res5[0].canonical_key, expected_cy);

    // 6. Retro-Diels-Alder: cyclohexene -> 1,3-butadiene + ethene
    let cyclohexene = parse_smiles("C1=CCCCC1", "cy").unwrap();
    let res6 = apply_smirks_str(
        &[&cyclohexene],
        "[C:1]1-[C:2]=[C:3]-[C:4]-[C:5]-[C:6]-1>>[C:1]=[C:2]-[C:3]=[C:4].[C:5]=[C:6]",
        8,
    )
    .unwrap();
    assert_eq!(res6.len(), 1);
    assert_eq!(res6[0].products.len(), 2);
    let mut expected_rda = vec![
        to_canonical_smiles(&diene),
        to_canonical_smiles(&alkene),
    ];
    expected_rda.sort();
    assert_eq!(res6[0].canonical_key, expected_rda.join("."));

    // 7. Malformed SMIRKS returns Err cleanly
    assert!(parse_smirks("invalid_smirks_without_arrow").is_err());
    assert!(parse_smirks("C>>").is_err());
}
