//! Thin desktop SQLite adapter delegating all inorganic equilibrium math to `chem_core::gem`.
//! Single source of truth: both Desktop (SQLite-backed) and Web/WASM (builtin) execute the exact
//! same pure-Rust solver in `crates/chem-core/src/gem/equilibrium.rs`.

use std::path::Path;

use rusqlite::Connection;
use tauri::AppHandle;

pub use chem_core::gem::{
    canonical_hill_formula, eval_nasa9_thermo, parse_formula_elements, solve_gem_lp_simplex,
    BuiltinInorganicProvider, InorganicDataProvider, InorganicEquilibriumRequest,
    InorganicEquilibriumResult, InorganicProductOutput, InorganicReactantInput,
    InorganicSubReaction, InorganicSweepPoint, InorganicSweepRequest, InorganicSweepResult,
    InorganicSweepSpeciesPoint, Nasa9SpeciesRow,
};

struct SqliteInorganicProvider<'a>(Option<&'a Connection>);

impl<'a> InorganicDataProvider for SqliteInorganicProvider<'a> {
    fn has_nasa9_db(&self) -> bool {
        self.0.is_some()
    }

    fn query_nasa9_species(&self) -> Result<Vec<Nasa9SpeciesRow>, String> {
        let Some(c) = self.0 else {
            return Ok(Vec::new());
        };
        let mut stmt = c
            .prepare(
                "SELECT cea_name, formula_ascii, phase, hf_298_kj, s_298_j, t_min_k, t_max_k, nasa9_json
                 FROM thermo_inorganic",
            )
            .map_err(|e| format!("读取 thermo_inorganic 失败: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Nasa9SpeciesRow {
                    cea_name: r.get::<_, String>(0)?,
                    formula_ascii: r.get::<_, String>(1)?,
                    phase: r.get::<_, String>(2)?,
                    hf_298_kj: r.get::<_, Option<f64>>(3)?,
                    s_298_j: r.get::<_, Option<f64>>(4)?,
                    t_min_k: r.get::<_, Option<f64>>(5)?,
                    t_max_k: r.get::<_, Option<f64>>(6)?,
                    nasa9_json: r.get::<_, String>(7)?,
                })
            })
            .map_err(|e| format!("扫描 thermo_inorganic 失败: {e}"))?;
        Ok(rows.flatten().collect())
    }

    fn query_metal_e0(&self, metal: &str) -> Option<(f64, u8)> {
        let c = self.0?;
        c.query_row(
            "SELECT e0_v, n_electrons FROM electrochemistry_e0
             WHERE reductant = ?1 ORDER BY e0_v ASC LIMIT 1",
            [metal],
            |r| Ok((r.get::<_, f64>(0)?, r.get::<_, u8>(1)?)),
        )
        .ok()
    }

    fn query_ksp(&self, salt_hill: &str) -> Option<(f64, String)> {
        let c = self.0?;
        c.query_row(
            "SELECT pksp, name_zh FROM solubility_ksp WHERE formula_ascii = ?1 LIMIT 1",
            [salt_hill],
            |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?)),
        )
        .ok()
    }

    fn query_substance_meta(&self, hill: &str) -> Option<(String, String, String)> {
        let c = self.0?;
        let mut stmt = c
            .prepare(
                "SELECT name_zh, smiles, formula FROM substances
                 WHERE formula = ?1 ORDER BY tier ASC LIMIT 1",
            )
            .ok()?;
        stmt.query_row([hill], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .ok()
    }
}

pub fn solve_equilibrium_with_conn(
    conn: Option<&Connection>,
    req: &InorganicEquilibriumRequest,
) -> Result<InorganicEquilibriumResult, String> {
    chem_core::gem::solve_equilibrium_with_provider(&SqliteInorganicProvider(conn), req)
}

