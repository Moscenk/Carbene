# Carbene 依赖协议扫描与数据/模型解耦清单（v1.6.1）

> 生成方式：`node scripts/audit-licenses.mjs`（可随时复现，已接入 `pnpm run audit:licenses`）。
> 适用范围：社区开源版（`AGPL-3.0`）与商业双重许可（OEM / SDK / 企业合规）边界核查。

---

## 一、代码依赖协议扫描汇总

### 1. npm 前端与构建依赖（去重共 **90** 个包）
- **宽松协议（MIT / Apache-2.0 / BSD-3-Clause / ISC / Zlib / BlueOak-1.0.0）**：**88** 个，无强传染限制。
- **弱传染协议（MPL-2.0）**：**2** 个（均为 Tailwind CSS v4 构建期工具链依赖，不打入运行时产物）：
  - `lightningcss@1.33.0` (`MPL-2.0`)
  - `lightningcss-win32-x64-msvc@1.33.0` (`MPL-2.0`)
- **GPL / AGPL / CC-BY-NC / CC-BY-SA / UNLICENSED**：**0** 个 ✅

### 2. Cargo Rust 外部依赖（`Cargo.lock` 共 **562** 个外部 Crate）
- **已缓存并完成核验**：**422** 个（其余 140 个为非当前平台目标的条件依赖，如 macOS / Linux / Android 专属系统绑定 Crate，建议在 CI 多平台阶段配合 `cargo-deny` 补全全目标扫描）。
- **宽松协议（MIT / Apache-2.0 / BSD-2/3 / ISC / Zlib / Unlicense / 0BSD / BSL-1.0 / Unicode-3.0 / CDLA-Permissive-2.0 / CC0-1.0）**：**417** 个。
- **弱传染协议（MPL-2.0，文件级 Copyleft，允许商业静态/动态集成并保留源码修改声明）**：**5** 个间接依赖：
  - `cssparser@0.38.0` (`MPL-2.0`)
  - `cssparser-macros@0.7.1` (`MPL-2.0`)
  - `dtoa-short@0.3.5` (`MPL-2.0`)
  - `option-ext@0.2.0` (`MPL-2.0`)
  - `selectors@0.41.0` (`MPL-2.0`)
- **GPL / AGPL / LGPL / CC-BY-NC / CC-BY-SA**：**0** 个 ✅

> [!NOTE]
> `Cargo.toml` 核心计算层 `crates/chem-core` 为**零外部 GPL/LGPL/MPL 依赖纯 Rust 实现**，可独立作为干净的 OEM / SDK 计算内核封装发布。

---

## 二、数据、32 个本地模型与外部引擎解耦清单

为确保商业授权发行包不受 `CC BY-NC` / `CC BY-SA` / `GPL-2.0` 传染污染，所有非代码资产严格划分为两档：

### Tier A — 商业洁净核心包（Commercial-Clean Core，可随 OEM/SDK 与商业发行包内置）

| 资产 / 数据集 | 用途 | 协议 | 商业合规要求 |
| --- | --- | --- | --- |
| `crates/chem-core` + `src/` 前端 + `src/editor2d/` | Rust/WASM 引擎与 2D/3D 编辑器 | 自有版权（AGPL-3.0 / Commercial） | 外部 PR 合入前须签署 [CLA.md](../CLA.md) |
| Tier 0 精选库（10,035 条）及仓库内结构化 JSON 规则表 | 内存极速检索、反应算子、参考常数 | CC0 / 公有领域 / 自产 | 随核心仓库分发 |
| **PubChemLite for Exposomics**（2026-05-29，557,468 条） | Tier 1 离线 SQLite 物质库 | **CC-BY-4.0** | 商业分发须保留署名来源链接 |
| **NASA Glenn CEA**（2,030 条无机热力学） | NASA-9 吉布斯自由能与熵/焓 | **Apache-2.0** | 保留版权声明 |
| **Wikidata Chemistry / NCBI PubChem** | 多语言名称、CAS、GHS 摘要 | **CC0-1.0 / 公有领域** | 无传染限制 |
| **ReactionT5v2-forward (INT8 ONNX)** | 可选离线正向反应大模型 | **Apache-2.0** | 保留 Apache-2.0 声明 |
| **Sarasa Gothic（更纱黑体）** | 界面与化学式内嵌字体 | **SIL OFL 1.1** | 保留字体版权与 OFL 声明，勿单独售卖字体文件 |
| `onnxruntime` / `OpenChemLib-JS` / `3Dmol.js` | 本地推理、2D 初排、WebGL 3D | MIT / **BSD-3-Clause** | 保留 BSD/MIT 声明 |
| 自研 31 个轻量化 ONNX 权重（`sidecar/models/`） | 理化/能垒/选择性/光谱/安全等辅助预测 | 需逐一绑定训练数据源溯源表 | **商业交付前须核验训练集不含 ChEMBL `SA` 或 `NC` 来源** |

### Tier B — 可选社区 / 非商业 / Copyleft 隔离扩展（严禁混入商业闭源发行包）

| 资产 / 外部工具 | 协议 | 隔离策略 |
| --- | --- | --- |
| **`xtb`（GFN2-xTB）** | **LGPL-3.0-or-later** | 仅作为独立外部可执行文件通过 stdin/stdout 子进程调用；可由用户自行替换，发行时附带 LGPL 声明与上游源码链接，不静态链接进 `carbene` |
| **`OpenBabel` / `obabel`** | **GPL-2.0** | **严禁**随商业发行包捆绑；仅支持用户本机自备 CLI 调用（单纯聚合） |
| **`ORCA`** | 专有学术免费许可（禁止再分发） | **严禁**捆绑或再分发；仅支持用户本机自备路径调用 |
| 未来可选 `CC BY-NC` / `CC BY-SA` 数据包（如 ChEMBL `CC BY-SA 3.0`、Wikipedia 正文 `CC BY-SA 4.0`、学术 NC 预训练模型） | NC / SA | 必须独立打包为可选社区扩展（`community-packs/`），由用户按需自行下载，**严禁**写入核心商业发行包与主仓库 |

---

## 三、持续合规门禁建议
1. 发版前运行 `pnpm run audit:licenses`，确保核心 npm / Cargo 依赖零强传染阻断项；
2. 每次合入外部社区 PR 前确认贡献者已回复确认 [CLA.md](../CLA.md) 且提交包含 `Signed-off-by`（[DCO](../DCO)）；
3. 后续在 CI 的 Linux / macOS / Android Runner 上增设全目标 `cargo-deny check licenses`，补全未在 Windows 本地缓存的 140 个跨平台系统 Crate 核验。
4. **CLA 协议起草说明**：[CLA.md](../CLA.md) 参考 Apache Individual/Entity CLA 与 Harmony CLA 通用条款编写，并于 `v1.6.1` 补全专利接收方再许可与反制终止、继受方/受让方、“AS IS” 免责、无采用/报酬义务、唯一标准 Bot 确认串与英文优先解释条款；签署或用于正式企业商业合同时，建议结合专业知识产权律师意见进行复核。
