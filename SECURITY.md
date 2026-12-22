# Security Policy / 安全策略

*[中文](#中文) · [English](#english)*

---

<a id="中文"></a>

## 中文

### 1. 受支持版本

| 版本 | 支持状态 |
| --- | --- |
| `1.0.x (beta)` | 当前主力维护与安全修复 |
| `0.9.x` | 仅关键安全修复，建议升级至 `1.0.0-beta.4`+ |
| `< 0.9.0` | 已停止支持，请升级至最新版 |

### 2. 安全边界与设计原则

- **纯本地优先与只读隔离**：Carbene 的化学内核（`chem-core` + OpenChemLib Worker）、内置 Tier 0 词条（`10,000` 条）、Tier 1 统一离线核心数据库（`carbene_core.sqlite`，`567,468` 条物质 + 12 张参考表，以 `PRAGMA query_only = ON` 只读打开）以及可选 ReactionT5 INT8 ONNX / GFN2-xTB / ORCA / OpenBabel Sidecar 均在本机运行，**不会主动上传用户画布结构或本地文件**（仅在用户主动触发 PubChem/Wikidata/OPSIN 联网检索或配置远程 LLM API 时发起请求）。
- **离线资源完整性校验与纯 Rust 解压隔离**：桌面端与 Android 端自动下载的预量化推理模型包（`ReactionT5v2-Optimized-INT8.zip`、`GraphEdit-BE-ONNX`）与 Tier 1 核心离线库包（`carbene-tier1-core-v2.0.0.zip`）均在解压安装前执行 **SHA-256 摘要校验**，由纯 Rust ZIP 解压器执行路径穿越防护（拒绝 `..` 与绝对路径条目，零外部 `powershell`/`unzip` 命令拼接），并做表结构校验后原子替换；Android 端原生动态库遵守 Android 10+ W^X 策略仅从只读 `jniLibs` 加载；便携模式下全部运行数据隔离于程序同级 `data/` 目录。
- **在线解析显式确认**：PubChem / OPSIN / SMILES 在线解析结果统一展示在搜索弹窗候选栏中，须经用户确认后再写入画布，避免静默注入非预期结构。
- **纯 Rust 原生推理（含 DirectML GPU 本地加速）与外部引擎命令参数隔离**：ReactionT5v2 INT8、`GraphEdit-BE` 与 31 个轻量化 GNN 均由 Rust 原生 `ort` + `tokenizers` 加载本地 `onnxruntime`（Windows 支持 DirectML GPU 加速并在不支持时自动回退 CPU），**彻底零 Python 运行时依赖**；Rust 桌面端调用 `xtb`（含 `--alpb <solvent>`）、`obabel` 与 `orca` 外部可执行程序时，严格通过显式参数数组传参（禁止拼接 shell 字符串），并对路径和溶剂参数做白名单字符校验。
- **导出与 AI 隐私门控**：ELN 打印版 HTML/SVG、Macro Lab SOP 与出版级矢量图导出均对用户输入名称与条件做 HTML/XML 实体转义；AI 副驾驶不内置任何私有 API Key，密钥仅保存于本地 `data/config.json`，所有画布写入操作默认经人工确认后执行；统一反应执行管线（`reactionPipeline.ts`）通过 `AbortSignal` 隔离异步二阶段计算，防止过期回调污染当前画布。

### 3. 报告安全漏洞

如发现以下安全问题，**请勿直接公开提交 Issue**：
- Tauri IPC 命令的路径遍历、SQLite 只读隔离绕过或任意命令注入风险；
- `.chemdoc` / `.cdxml` / `.mol` / `.sdf` / Smart-PNG / HTML 导出导致的恶意代码执行或 XSS；
- 依赖链或离线数据包中的高危漏洞。

请通过 GitHub Security Advisories（`Security -> Advisories -> Report a vulnerability`）私下提交复现步骤与最小测试文件。我们通常在 **72 小时**内响应并在确认后优先发布修复版本。

---

<a id="english"></a>

## English

### Supported Versions

| Version | Supported |
| --- | --- |
| `1.0.x (beta)` | Actively supported |
| `0.9.x` | Critical security fixes only — upgrade to `1.0.0-beta.4`+ recommended |
| `< 0.9.0` | End of life — please upgrade to latest |

### Security Model

- **Offline-first & read-only isolation**: The Rust chemistry kernel (`chem-core`), OpenChemLib Worker, Tier 0 built-in dictionary (`10,000` curated entries), Tier 1 Core offline SQLite engine (`carbene_core.sqlite` with `567,468` substances and 12 chemistry reference tables, opened with `PRAGMA query_only = ON`), and optional ReactionT5 INT8 ONNX / GFN2-xTB / ORCA / OpenBabel sidecars run locally and never transmit canvas data unless you explicitly trigger an online lookup or configure a remote LLM endpoint.
- **Asset integrity, pure-Rust extraction & portable boundary**: Official downloadable offline packages (`ReactionT5v2-Optimized-INT8.zip`, `GraphEdit-BE` ONNX, and `carbene-tier1-core-v2.0.0.zip`) undergo strict **SHA-256 verification**, path-traversal-safe pure-Rust ZIP extraction (zero `powershell`/`unzip` shell calls), and SQLite schema validation before atomic placement inside the portable `data/` directory. Android builds load native `libonnxruntime.so` strictly from read-only `jniLibs` in compliance with Android 10+ W^X rules.
- **Explicit confirmation for online lookups**: Online PubChem / OPSIN / SMILES resolutions are always staged in an explicit candidate bar for user confirmation rather than silently inserted onto the canvas.
- **Zero-Python native inference (with local DirectML GPU) & process isolation**: ReactionT5v2 INT8, `GraphEdit-BE`, and all 31 lightweight ONNX GNNs run natively in Rust via `ort` + `tokenizers` (using local DirectML GPU acceleration on Windows with automatic CPU fallback, zero Python runtime). External binary invocations (`xtb`, `obabel`, `orca`) pass explicit argument vectors without shell interpolation and strictly validate solvent/path parameters.
- **Output escaping & AI Copilot privacy**: Printable ELN HTML/SVG, Macro Lab SOP, and journal SVG exports escape all user-supplied strings. Zero hardcoded AI keys; credentials remain locally in `data/config.json`, AI canvas mutations require human approval by default, and the unified reaction pipeline (`reactionPipeline.ts`) isolates async Stage 2 runs with `AbortSignal`.

### Reporting a Vulnerability

Please **do not open a public issue** for security vulnerabilities. Instead, report privately via **GitHub Security Advisories** (`Security -> Advisories -> Report a vulnerability`) with minimal reproduction files (`.chemdoc`, `.cdxml`, `.mol`, or steps). We aim to acknowledge reports within **72 hours**.
