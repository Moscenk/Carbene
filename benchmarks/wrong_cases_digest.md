# Carbene v1.4.0 Benchmark Wrong-Case Digest

- Timestamp: `2026-12-28T15:04:30.121Z`
- Version: `v1.4.1` (`d754efc`)
- Mode: `full` | Seed: `140`
- Overall Accuracy: **97.8%** (90/92)

## Track Summary

| Track | Result | Detail |
| --- | --- | --- |
| Organic Rxn | 20/20 | FPR=0 |
| Inorganic | 12/12 | GEM / proton transfer / redox / ppt / Lewis |
| PhysChem 25 °C | 22/24 | MpMAE=41.1 °C, BpMAE=18.9 °C |
| pKa | 12/12 | MAE=0.28 |
| Grand Clar / Pi | 12/12 | TS ↔ Rust parity |
| Rust EHT & ODE | 12/12 | Orbitals + Grid + Stiff ODE |

## Clustered Wrong Cases (2)

### physchem :: phase_25c_mismatch (2)
- **Benzene**: expected `l (mp=5.5, bp=80.1)`, got `s (mp=65, bp=91)`
- **Aniline**: expected `l (mp=-6, bp=184.1)`, got `s (mp=65, bp=165)`
