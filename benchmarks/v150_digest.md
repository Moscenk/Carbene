# Carbene v1.5.0 Frozen OOD Benchmark Digest

- Timestamp: `2027-01-01T07:33:14.382Z`
- Version: `v1.6.5` (`b989d7c`)
- Overall: **99.2%** (128/129)
- **dev**: **100%** (65/65)
- **frozen-ood**: **98.4%** (63/64)
- Organic FPR: `0` | Organic OOD: `92.9%`
- PhysChem MAE: `MpMAE=39.6°C`, `BpMAE=17.5°C` (32 NIST compounds)
- pKa MAE: `0.19` (18 IUPAC refs)
- Calibration (5-bin ECE): **`0.1217`** (40 reaction checks)

## Failures (1)

- [frozen-ood] **organic / OOD: Benzaldehyde + NH3 -> add/cond**: expected `condensation_elimination|nucleophilic_addition`, got `none`