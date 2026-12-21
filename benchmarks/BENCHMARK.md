# Carbene v0.9.13 Public Benchmark Report

- **Generated**: 2026-12-21T08:25:38.595Z
- **Node**: v22.24.0 (win32 x64)
- **Command**: `pnpm bench`

## 1. Chemistry Kernel & Mechanism Regression Suite
| Metric | Value |
| --- | --- |
| Total Regression Suites | 139 |
| Passed | 139 |
| Failed | 0 |
| Wall Time | 46.41 s |
| WCAG Contrast Gate | PASS (included in `scripts/run-tests.mjs`) |

## 2. Stage 1 + Stage 2 Red-Team Adversarial Audit (64 Cases)
- **Dataset**: 64 real-world adversarial organic/inorganic/photochemical/solvent-conflict cases
- **Result**: `ChemFail = 0 | UIFail = 0 | ExpectFail = 0` (verified with local ReactionT5v2 ONNX + GFN2-xTB thermo gate)

## 3. Macro Lab 10-Scenario & Headless Visual Audit
- **Kernel Scenarios (Test #139)**: 10/10 passed (`KClO3+MnO2` dry tube, `PhH+Br2/FeBr3` decolorization, `AgNO3+NaCl` ppt, `HCl+NaOH` pH jump, `H2O2+MnO2` cat conservation, blocked `PhH+Br2`, `Tf2O+DMF` solvent conflict runaway, `Allicin+LiOH/DMF` heterogeneous suspension, `Cl2+CH4` 365 nm photoreactor, `N2+3H2` 200 atm autoclave).
- **Headless Edge Visual & Interactive Audit**: 5/5 checks passed | 5 PNG screenshots captured | consoleErrors=0 | pageErrors=0
