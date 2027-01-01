    use super::*;
    use crate::descriptors::refresh_l1_overlays;
    use crate::smiles::parse_smiles;

    fn mk(id: &str, smi: &str) -> ChemGraph {
        let mut g = parse_smiles(smi, id).expect("valid smiles");
        g.perceive_implicit_h_and_lone_pairs();
        refresh_l1_overlays(&mut g);
        g
    }

    #[test]
    fn test_proton_transfer_hcl_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcl", "Cl"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(!cands.is_empty(), "HCl + NH3 should yield proton transfer candidate");
        let c = &cands[0];
        assert_eq!(c.kind, "proton_transfer");
        assert_eq!(c.product_graphs.len(), 2);
        assert!(c.delta_g_kj_mol.unwrap_or(0.0) < 0.0);
    }

    #[test]
    fn test_proton_transfer_with_hydroxide_bases() {
        for (name, acid_smi) in [
            ("AcOH", "CC(=O)O"),
            ("PhOH", "Oc1ccccc1"),
            ("H2SO4", "OS(=O)(=O)O"),
            ("HCl", "Cl"),
        ] {
            let req = GraphRxnRequest {
                reactants: vec![mk(name, acid_smi), mk("oh", "[OH-]")],
                temp_k: 298.15,
                solvent: "water".to_string(),
                max_candidates: 8,
            };
            let cands = generate_generic_graph_reactions(&req);
            let pt = cands.iter().find(|c| c.kind == "proton_transfer");
            assert!(
                pt.is_some(),
                "{} + [OH-] should yield proton_transfer candidate",
                name
            );
            assert!(
                pt.and_then(|c| c.delta_g_kj_mol).unwrap_or(0.0) < 0.0,
                "{} + [OH-] should be exergonic",
                name
            );
        }
    }

    #[test]
    fn test_lewis_adduct_bf3_nh3() {
        let req = GraphRxnRequest {
            reactants: vec![mk("bf3", "FB(F)F"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "lewis_adduct" && c.product_graphs.len() == 1),
            "BF3 + NH3 should form a single Lewis adduct"
        );
    }

    #[test]
    fn test_boronic_acid_and_bpin_skip_neutral_lewis_adduct() {
        let req = GraphRxnRequest {
            reactants: vec![mk("bpin", "CC1(C)OB(c2ccccc2)OC1(C)C"), mk("nb", "O=[N+]([O-])c1ccc(Br)cc1")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            !cands.iter().any(|c| c.kind == "lewis_adduct"),
            "Bpin + 4-nitrobromobenzene MUST NOT form a bogus Lewis adduct! Got {:?}",
            cands.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_pd_buchwald_hartwig_and_suzuki_cross_coupling() {
        let bh = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("arbr", "Brc1ccccc1"), mk("amine", "CN"), mk("pd", "[Pd]")],
            temp_k: 363.15,
            solvent: "toluene".to_string(),
            max_candidates: 12,
        });
        assert!(
            bh.iter().any(|c| c.kind == "pd_cross_coupling" && c.catalyst_indices == vec![2]),
            "ArBr + MeNH2 + [Pd] should yield Buchwald-Hartwig pd_cross_coupling, got {:?}",
            bh.iter().map(|c| (&c.kind, &c.catalyst_indices)).collect::<Vec<_>>()
        );
        let suz = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("arbr", "Brc1ccccc1"), mk("bpin", "CC1(C)OB(c2ccccc2)OC1(C)C"), mk("pd", "[Pd]")],
            temp_k: 353.15,
            solvent: "toluene".to_string(),
            max_candidates: 12,
        });
        assert!(
            suz.iter().any(|c| c.kind == "pd_cross_coupling" && c.catalyst_indices == vec![2]),
            "ArBr + PhBpin + [Pd] should yield Suzuki pd_cross_coupling, got {:?}",
            suz.iter().map(|c| (&c.kind, &c.catalyst_indices)).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_carbocation_capture_and_unimolecular_collapse() {
        let cap = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("tbu", "C[C+](C)C"), mk("cl", "[Cl-]")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 8,
        });
        assert!(
            cap.iter().any(|c| c.kind == "carbocation_capture" && c.product_formulas.contains(&"C4H9Cl".to_string())),
            "t-Bu+ + Cl- should yield t-BuCl, got {:?}",
            cap.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );
        let col = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("tet", "CC([O-])(Cl)C")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 4,
        });
        assert!(
            col.iter().any(|c| c.kind == "tetrahedral_collapse"),
            "CC([O-])(Cl)C should collapse to acetone + Cl-, got {:?}",
            col.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_nucleophilic_addition_and_imine_condensation() {
        let req = GraphRxnRequest {
            reactants: vec![mk("hcho", "C=O"), mk("nh3", "N")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "nucleophilic_addition" && c.product_graphs.len() == 1),
            "HCHO + NH3 should form hemiaminal addition adduct"
        );
        assert!(
            cands.iter().any(|c| c.kind == "condensation_elimination" && c.product_graphs.len() == 2),
            "HCHO + NH3 Step-2 should emerge imine + H2O condensation"
        );
    }

    #[test]
    fn test_acyl_substitution_emergence() {
        let req = GraphRxnRequest {
            reactants: vec![mk("accl", "CC(=O)Cl"), mk("meam", "CN")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| {
                c.kind == "condensation_elimination"
                    && c.product_formulas.contains(&"C3H7NO".to_string())
                    && c.product_formulas.contains(&"ClH".to_string())
            }),
            "CH3COCl + CH3NH2 should emerge N-methylacetamide + HCl via Step-2 elimination, got {:?}",
            cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_sn2_and_e2_ethyl_bromide_hydroxide() {
        let req = GraphRxnRequest {
            reactants: vec![mk("etbr", "CCBr"), mk("oh", "[OH-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 10,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "sn2_substitution" && c.product_formulas.contains(&"C2H6O".to_string())),
            "EtBr + OH- should yield SN2 ethanol + Br-"
        );
        assert!(
            cands.iter().any(|c| c.kind == "e2_elimination" && c.product_formulas.contains(&"C2H4".to_string())),
            "EtBr + OH- should yield E2 ethene + H2O + Br-"
        );
    }

    #[test]
    fn test_electrophilic_addition_markovnikov_and_br2() {
        let req = GraphRxnRequest {
            reactants: vec![mk("propene", "C=CC"), mk("hbr", "Br")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "electrophilic_addition" && c.product_formulas == vec!["C3H7Br"]),
            "Propene + HBr should yield C3H7Br"
        );
    }

    #[test]
    fn test_diels_alder_butadiene_acrolein() {
        let req = GraphRxnRequest {
            reactants: vec![mk("diene", "C=CC=C"), mk("acrolein", "C=CC=O")],
            temp_k: 350.0,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        };
        let cands = generate_generic_graph_reactions(&req);
        assert!(
            cands.iter().any(|c| c.kind == "diels_alder" && c.product_formulas == vec!["C7H10O"]),
            "Butadiene + acrolein should yield Diels-Alder cyclohexene-carbaldehyde (C7H10O)"
        );
    }

    #[test]
    fn test_slice_a_general_operators_audit() {
        let az_cp = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("az", "c1ccc2cccc2cc1"), mk("cp", "C1=C[CH+]1")],
            temp_k: 298.15,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        });
        assert!(
            !az_cp.iter().any(|c| c.kind == "diels_alder"),
            "Azulene + C3H3+ MUST NOT trigger Diels-Alder!"
        );
        assert!(
            az_cp.iter().any(|c| c.kind == "electrophilic_aromatic_substitution"),
            "Azulene + C3H3+ should emit FMO-guided SEAr candidate, got {:?}",
            az_cp.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let roh_bbr3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("ipoh", "CC(C)O"), mk("bbr3", "BrB(Br)Br")],
            temp_k: 298.15,
            solvent: "toluene".to_string(),
            max_candidates: 8,
        });
        assert!(
            roh_bbr3.iter().any(|c| c.kind == "solvolysis_halide_elimination"),
            "2-propanol + BBr3 should trigger solvolysis HBr elimination, got {:?}",
            roh_bbr3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let buli_bbr3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("buli", "CCCC[Li]"), mk("bbr3", "BrB(Br)Br")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            buli_bbr3.iter().any(|c| c.kind == "main_group_substitution"),
            "n-BuLi + BBr3 should trigger main_group_substitution, got {:?}",
            buli_bbr3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );

        let nan3_pocl3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("nan3", "[Na+].[N-]=[N+]=[N-]"), mk("pocl3", "O=P(Cl)(Cl)Cl")],
            temp_k: 298.15,
            solvent: "acetonitrile".to_string(),
            max_candidates: 8,
        });
        let p_sub = nan3_pocl3.iter().find(|c| c.kind == "main_group_substitution");
        assert!(
            p_sub.is_some(),
            "NaN3 + POCl3 in MeCN should trigger main_group_substitution, got {:?}",
            nan3_pocl3.iter().map(|c| &c.kind).collect::<Vec<_>>()
        );
        assert!(p_sub.and_then(|c| c.delta_g_dagger_kj_mol).unwrap_or(999.0) < 80.0);
        assert!(p_sub.and_then(|c| c.hazard_warning.as_ref()).is_some());
    }

    #[test]
    fn test_negative_controls_no_false_positives() {
        let r1 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("p1", "CCC"), mk("p2", "CCCC")],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(r1.is_empty(), "Alkane + Alkane should produce 0 candidates");

        let r2 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("bz", "c1ccccc1"), mk("acoh", "CC(=O)O")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(r2.is_empty(), "Benzene + AcOH should produce 0 candidates");

        let r3 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("tbu_br", "CC(C)(C)Br"), mk("cn", "[C-]#N")],
            temp_k: 298.15,
            solvent: "dmso".to_string(),
            max_candidates: 8,
        });
        assert!(
            !r3.iter().any(|c| c.kind == "sn2_substitution"),
            "Tertiary halide must block SN2"
        );

        let r4 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("amide", "CC(=O)N"), mk("acoh", "CC(=O)O")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            !r4.iter().any(|c| c.kind == "proton_transfer"),
            "Conjugated amide N must not undergo false-positive proton transfer"
        );
    }

    #[test]
    fn test_general_redox_hydride_oxidant_dibal_no2_and_peroxide() {
        // DIBAL-H + NO2• (explicit open-shell nitrogen dioxide radical, formula NO2) -> (i-Bu)2Al-OH + NO•
        let dibal = mk("dibal", "CC(C)C[AlH]CC(C)C");
        let mut no2 = parse_smiles("[O-][N+](=O)", "no2").expect("valid no2");
        for a in &mut no2.atoms {
            a.implicit_h = 0;
            if a.atomic_num == 7 {
                a.radical_electrons = 1;
            }
        }
        refresh_l1_overlays(&mut no2);
        let cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![dibal, no2],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            cands.iter().any(|c| {
                c.kind == "redox_hydride_oxidant"
                    && c.product_formulas.contains(&"NO".to_string())
                    && c.product_formulas.contains(&"C8H19AlO".to_string())
                    && c.delta_g_kj_mol.unwrap_or(0.0) < -100.0
            }),
            "DIBAL-H + NO2 should yield irreversible redox_hydride_oxidant (R2Al-OH + NO), got {:?}",
            cands.iter().map(|c| (&c.kind, &c.product_formulas, c.delta_g_kj_mol)).collect::<Vec<_>>()
        );

        // BH3 + H2O2 -> H2B-OH + H2O (peroxide cleavage)
        let bh3 = mk("bh3", "B");
        let h2o2 = mk("h2o2", "OO");
        let c2 = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![bh3, h2o2],
            temp_k: 298.15,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            c2.iter().any(|c| c.kind == "redox_hydride_oxidant" && c.product_graphs.len() == 2),
            "BH3 + H2O2 should yield redox_hydride_oxidant peroxide cleavage"
        );
    }

    #[test]
    fn v151_ag_epoxidation_hydration_carbonate_and_kmno4_hcl() {
        let mk = |id: &str, smi: &str| {
            let mut g = parse_smiles(smi, id).expect("valid smiles");
            g.id = id.to_string();
            refresh_l1_overlays(&mut g);
            g
        };

        // 1. 2 C2H4 + O2 ->[Ag] 2 C2H4O
        let epox_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("c2h4", "C=C"), mk("o2", "O=O"), mk("ag", "[Ag]")],
            temp_k: 520.0,
            solvent: "neat".to_string(),
            max_candidates: 8,
        });
        assert!(
            epox_cands.iter().any(|c| c.kind == "catalytic_epoxidation" && c.product_formulas.iter().any(|f| f == "C2H4O")),
            "Expected Ag-catalyzed ethylene epoxidation C2H4O, got {:?}",
            epox_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 2. C2H4 + H2O (550 K) -> C2H6O
        let hyd_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("c2h4", "C=C"), mk("h2o", "O")],
            temp_k: 550.0,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            hyd_cands.iter().any(|c| c.kind == "alkene_hydration" && c.product_formulas.iter().any(|f| f == "C2H6O")),
            "Expected ethylene hydration C2H6O, got {:?}",
            hyd_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 3. AcOH + CaCO3 -> CO2 + H2O
        let carb_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("acoh", "CC(=O)O"), mk("caco3", "[Ca+2].[O-]C(=O)[O-]")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            carb_cands.iter().any(|c| c.product_formulas.iter().any(|f| f == "CO2")),
            "Expected CO2 from AcOH + CaCO3, got {:?}",
            carb_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );

        // 4. KMnO4 + HCl -> Cl2 + MnCl2 + KCl + H2O
        let kmno4_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("kmno4", "[K+].[O-][Mn](=O)(=O)=O"), mk("hcl", "Cl")],
            temp_k: 298.15,
            solvent: "water".to_string(),
            max_candidates: 8,
        });
        assert!(
            kmno4_cands.iter().any(|c| c.product_formulas.iter().any(|f| f == "Cl2") && c.product_formulas.iter().any(|f| f == "Cl2Mn")),
            "Expected Cl2 + Cl2Mn from KMnO4 + HCl, got {:?}",
            kmno4_cands.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_wave3_general_organic_operators_and_conservation() {
        let mk = |id: &str, smi: &str| {
            crate::smiles::parse_smiles(smi, id)
                .unwrap_or_else(|e| panic!("parse failed for {smi}: {e}"))
        };

        // 1. Sulfonylation: TsCl + aniline -> sulfonamide + HCl
        let sulf = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("tscl", "Cc1ccc(S(=O)(=O)Cl)cc1"), mk("an", "Nc1ccccc1")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 12,
        });
        assert!(sulf.iter().any(|c| c.kind == "sulfonylation"), "Expected sulfonylation, got {:?}", sulf.iter().map(|c| &c.kind).collect::<Vec<_>>());

        // 2. Thionyl chloride: benzoic acid + SOCl2 -> benzoyl chloride + SO2 + HCl
        let socl = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("bza", "O=C(O)c1ccccc1"), mk("socl2", "O=S(Cl)Cl")],
            temp_k: 340.0,
            solvent: "dcm".to_string(),
            max_candidates: 12,
        });
        assert!(socl.iter().any(|c| c.kind == "thionyl_chlorination" && c.product_formulas.iter().any(|f| f == "O2S")), "Expected thionyl_chlorination, got {:?}", socl.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>());

        // 3. Epoxide ring opening: propylene oxide + amine -> beta-amino alcohol
        let epox = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("po", "CC1CO1"), mk("am", "CN")],
            temp_k: 298.15,
            solvent: "etoh".to_string(),
            max_candidates: 12,
        });
        assert!(epox.iter().any(|c| c.kind == "epoxide_ring_opening"), "Expected epoxide_ring_opening, got {:?}", epox.iter().map(|c| &c.kind).collect::<Vec<_>>());

        // 4. Isocyanate addition: MeNCO + thiol -> thiocarbamate
        let iso = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("menco", "CN=C=O"), mk("thiol", "CCS")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 12,
        });
        assert!(iso.iter().any(|c| c.kind == "isocyanate_addition"), "Expected isocyanate_addition, got {:?}", iso.iter().map(|c| &c.kind).collect::<Vec<_>>());

        // 5. Ester saponification: methyl acetate + OH- -> acetate + methanol
        let sap = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("est", "CC(=O)OC"), mk("oh", "[OH-]")],
            temp_k: 320.0,
            solvent: "water".to_string(),
            max_candidates: 12,
        });
        assert!(sap.iter().any(|c| c.kind == "ester_saponification"), "Expected ester_saponification, got {:?}", sap.iter().map(|c| &c.kind).collect::<Vec<_>>());

        // 6. Acid-catalyzed Boc deprotection: Boc-aniline + HCl -> aniline + CO2 + isobutylene
        let boc = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("boc", "CC(C)(C)OC(=O)Nc1ccccc1"), mk("hcl", "Cl")],
            temp_k: 298.15,
            solvent: "dcm".to_string(),
            max_candidates: 12,
        });
        assert!(boc.iter().any(|c| c.kind == "deprotection" && c.product_formulas.iter().any(|f| f == "CO2")), "Expected Boc deprotection, got {:?}", boc.iter().map(|c| (&c.kind, &c.product_formulas)).collect::<Vec<_>>());

        // 7. Bare [H-] and [C-]#N strict element+charge conservation
        let bzald = mk("ba", "O=Cc1ccccc1");
        let h_m = mk("hm", "[H-]");
        let red_p = crate::reaction_pipeline::build_complex_hydride_reduction_products(&bzald, &h_m, "benzaldehyde", "[H-]").expect("bare H- reduction");
        let red_gs: Vec<_> = red_p.iter().filter_map(|p| p.graph.clone()).collect();
        assert!(crate::graph_rxn::check_element_and_charge_conservation(&[&bzald, &h_m], &red_gs), "bare [H-] reduction must conserve atoms and charge");

        let cn_m = mk("cn", "[C-]#N");
        let cn_p = crate::reaction_pipeline::build_carbonyl_addition_products(&bzald, &cn_m, "benzaldehyde", "CN-").expect("bare CN- cyanohydrin");
        let cn_gs: Vec<_> = cn_p.iter().filter_map(|p| p.graph.clone()).collect();
        assert!(crate::graph_rxn::check_element_and_charge_conservation(&[&bzald, &cn_m], &cn_gs), "bare [C-]#N addition must conserve atoms and charge");

        // 8. Nitro reduction: nitrobenzene + H2 + Pd -> aniline + 2 H2O
        let nr = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("nb", "O=[N+]([O-])c1ccccc1"), mk("h2", "[H][H]"), mk("pd", "[Pd]")],
            temp_k: 298.15,
            solvent: "etoh".to_string(),
            max_candidates: 12,
        });
        assert!(nr.iter().any(|c| c.kind == "nitro_reduction"), "Expected nitro_reduction, got {:?}", nr.iter().map(|c| &c.kind).collect::<Vec<_>>());

        // 9. Covalent ranking beats spectator proton transfer in multi-reagent pool (EtBr + amine + K2CO3)
        let rank_cands = generate_generic_graph_reactions(&GraphRxnRequest {
            reactants: vec![mk("etbr", "CCBr"), mk("am", "NCC"), mk("co3", "O=C([O-])[O-]")],
            temp_k: 310.0,
            solvent: "dmf".to_string(),
            max_candidates: 12,
        });
        assert!(rank_cands.first().map(|c| c.kind.as_str()) == Some("base_promoted_alkylation") || rank_cands.first().map(|c| c.kind.as_str()) == Some("sn2_substitution"),
            "Expected covalent alkylation/SN2 to outrank spectator acid-base, got {:?}", rank_cands.iter().map(|c| (&c.kind, c.delta_g_kj_mol)).collect::<Vec<_>>());
    }
