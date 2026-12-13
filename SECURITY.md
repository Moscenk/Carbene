# Security Policy / 安全策略

*[中文](#中文) · [English](#english)*

---

<a id="中文"></a>

## 中文

### 1. 受支持版本

| 版本 | 支持状态 |
| --- | --- |
| `0.6.x` | 正常维护与安全修复 |
| `< 0.6.0` | 已停止支持，请升级至 `0.6.x` |

### 2. 安全边界与设计原则

- **纯本地优先**：Carbene 的化学内核（`chem-core` + OpenChemLib Worker）、本地物质库（SQLite FTS5）以及可选的 Python ReactionT5 / GFN2-xTB / ORCA Sidecar 均在本机运行，**不会主动上传用户画布结构或本地文件**（仅在用户主动点击联网查库或配置远程 LLM API 时发起请求）。
- **外部引擎命令参数隔离**：Rust 桌面端调用 `xtb`（如 `--alpb <solvent>`）、`obabel`、`orca` 与 `python` sidecar 时，均通过显式参数数组传参（禁止拼接 shell 字符串），并对路径和溶剂参数做白名单字符校验。

### 3. 报告安全漏洞

如发现以下安全问题，**请勿直接公开提交 Issue**：
- Tauri IPC 命令的路径遍历或任意命令注入风险；
- `.chemdoc` / `.cdxml` / `.mol` / `.sdf` / Smart-PNG 解析导致的恶意代码执行或 XSS；
- 依赖链中的高危漏洞。

请通过 GitHub Security Advisories（`Security -> Advisories -> Report a vulnerability`）私下提交复现步骤与最小测试文件。我们通常在 **72 小时**内响应并在确认后优先发布修复版本。

---

<a id="english"></a>

## English

### Supported Versions

| Version | Supported |
| --- | --- |
| `0.6.x` | Actively supported |
| `< 0.6.0` | End of life — please upgrade to `0.6.x` |

### Security Model

- **Offline-first by default**: The chemistry kernel, local SQLite FTS5 encyclopedia, and optional Python ReactionT5 / GFN2-xTB / ORCA sidecars run locally and never transmit canvas data unless you explicitly trigger an online lookup or configure a remote LLM endpoint.
- **Process isolation**: Tauri sidecar invocations (`xtb`, `obabel`, `orca`, `python`) pass explicit argument vectors without shell interpolation and validate solvent/path inputs.

### Reporting a Vulnerability

Please **do not open a public issue** for security vulnerabilities. Instead, report privately via **GitHub Security Advisories** (`Security -> Advisories -> Report a vulnerability`) with minimal reproduction files (`.chemdoc`, `.cdxml`, `.mol`, or steps). We aim to acknowledge reports within **72 hours**.
