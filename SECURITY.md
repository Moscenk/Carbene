# Security Policy / 安全策略

*[中文](#中文) · [English](#english)*

---

<a id="中文"></a>

## 中文

### 1. 受支持版本

<!-- version-table:zh:start -->
| 版本 | 支持状态 |
| --- | --- |
| `1.6.x` | 当前主力维护与安全修复（当前推荐 `v1.6.3`） |
| `1.5.x` | 仅关键安全修复，建议升级至 `1.6.3`+ |
| `1.4.x` | 仅关键安全修复，建议升级至 `1.6.3`+ |
| `< 1.4.0` | 已停止支持，请升级至最新版 |
<!-- version-table:zh:end -->

### 2. 安全边界与设计原则

- **纯本地优先与云端只读隔离**：
  - **桌面端与 Android 端**：化学内核（`chem-core` + OpenChemLib Worker）、Tier 0 内置精选库（`10,035` 条含 `97` 项常用混合物）、Tier 1 统一离线核心数据库（`carbene_core.sqlite`，`567,468` 条物质 + 12 张参考表，以 `PRAGMA query_only = ON` 只读打开）、本地别名记忆库（`user_overrides.sqlite`）、32 个轻量化/序列 ONNX GNN/BE 模型（含双头 `Physchem-GNN-v2` 与 `ReactionT5v2 INT8`）及可选 `ReactionT5v2 INT8 ONNX` / `GFN2-xTB` / `ORCA` / `OpenBabel` 均在本机运行，**不会主动上传用户画布结构或本地文件**（仅在用户主动触发 PubChem/Wikidata/OPSIN 联网检索或配置远程 LLM API 时发起请求）。
  - **Web Demo（Cloudflare Pages）**：仅将 Cloudflare D1 作为只读物质检索库，并通过同源边缘代理 `/api/models/:filename` 分发与浏览器缓存 ONNX 模型权重；用户画布、分子结构与编辑记录**100% 留存于浏览器内存与 `localStorage`**，从不上传服务端。
- **离线资源完整性校验、原子读写与便携包脱敏**：
  - 官方自动下载的离线推理包（`ReactionT5v2-Optimized-INT8.zip`、16/24/32 档 ONNX 套件）与 Tier 1 核心库（`carbene-tier1-core-v2.0.0.zip`）在解压安装前执行 **SHA-256 摘要校验**，由纯 Rust ZIP 解压器实施路径穿越防护（拒绝 `..` 与绝对路径条目，零外部 `powershell`/`unzip` 命令拼接），并在表结构校验后原子替换；
  - `.r2c`（`schemaVersion: 2`）工程文件保存采用临时文件 + 原子替换与路径/扩展名校验，防止断电损坏或越权写盘；
  - Android 端原生 `libonnxruntime.so` 遵守 Android 10+ W^X 策略仅从只读 `jniLibs` 加载；便携版发布归档严格剔除用户隐私与运行期状态（`config.json`、`carbene.sqlite`、`user_overrides.sqlite`、`webview2/`、`autosave/`、`cache/`）。
- **网络代理与只读更新检查**：
  - 桌面端内置统一网络代理（**无代理直连 / 系统代理 / 手动填写**），作用于模型/离线库下载、版本更新检查与外部 AI 接口，并对本地 `localhost` / `127.0.0.1` 模型服务自动直连；
  - SemVer 2.0 更新检查器仅执行只读 GitHub Releases 元数据查询，**不会静默下载或自动执行任何二进制文件**。
- **零 Python 原生推理（含 DirectML GPU 加速）、Web 零 CDN 与外部进程隔离**：
  - 桌面端 `ReactionT5v2 INT8`、`GraphEdit-BE` 与 31 个轻量化 ONNX 模型均由 Rust 原生 `ort` + `tokenizers` 加载本地 `onnxruntime`（Windows 支持 DirectML GPU 加速并在不支持时自动无感回退 CPU），**彻底零 Python 运行时依赖**；
  - Web Demo 的 `onnxruntime-web/wasm` 与 `chem_core_wasm` 随站点同源打包分发，零第三方 CDN 脚本注入；
  - 桌面端调用 `xtb`（含 `--alpb <solvent>` / `--path`）、`obabel` 与 `orca` 外部可执行程序时，严格通过显式参数数组传参（禁止拼接 shell 字符串），并对路径和溶剂参数做白名单字符校验。
- **在线解析显式确认、输出转义与 AI 隐私门控**：
  - PubChem / OPSIN / SMILES 在线解析结果统一进入搜索候选栏，须经用户确认后再写入画布；
  - ELN 打印版 HTML/SVG、Macro Lab SOP 与出版级矢量图导出均对用户输入名称与条件做 HTML/XML 实体转义；
  - AI 副驾驶采用零依赖纯 React JSX **`ChemMarkdown`** 渲染器（禁用 `dangerouslySetInnerHTML` 与任意 HTML 注入），仅允许经白名单校验的文本、代码块与安全 SMILES 载入卡片；不内置任何私有 API Key，密钥仅保存于本地 `data/config.json`，所有画布写入操作默认经人工确认后执行；统一反应执行管线（`reactionPipeline.ts`）通过 `AbortSignal` 隔离异步二阶段计算，防止过期回调污染当前画布；
  - Cloudflare Pages 自动部署工作流（`pages.yml`）仅使用仓库级受保护 Secrets（支持 `CLOUDFLARE_API_TOKEN`/`CFAPI` 与 `CLOUDFLARE_ACCOUNT_ID`/`CFID` 回退），不将任何部署凭据写入代码或前端构建产物。

### 3. 报告安全漏洞

如发现以下安全问题，**请勿直接公开提交 Issue**：
- Tauri IPC 命令的路径遍历、SQLite 只读隔离绕过或任意命令注入风险；
- `.r2c` / `.chemdoc` / `.cdxml` / `.mol` / `.sdf` / `.cif` / `.jdx` / Smart-PNG / HTML 导出导致的恶意代码执行、路径越权或 XSS；
- 依赖链、ONNX 模型或离线数据包中的高危漏洞。

请通过 GitHub Security Advisories（`Security -> Advisories -> Report a vulnerability`）私下提交复现步骤与最小测试文件。我们通常在 **72 小时**内响应并在确认后优先发布修复版本。

---

<a id="english"></a>

## English

### Supported Versions

<!-- version-table:en:start -->
| Version | Supported |
| --- | --- |
| `1.6.x` | Actively supported (recommended: `v1.6.3`) |
| `1.5.x` | Critical security fixes only — upgrade to `1.6.3`+ recommended |
| `1.4.x` | Critical security fixes only — upgrade to `1.6.3`+ recommended |
| `< 1.4.0` | End of life — please upgrade to latest |
<!-- version-table:en:end -->

### Security Model

- **Offline-first & read-only isolation**:
  - **Desktop & Android**: The Rust chemistry kernel (`chem-core`), OpenChemLib Worker, Tier 0 built-in dictionary (`10,035` curated entries including `97` lab mixtures), Tier 1 Core offline SQLite engine (`carbene_core.sqlite` with `567,468` substances and 12 chemistry reference tables, opened with `PRAGMA query_only = ON`), local alias store (`user_overrides.sqlite`), all 32 ONNX GNN/BE/sequence models (including dual-head `Physchem-GNN-v2` and `ReactionT5v2 INT8`), and optional `ReactionT5v2 INT8 ONNX` / `GFN2-xTB` / `ORCA` / `OpenBabel` sidecars run locally and never transmit canvas data unless you explicitly trigger an online lookup or configure a remote LLM endpoint.
  - **Web Demo (Cloudflare Pages)**: Uses Cloudflare D1 strictly as a read-only substance search backend and proxies ONNX weights via same-origin `/api/models/:filename` into browser `Cache Storage`; user canvas graphs and edits stay **100% client-side** in memory/`localStorage`.
- **Asset integrity, atomic project I/O & portable sanitization**:
  - Official downloadable packages (`ReactionT5v2-Optimized-INT8.zip`, 16/24/32 ONNX suite models, and `carbene-tier1-core-v2.0.0.zip`) undergo **SHA-256 verification**, path-traversal-safe pure-Rust ZIP extraction (zero `powershell`/`unzip` shell calls), and SQLite schema validation before atomic placement.
  - `.r2c` (`schemaVersion: 2`) project saves use atomic temp-file replacement with path/extension validation. Android builds load `libonnxruntime.so` strictly from read-only `jniLibs` in compliance with Android 10+ W^X rules. Portable release archives strictly exclude personal/runtime state (`config.json`, `carbene.sqlite`, `user_overrides.sqlite`, `webview2/`, `autosave/`, `cache/`).
- **Network proxy & read-only update checks**:
  - Unified desktop proxy settings (**None / System Proxy / Manual**) apply consistently across downloads, update checks, and external AI calls while automatically bypassing proxies for local `localhost`/`127.0.0.1` servers.
  - The SemVer 2.0 update checker performs read-only GitHub Releases metadata queries and never silently downloads or executes binaries.
- **Zero-Python native inference (DirectML GPU), zero-CDN Web WASM & process isolation**:
  - `ReactionT5v2 INT8`, `GraphEdit-BE`, and all 31 lightweight ONNX GNNs run natively in Rust via `ort` + `tokenizers` (using local DirectML GPU acceleration on Windows with automatic CPU fallback, zero Python runtime).
  - Web Demo bundles `onnxruntime-web/wasm` and `chem_core_wasm` same-origin with zero third-party CDN script injection. External binary invocations (`xtb`, `obabel`, `orca`) pass explicit argument vectors without shell interpolation and validate solvent/path parameters.
- **Explicit confirmation, output escaping & AI privacy**:
  - Online PubChem / OPSIN / SMILES resolutions are staged in an explicit candidate bar for user confirmation rather than silently inserted onto the canvas.
  - Printable ELN HTML/SVG, Macro Lab SOP, and journal SVG exports escape all user-supplied strings. The AI Copilot renders responses via a zero-dependency React JSX **`ChemMarkdown`** renderer (zero `dangerouslySetInnerHTML` / raw HTML injection). Zero hardcoded AI keys; credentials stay locally in `data/config.json`, AI canvas mutations require human approval by default, and the unified reaction pipeline (`reactionPipeline.ts`) isolates async Stage 2 runs with `AbortSignal`.
  - Cloudflare Pages CI (`pages.yml`) reads deployment credentials strictly from GitHub Secrets (`CLOUDFLARE_API_TOKEN`/`CFAPI` and `CLOUDFLARE_ACCOUNT_ID`/`CFID` fallbacks), never bundling secrets into client artifacts.

### Reporting a Vulnerability

Please **do not open a public issue** for security vulnerabilities. Instead, report privately via **GitHub Security Advisories** (`Security -> Advisories -> Report a vulnerability`) with minimal reproduction files (`.r2c`, `.chemdoc`, `.cdxml`, `.mol`, `.sdf`, `.cif`, `.jdx`, Smart-PNG, or HTML export steps). We aim to acknowledge reports within **72 hours**.
