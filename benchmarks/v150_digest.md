# Carbene v1.5.0 Frozen OOD Benchmark Digest

- Timestamp: `2026-12-29T13:41:33.630Z`
- Version: `v1.5.2` (`d700a8e`)
- Overall: **95.3%** (123/129)
- **dev**: **96.9%** (63/65)
- **frozen-ood**: **93.8%** (60/64)
- Organic FPR: `0` | Organic OOD: `85.7%`
- PhysChem MAE: `MpMAE=40°C`, `BpMAE=17.5°C` (32 NIST compounds)
- pKa MAE: `0.26` (18 IUPAC refs)
- Calibration (5-bin ECE): **`0.0198`** (40 reaction checks)

## Failures (6)

- [dev] **organic / AcOH + EtOH -> Fischer ester**: expected `fischer_esterification|condensation_elimination`, got `none`
- [frozen-ood] **organic / OOD: n-PrCl + I- -> SN2 Finkelstein**: expected `sn2_substitution`, got `none`
- [frozen-ood] **organic / OOD: Benzoic acid + MeOH -> ester**: expected `fischer_esterification|condensation_elimination`, got `none`
- [frozen-ood] **inorganic / OOD: Et3N + HCl -> proton transfer**: expected `matched_predicate`, got ``
- [dev] **pka / pKa: TFA**: expected `0.23±1.2`, got `1.61`
- [frozen-ood] **quantum_adcr / OOD: Condition map 5x5 grid valid**: expected `true`, got `false`