pub fn solve_inorganic_equilibrium_cmd_impl(
    app: &AppHandle,
    req: &InorganicEquilibriumRequest,
) -> Result<InorganicEquilibriumResult, String> {
    match crate::kb_sqlite::with_core_db_readonly(app, |conn| {
        solve_equilibrium_with_conn(Some(conn), req)
    }) {
        Ok(res) => Ok(res),
        Err(_) => solve_equilibrium_with_conn(None, req),
    }
}

pub fn sweep_inorganic_equilibrium_with_conn(
    conn: Option<&Connection>,
    req: &InorganicSweepRequest,
) -> Result<InorganicSweepResult, String> {
    chem_core::gem::sweep_inorganic_equilibrium_with_provider(&SqliteInorganicProvider(conn), req)
}

pub fn sweep_inorganic_equilibrium_app(
    app: &AppHandle,
    req: &InorganicSweepRequest,
) -> Result<InorganicSweepResult, String> {
    match crate::kb_sqlite::with_core_db_readonly(app, |conn| {
        sweep_inorganic_equilibrium_with_conn(Some(conn), req)
    }) {
        Ok(res) => Ok(res),
        Err(_) => sweep_inorganic_equilibrium_with_conn(None, req),
    }
}

pub fn solve_equilibrium_at_path(
    db_path: &Path,
    req: &InorganicEquilibriumRequest,
) -> Result<InorganicEquilibriumResult, String> {
    if db_path.exists() {
        crate::kb_sqlite::with_db_at_path_readonly(db_path, |conn| {
            solve_equilibrium_with_conn(Some(conn), req)
        })
    } else {
        solve_equilibrium_with_conn(None, req)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn parses_parenthesized_and_subscript_formulas() {
        let m = parse_formula_elements("Ca(OH)₂").unwrap();
        assert_eq!(m["Ca"], 1.0);
        assert_eq!(m["O"], 2.0);
        assert_eq!(m["H"], 2.0);
        assert!(parse_formula_elements("e-").is_none());
        assert!(parse_formula_elements("Fe+").is_none());
    }

    #[test]
    fn simplex_gem_pure_memory_test() {
        // 最小化 G = (-1396)*n_CaCO3 + (-717)*n_CaO + (-684)*n_CO2 s.t. Ca=1, C=1, O=3
        // (-717 - 684 = -1401 < -1396) => 应选择 CaO + CO2
        let a = vec![
            vec![1.0, 1.0, 0.0], // Ca
            vec![1.0, 0.0, 1.0], // C
            vec![3.0, 1.0, 2.0], // O
        ];
        let b = vec![1.0, 1.0, 3.0];
        let c = vec![-1396.0, -717.0, -684.0];
        let x = solve_gem_lp_simplex(&a, &b, &c).expect("feasible LP");
        assert!(x[0].abs() < 1e-6);
        assert!((x[1] - 1.0).abs() < 1e-6);
        assert!((x[2] - 1.0).abs() < 1e-6);
    }

    #[test]
    fn aqueous_redox_and_ksp_work_without_db() {
        let req_redox = InorganicEquilibriumRequest {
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
            temp_k: 298.15,
            solvent: "water".into(),
            pressure_bar: None,
        };
        let res = solve_equilibrium_with_conn(None, &req_redox).unwrap();
        assert!(res.reacted);
        assert_eq!(res.mode, "aqueous_equilibrium");
        assert!(res.delta_g_kj < -100.0);
        assert!(res.products.iter().any(|p| p.formula == "Cu"));

        let req_ksp = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "AgNO3".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "硝酸银".into(),
                    ..Default::default()
                },
                InorganicReactantInput {
                    formula: "NaCl".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "氯化钠".into(),
                    ..Default::default()
                },
            ],
            temp_k: 298.15,
            solvent: "water".into(),
            pressure_bar: None,
        };
        let ksp_res = solve_equilibrium_with_conn(None, &req_ksp).unwrap();
        assert!(ksp_res.reacted);
        assert!(ksp_res.products.iter().any(|p| p.formula == "AgCl"));

        let req_scn = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "H2SO4".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "浓硫酸".into(),
                    ..Default::default()
                },
                InorganicReactantInput {
                    formula: "KSCN".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "硫氰酸钾".into(),
                    ..Default::default()
                },
            ],
            temp_k: 298.15,
            solvent: "water".into(),
            pressure_bar: None,
        };
        let scn_res = solve_equilibrium_with_conn(None, &req_scn).unwrap();
        assert!(scn_res.reacted);
        assert!(scn_res.products.iter().any(|p| p.formula == "CHNS"));
        assert!(scn_res.products.iter().any(|p| p.formula == "HKO4S"));
    }

    #[test]
    fn real_nasa9_caco3_and_nh4cl_if_db_present() {
        let db = PathBuf::from(r"D:\Carbene\data\kb\carbene_core.sqlite");
        if !db.exists() {
            return;
        }
        // CaCO3 at 298 K should be stable
        let req_low = InorganicEquilibriumRequest {
            reactants: vec![InorganicReactantInput {
                formula: "CaCO3".into(),
                smiles: String::new(),
                moles: 1.0,
                title: "碳酸钙".into(),
                ..Default::default()
            }],
            temp_k: 298.15,
            solvent: "neat".into(),
            pressure_bar: None,
        };
        let res_low = solve_equilibrium_at_path(&db, &req_low).unwrap();
        assert!(!res_low.reacted, "CaCO3 should not decompose at 298 K");

        // CaCO3 at 1200 K should decompose to CaO + CO2
        let req_high = InorganicEquilibriumRequest {
            temp_k: 1200.0,
            ..req_low
        };
        let res_high = solve_equilibrium_at_path(&db, &req_high).unwrap();
        assert!(res_high.reacted, "CaCO3 must decompose at 1200 K");
        assert!(res_high.products.iter().any(|p| p.formula == "CaO"));
        assert!(res_high.products.iter().any(|p| p.formula == "CO2"));
        assert!(res_high.delta_g_kj < 0.0);

        // NH4Cl at 650 K should decompose exergonically releasing HCl
        let req_nh4cl = InorganicEquilibriumRequest {
            reactants: vec![InorganicReactantInput {
                formula: "NH4Cl".into(),
                smiles: String::new(),
                moles: 1.0,
                title: "氯化铵".into(),
                ..Default::default()
            }],
            temp_k: 650.0,
            solvent: "neat".into(),
            pressure_bar: None,
        };
        let res_nh4cl = solve_equilibrium_at_path(&db, &req_nh4cl).unwrap();
        assert!(res_nh4cl.reacted, "NH4Cl should decompose at 650 K");
        assert!(res_nh4cl.products.iter().any(|p| p.formula == "ClH"));
        assert!(res_nh4cl.delta_g_kj < 0.0);

        // CuO + H2 at 500 K should reduce cleanly to Cu(s) + H2O(g)
        let req_cuo = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "CuO".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "氧化铜".into(),
                    ..Default::default()
                },
                InorganicReactantInput {
                    formula: "H2".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "氢气".into(),
                    ..Default::default()
                },
            ],
            temp_k: 500.0,
            solvent: "neat".into(),
            pressure_bar: None,
        };
        let res_cuo = solve_equilibrium_at_path(&db, &req_cuo).unwrap();
        assert!(res_cuo.reacted, "CuO + H2 must react at 500 K");
        assert!(res_cuo.products.iter().any(|p| p.formula == "Cu"));
        assert!(res_cuo.products.iter().any(|p| p.formula == "H2O"));
        assert!(res_cuo.delta_g_kj < 0.0);

        // P4S3 + 足量浓硝酸：验证自动过量计量缩放、P4S3 基线存在与浓硝酸产物（H3PO4 + H2SO4 + NO2 + H2O）
        let req_p4s3 = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput {
                    formula: "P4S3".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "三硫化四磷".into(),
                    is_excess: true,
                },
                InorganicReactantInput {
                    formula: "HNO3".into(),
                    smiles: String::new(),
                    moles: 1.0,
                    title: "浓硝酸".into(),
                    is_excess: true,
                },
            ],
            temp_k: 298.15,
            solvent: "neat".into(),
            pressure_bar: Some(1.0),
        };
        let res_p4s3 = solve_equilibrium_at_path(&db, &req_p4s3).unwrap();
        eprintln!("P4S3 + conc HNO3 => eq: {} | dG: {} | summary: {}", res_p4s3.equation_text, res_p4s3.delta_g_kj, res_p4s3.summary_zh);
        assert!(res_p4s3.reacted, "P4S3 + conc HNO3 must react");
        assert!(res_p4s3.delta_g_kj < -1000.0, "P4S3 + conc HNO3 must have valid strong negative dG, got {}", res_p4s3.delta_g_kj);
        assert!(!res_p4s3.summary_zh.contains("缺失"), "P4S3 baseline must not be missing: {}", res_p4s3.summary_zh);
        assert!(res_p4s3.products.iter().any(|p| p.formula == "H3O4P"), "Expected H3PO4, got {:?}", res_p4s3.products);
        assert!(res_p4s3.products.iter().any(|p| p.formula == "H2O4S"), "Expected H2SO4, got {:?}", res_p4s3.products);
        assert!(res_p4s3.products.iter().any(|p| p.formula == "NO2"), "Expected NO2, got {:?}", res_p4s3.products);
        assert!(!res_p4s3.products.iter().any(|p| p.formula == "O10P4" || p.formula == "H2S" || p.formula == "N2"), "Forbidden products leaked: {:?}", res_p4s3.products);

        // NH3 + HNO3 -> NH4NO3 (不坍缩为 N2/HN3/N2O3)
        let req_nh4no3 = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput { formula: "NH3".into(), title: "氨气".into(), moles: 1.0, is_excess: true, ..Default::default() },
                InorganicReactantInput { formula: "HNO3".into(), title: "硝酸".into(), moles: 1.0, is_excess: true, ..Default::default() },
            ],
            temp_k: 298.15,
            solvent: "water".into(),
            pressure_bar: Some(1.0),
        };
        let res_nh4no3 = solve_equilibrium_at_path(&db, &req_nh4no3).unwrap();
        assert!(res_nh4no3.reacted && res_nh4no3.products.iter().any(|p| p.formula == "H4N2O3"), "Expected NH4NO3, got {:?}", res_nh4no3.products);

        // Fe + 足量 Cl2 -> FeCl3
        let req_fecl3 = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput { formula: "Fe".into(), title: "铁".into(), moles: 1.0, is_excess: false, ..Default::default() },
                InorganicReactantInput { formula: "Cl2".into(), title: "氯气".into(), moles: 1.0, is_excess: true, ..Default::default() },
            ],
            temp_k: 298.15,
            solvent: "neat".into(),
            pressure_bar: Some(1.0),
        };
        let res_fecl3 = solve_equilibrium_at_path(&db, &req_fecl3).unwrap();
        assert!(res_fecl3.reacted && res_fecl3.products.iter().any(|p| p.formula == "Cl3Fe"), "Expected FeCl3, got {:?}", res_fecl3.products);

        // H2S + AgNO3 -> Ag2S↓ + HNO3 (Mode B Ksp 沉淀)
        let req_ag2s = InorganicEquilibriumRequest {
            reactants: vec![
                InorganicReactantInput { formula: "H2S".into(), title: "硫化氢".into(), moles: 1.0, is_excess: true, ..Default::default() },
                InorganicReactantInput { formula: "AgNO3".into(), title: "硝酸银".into(), moles: 1.0, is_excess: true, ..Default::default() },
            ],
            temp_k: 298.15,
            solvent: "water".into(),
            pressure_bar: Some(1.0),
        };
        let res_ag2s = solve_equilibrium_at_path(&db, &req_ag2s).unwrap();
        assert!(res_ag2s.reacted && res_ag2s.products.iter().any(|p| p.formula == "Ag2S"), "Expected Ag2S, got {:?}", res_ag2s.products);
    }

    #[test]
    fn sweep_inorganic_equilibrium_works_offline_and_with_db() {
        // 离线水相体系无数据库时也应正常返回多点扫描结果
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
        let aq_sweep = sweep_inorganic_equilibrium_with_conn(None, &req_aq).unwrap();
        assert_eq!(aq_sweep.points.len(), 5);
        assert!(aq_sweep.points.iter().all(|p| p.reacted));

        // 有本地数据库时验证 CaCO3 热分解温度拐点与压力效应
        let db = PathBuf::from(r"D:\Carbene\data\kb\carbene_core.sqlite");
        if !db.exists() {
            return;
        }
        let req_caco3 = InorganicSweepRequest {
            reactants: vec![InorganicReactantInput {
                formula: "CaCO3".into(),
                smiles: String::new(),
                moles: 1.0,
                title: "碳酸钙".into(),
                ..Default::default()
            }],
            t_min_k: 600.0,
            t_max_k: 1400.0,
            steps: 9,
            pressure_bar: Some(1.0),
            solvent: "neat".into(),
        };
        let res_1atm = crate::kb_sqlite::with_db_at_path_readonly(&db, |conn| {
            sweep_inorganic_equilibrium_with_conn(Some(conn), &req_caco3)
        })
        .unwrap();
        assert_eq!(res_1atm.points.len(), 9);
        assert!(res_1atm.transition_temp_k.is_some());
        let tc = res_1atm.transition_temp_k.unwrap();
        assert!(tc > 900.0 && tc < 1300.0, "CaCO3 decomposition crossover should be ~1150 K, got {tc}");

        // 低压 (0.05 bar) 应使分解拐点明显下降（勒夏特列原理）
        let req_low_p = InorganicSweepRequest {
            pressure_bar: Some(0.05),
            ..req_caco3
        };
        let res_low_p = crate::kb_sqlite::with_db_at_path_readonly(&db, |conn| {
            sweep_inorganic_equilibrium_with_conn(Some(conn), &req_low_p)
        })
        .unwrap();
        if let Some(tc_low) = res_low_p.transition_temp_k {
            assert!(tc_low < tc, "Lower pressure must reduce CaCO3 decomposition temperature: {tc_low} vs {tc}");
        }
    }

    #[test]
    fn halogen_plus_azide_redox_returns_accurate_dg_and_valid_smiles() {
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
        let res = solve_equilibrium_with_conn(None, &req).unwrap();
        assert!(res.reacted, "Br2 + NaN3 must react");
        assert!(
            res.delta_g_kj < -800.0,
            "Br2 + 2 NaN3 -> 2 NaBr + 3 N2 must be strongly exergonic (≈ -885 kJ/mol), not +0.0, got {}",
            res.delta_g_kj
        );
        assert_eq!(res.products.len(), 2, "Expected NaBr and N2 without unreacted Br2 leak");
        assert!(
            res.products.iter().any(|p| p.display_formula == "NaBr" && p.smiles == "[Na+].[Br-]" && (p.moles - 2.0).abs() < 1e-3),
            "Expected 2 NaBr with [Na+].[Br-] SMILES, got {:?}",
            res.products
        );
        assert!(
            res.products.iter().any(|p| p.display_formula == "N2" && p.smiles == "N#N" && (p.moles - 3.0).abs() < 1e-3),
            "Expected 3 N2 with N#N SMILES, got {:?}",
            res.products
        );
        assert!(res.summary_zh.contains("BrN"), "Expected explosive BrN3 notice in summary");
    }
}

