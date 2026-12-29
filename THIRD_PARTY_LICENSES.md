# Third-Party Licenses

Carbene itself is dual-licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (see [COPYING](COPYING)) and a **Commercial / OEM / Enterprise License** (see [README.md](README.md) & [CLA.md](CLA.md)).
This document acknowledges the third-party components the project builds on, and the optional
external engines it can drive. Each component remains under its own license.

Carbene is distributed as **source code**. It does **not** bundle the optional external CLI engines
(`xtb`, `obabel`) inside this repository — those must be supplied separately by the user if desired.

---

## Bundled dependencies

These are resolved from the package registries at build time and are part of the shipped application.

### Desktop shell

| Component | Version | License | Project |
|---|---|---|---|
| Tauri | 2.x | MIT OR Apache-2.0 | <https://github.com/tauri-apps/tauri> |
| `@tauri-apps/api` | 2.13.0 | Apache-2.0 OR MIT | <https://github.com/tauri-apps/tauri> |
| `tauri-plugin-dialog` | 2.x | MIT OR Apache-2.0 | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-single-instance` | 2.x | MIT OR Apache-2.0 | <https://github.com/tauri-apps/plugins-workspace> |

Tauri is dual-licensed under MIT or Apache-2.0; Carbene elects the **MIT** option where a choice exists.

### Chemistry engines (L0 layer)

| Component | Version | License | Project |
|---|---|---|---|
| OpenChemLib-JS | 9.26.0 | BSD-3-Clause | <https://github.com/cheminfo/openchemlib-js> |
| 3Dmol.js | 2.5.5 | BSD-3-Clause | <https://github.com/3dmol/3Dmol.js> |

OpenChemLib-JS runs strictly inside a dedicated Web Worker and is used only for SMILES → 2D layout
and coarse 3D seed coordinates. 3Dmol.js renders conformers over WebGL.

### Frontend

| Component | Version | License | Project |
|---|---|---|---|
| React | 19.3.1 | MIT | <https://github.com/facebook/react> |
| React DOM | 19.3.1 | MIT | <https://github.com/facebook/react> |
| Zustand | 5.0.3 | MIT | <https://github.com/pmndrs/zustand> |
| `onnxruntime-web` | 1.31.1 | MIT | <https://github.com/microsoft/onnxruntime> |
| lucide-react | 0.469.0 | ISC | <https://github.com/lucide-icons/lucide> |

### Bundled Fonts

| Font Family | Version | License | Project |
|---|---|---|---|
| **Sarasa Gothic** (`Sarasa UI SC`, `Sarasa Mono SC`, subsetted WOFF2) | 1.0.44 | **SIL OFL 1.1** | <https://github.com/be5invis/Sarasa-Gothic> |

### Build toolchain (development only — not shipped)

| Component | Version | License | Project |
|---|---|---|---|
| Vite | 8.4.4 | MIT | <https://github.com/vitejs/vite> |
| TypeScript | 7.x | Apache-2.0 | <https://github.com/microsoft/TypeScript> |
| Tailwind CSS | 4.3.5 | MIT | <https://github.com/tailwindlabs/tailwindcss> |
| `lightningcss` (via Tailwind CSS v4) | 1.33.0 | **MPL-2.0** | <https://github.com/parcel-bundler/lightningcss> |

### Rust crates

The Rust dependency tree is declared in `Cargo.lock` and verified via `pnpm run audit:licenses` (full breakdown in [docs/LICENSE_COMPLIANCE_AUDIT.md](docs/LICENSE_COMPLIANCE_AUDIT.md)). Core crate licenses in use:

| Crate | License |
|---|---|
| `tauri`, `tauri-build`, `tauri-plugin-*` | MIT OR Apache-2.0 |
| `serde`, `serde_json`, `tokio`, `image`, `base64`, `futures-util` | MIT OR Apache-2.0 |
| `reqwest` | MIT OR Apache-2.0 |
| `rusqlite` (bundled SQLite) | MIT — SQLite itself is Public Domain |
| `arboard` | MIT OR Apache-2.0 |
| `thiserror` | MIT OR Apache-2.0 |
| `cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, `selectors` (transitive) | **MPL-2.0** (file-level weak copyleft; commercial-safe with attribution) |

---

## Offline Chemical Knowledge Base & Optional ML Weights

Carbene bundles license-clean curated Tier 0 entries (`CC0` / `Public Domain` / original `AGPL-3.0`) and optionally downloads/loads the **Tier 1 Core Offline Database (`carbene_core.sqlite` v2.0.0)** and **ReactionT5v2** inference weights from official releases:

| Dataset / Model | Purpose | License | Reference |
|---|---|---|---|
| **PubChemLite for Exposomics** (2026-05-29) | 557,468 Tier 1 compounds (`carbene_core.sqlite`) | **CC-BY-4.0** | <https://zenodo.org/records/20439729> |
| **NASA Glenn CEA** | 2,030 inorganic thermodynamic species (Δ<sub>f</sub>H°, S°, NASA-9) | **Apache-2.0** | <https://github.com/nasa/cea> |
| **Wikidata Chemistry & NCBI PubChem** | Multilingual chemical labels, CAS mappings, GHS summaries | **CC0-1.0 / Public Domain** | <https://www.wikidata.org/> |
| **ReactionT5v2-forward (INT8 ONNX)** | Optional offline forward reaction prediction (`192 MB`) | **Apache-2.0** | <https://huggingface.co/sagawa/ReactionT5v2-forward> |

---

## Optional external engines (NOT bundled)

Carbene runs completely offline with its built-in L0/L1 layers. `xtb` can be downloaded inside Engine Center directly from its official LGPL GitHub Releases; `OpenBabel` and `ORCA` must be supplied separately by the user.

| Engine | Purpose | License | Notes |
|---|---|---|---|
| `xtb` (GFN2-xTB) | L3 semi-empirical quantum chemistry: conformer optimization, partial charges, Fukui indices | **LGPL-3.0** | <https://github.com/grimme-lab/xtb> — distributed as a separate executable; Carbene invokes it as an external process, so no linking occurs |
| `OpenBabel` / `obabel` | Conversion of proprietary formats (`.cdx`, `.cif`, `.mol2`) | **GPL-2.0** | <https://github.com/openbabel/openbabel> — invoked only as a separate CLI process (mere aggregation); Carbene does not link against its libraries |

> **Important licensing note.** Both engines are copyleft, with `obabel` under GPL-2.0.
> Carbene invokes them exclusively as **separate external processes** over stdin/stdout file pipelines.
> They are not linked into, embedded in, or redistributed with Carbene.
> If you redistribute Carbene **together with** a copy of `obabel`, that combined distribution may be
> subject to GPL-2.0 obligations in addition to AGPL-3.0. Distributing Carbene alone (as this
> repository does) carries no such obligation.

---

## Optional AI backend (NOT bundled)

| Service | Purpose | License / Terms |
|---|---|---|
| Any OpenAI-compatible Chat Completions endpoint | AI chemistry co-pilot | Governed by the user's own provider terms |

Carbene ships **no** API key and **no** model weights. The user supplies their own endpoint URL and key
locally; requests are streamed directly from the user's machine to the user's chosen provider.

---

## Trademarks

All product names, logos, and brands referenced in this document are the property of their
respective owners and are used for identification purposes only.
