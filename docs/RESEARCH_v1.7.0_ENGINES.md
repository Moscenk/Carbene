# Carbene v1.7.0 Open-Source Compute Engine Research & Roadmap

> Status: Planning document prepared during v1.6.2 architectural inversion (`Rust > TS`, `0` production `.unwrap()`).
> All future engine integrations MUST preserve Carbene's single-source-of-truth Rust kernel (`crates/chem-core`), dual-license compliance (AGPL-3.0 + Commercial CLA), and zero-interception safety warning policy.

---

## 1. Evaluation Matrix of Candidate Open-Source Engines

| Engine | Primary Capability | Upstream License | Dual-License / Distribution Notes | Integration Mode | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **xTB / GFN2-xTB** (already integrated) | Semi-empirical geometry, thermochemistry, ALPB solvation, Fukui, frequencies | LGPL-3.0-or-later | External sidecar binary (dynamically replaceable) | Existing `sidecar_xtb.rs` | Baseline |
| **TBLite** | Embeddable library interface to GFN1/GFN2-xTB & IPEA-xTB | LGPL-3.0-or-later | Shared library / external process wrapper; check C-API ABI stability on Windows | Sidecar or dynamic lib | High |
| **xTB-python / CREST** | Conformational rotamer-ensemble sampling & non-covalent complex search | GPL-3.0 / LGPL-3.0 | **External user-installed optional plugin only** (GPL prevents bundling inside commercial distribution) | Optional subprocess adapter | Medium |
| **OpenBabel** (already optional) | Format conversion, force-field pre-opt (`MMFF94`/`UFF`) | GPL-2.0 | Optional external subprocess only | Existing `sidecar_obabel.rs` | Baseline |
| **RDKit (C++ / MinimalLib WASM)** | 2D coords, fingerprints, stereochemistry cross-check, MMFF94s | BSD-3-Clause | Commercial-friendly; ~6 MB WASM payload if used on Web | Optional Web/bench oracle | Medium |
| **PySCF** | Ab initio HF / DFT / MP2 / CCSD(T) single-point, TS, frequencies | Apache-2.0 | Commercial-friendly; heavy Python/OpenBLAS runtime → user-supplied Python env | Optional external worker | High |
| **Psi4 / ORCA** | High-accuracy DFT / DLPNO-CCSD(T) / NEB / IRC validation | LGPL-3.0 (Psi4) / Free academic (ORCA) | Never redistribute ORCA; generate clean `.inp` decks + parse output | Input generator + output parser | Medium |
| **RxnMapper / LocalRetro / GraphEdit** | ML reaction prediction, atom mapping, retrosynthesis ranking | MIT / Apache-2.0 | Check model weight licenses individually before bundling | ONNX sidecar / WebGPU ONNX | High |
| **CoolProp / Thermo** | Fluid equations of state, vapor pressure, mixture VLE | MIT | Commercial-friendly; lightweight C/Rust-friendly tables | Pure-Rust port or sidecar | Low |

---

## 2. Recommended v1.7.0 Engineering Tracks

### Track A — Unified Ab Initio Escalation (`PySCF` / `ORCA` / `Psi4`)
- Add a clean **Tier 3 Escalation Adapter** when `L1` (pure Rust `chem-core`) and `L2` (`GFN2-xTB`) disagree by `|ΔΔG| > 20 kJ/mol` or `|ΔΔG‡| < 2σ`.
- Automatically export verified geometry, charge, multiplicity, and ALPB/SMD solvent tags to `.inp` / `.py`, run optionally if the user configured a local engine, and parse back energies, imaginary frequencies, and Mulliken/NBO charges.

### Track B — Pure-Rust Kernel Depth (Zero External Dependencies)
- Finish migrating remaining high-LOC TypeScript orchestration files (`propertyReactivityEngine.ts`, `universalReactionSandbox.ts`, `productGraphRewriter.ts`, `inorganicGeneralRules.ts`, `stage2Verification.ts`) into modular Rust operators under `crates/chem-core/src/graph_rxn/` and `crates/chem-core/src/reaction_pipeline/`.
- Strengthen multi-reactant (`k >= 3`) equilibrium/speciation coupling using exact integer stoichiometry linear-space checks and dynamic limiting-reagent competition in `mixture.rs` and `gem/`.
- Expand **experimental reference tables** (standard electrode potentials $E^\circ$, $pK_a$ across DMSO/MeCN/H₂O, $K_{sp}$, GHS hazard codes, DSC/TGA melting & decomposition temperatures) as auditable, provenance-tagged JSON datasets rather than hardcoded code branches.

### Track C — Fast Conformational & Polymer Physics
- Upgrade `conformer_3d.rs` with macrocycle E/Z-enforced distance geometry + ring-puckering awareness (preventing non-planar [18]-annulene artifacts) and explicit oligomer periodic boundary relaxation for polymers.
- Add automated differential fuzzing comparing `chem-core` 3D conformers & L1 energies against optional RDKit/xTB oracles inside CI/nightly benchmarks.

### Track D — Web/Mobile Parity & Performance
- Move heavy WASM operations (`enumerate_constitutional_isomers_batch`, `expand_polymer_to_oligomer`, `analyze_delocalized_pi_core`, `generate_3d_conformers`) completely off the main thread via `chemCore.worker.ts`.
- Keep first-paint Web bundle lean by lazy-loading `vendor-3dmol`, `vendor-openchemlib`, `chem-knowledge-data`, and `onnxruntime-web`.

---

## 3. Compliance Checklist Before Merging External Engines
1. Verify SPDX license compatibility with both **AGPL-3.0** and **Commercial Dual License**.
2. Never statically link GPL libraries into `chem-core` or `src-tauri`.
3. Never commit model weights with NC/SA restrictions into the primary repository.
4. Keep every engine replaceable via clean IPC/JSON DTOs audited by `scripts/audit-ipc-contracts.mjs`.
