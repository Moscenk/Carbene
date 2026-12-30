# Contributing to Carbene / 参与 Carbene 开发

欢迎参与 Carbene 的开源开发！无论是修复化学细节、补充反应机理与物质数据、改进界面交互，还是提交 Bug 反馈，都非常欢迎。

*[中文](#中文) · [English](#english)*

---

<a id="中文"></a>

## 中文

### 1. 开源与商业双重许可（AGPL-3.0 + Commercial）

Carbene 社区版基于 **GNU Affero General Public License v3.0（AGPL-3.0）** 100% 全功能开源（详见 [COPYING](COPYING)）。

为保持未来闭源 **OEM / SDK 组件集成**与**企业合规商业授权**的清晰版权链路，项目采用 **AGPL-3.0 + Commercial 双许可模式**。在合并您的首个 Pull Request 前，请确认签署 [贡献者许可协议（CLA.md）](CLA.md)，保留您自身版权的同时授予维护者以 AGPL-3.0 及商业许可协议再许可的权利。

---

### 2. 开发环境与必跑门禁

**环境要求**：Node.js 20.19+ / 22.12+（Vite 8 要求）、`pnpm`、Rust 工具链（Windows 需 MSVC Build Tools）。

```powershell
# 1. 安装前端依赖（自动同步 OpenChemLib 资源）
pnpm install

# 2. 提交 PR 前请确保全部门禁通过
pnpm exec tsc --noEmit
pnpm test                 # 全套化学内核/立体化学/2D 避碰/机理锚点测试 + 主题对比度门禁 + IPC 契约与架构护栏
pnpm run audit:licenses   # 双许可依赖协议合规扫描（严禁引入 GPL/AGPL/NC/SA 传染依赖）
cargo test --workspace    # Rust chem-core 与 Tauri SQLite FTS5 单元测试

# 3. 本地开发运行
pnpm dev                  # 浏览器试玩模式
pnpm tauri dev            # 完整桌面端模式
```

---

### 3. 贡献者许可协议与来源声明（CLA + DCO）

为支持社区全功能开源与商业双重许可并存，本项目同时采用 **[CLA.md](CLA.md)** 与 **Developer Certificate of Origin 1.1（[DCO](DCO)）**：

- **首次 PR 签署 CLA**：在 Pull Request 评论区回复 `I have read the CLA Document and I hereby sign the CLA.`（您仍保留完整版权，仅授予维护者 AGPL-3.0 与商业再许可授权）；
- **每次提交附带 DCO 签名**：在提交信息末尾加 `Signed-off-by`，声明提交来源合法。

```bash
git commit -s -m "fix: 修正某某化学误判"
```

产生的提交信息会多一行：

```
Signed-off-by: Your Name <you@example.com>
```

多数编辑器与 IDE 支持自动添加签名；也可用 `git config --global format.signoff true` 全局开启。

**未完成 CLA 确认与 DCO 签名的 PR 会被 CI 拦截**。历史提交不做追溯。

---

### 4. 版本号规则（重要）

本项目采用语义化版本 `MAJOR.MINOR.PATCH`：

| 改动类型 | 版本位 | 示例 | 判断标准 |
|---|---|---|---|
| 修 Bug、文案、样式微调、依赖升级 | **PATCH** | 1.5.1 → 1.5.2 | 用户感知不到新能力 |
| 新增用户可见功能 / 显著能力提升 | **MINOR** | 1.5.2 → 1.6.0 | 有新的可用功能或明显改进 |
| 不兼容变更、里程碑 | **MAJOR** | 1.x → 2.0.0 | 破坏性改动或重大架构跃迁 |

**不要为每次提交都发版**。只有构成「一次可描述的改进」时才升版本号；一天内连续发多个 MINOR 版本通常说明改动应合并为一次发布。

> **注意：外部贡献者提交 PR 时请勿修改版本号，版本号统一由维护者在发版时通过脚本更新。**

版本号统一用脚本修改，**禁止手改**（共 7 处需同步，手改必漏）：

```bash
pnpm version:show      # 查看当前版本
pnpm version:patch     # 修 Bug 类改动
pnpm version:minor     # 有显著新功能
pnpm version:major     # 里程碑

# 或直接指定
node scripts/bump-version.mjs 1.6.0
```

脚本会同步 `package.json`、workspace `Cargo.toml`、`src-tauri/Cargo.toml`、
`src-tauri/tauri.conf.json`、`src/kernel/kernelBridge.ts` 的版本兜底值、`public/sw.js` 与 `SECURITY.md` 版本支持表
（`crates/*` 继承 workspace 版本，无需单独改）。

发版时 tag 注释会被自动写入 Release 说明，请写清「新增 / 修复」两段。

---

### 5. 代码与化学数据审核标准

- **化学正确性优先**：分子式、精确质量、价态校验、手性 `(R)/(S)`、电子守恒或机理箭头出错属于实质性 Bug，而非小瑕疵。外消旋体禁止误标单一构型。
- **拒绝静默降级**：无法完成的量子/构象计算或查库必须明确提示原因，严禁把未优化或错误的几何结构伪装成有效结果。
- **可复现的数值断言**：对化学内核（`crates/chem-core/` 或 `src/kernel/`）、2D 渲染几何或机理图谱（`src/data/mechanismVisualAtlas.ts`）的改动，请补充实际数值/几何断言测试。
- **AI 辅助贡献规范**：允许合理使用 AI 辅助编程，但贡献者须对提交内容的化学正确性、版权与协议合规以及真实测试结果负全责；严禁未经人工核验直接提交 AI 生成的化学机理或实验数据。
- **严禁提交私有密钥或大体积外部二进制**：本地运行数据（`data/` 下的 `config.json`、`substances.sqlite`、`xtb.exe`、`orca` 等）均属于本机便携数据，切勿纳入 Git。
- **诚实的文档**：凡涉及外部引擎（xTB / ORCA / OpenBabel）、本地 ONNX 模型权重或联网回退（PubChem / LLM API），文档中必须如实写明边界。

---

### 6. 提交 Bug / 化学误判反馈

欢迎使用仓库自带的 Issue 模板，特别是反馈**化学结构/价态/波谱/机理误判**时，请尽量附上：
- 复现用的 **SMILES**、`.mol` / `.sdf` / `.chemdoc` 片段（比纯截图更有助于快速定位）；
- 你的操作步骤、预期化学结果与实际结果；
- 运行环境（Windows / macOS / Linux，桌面版还是在线 Web Demo）。

---

<a id="english"></a>

## English

Thanks for your interest in improving Carbene! Bug reports, chemistry fixes, mechanism/substance additions, and UI improvements are all welcome.

### License (Dual Licensing: AGPL-3.0 + Commercial)

The Carbene community edition is 100% full-featured open source under the **GNU Affero General Public License v3.0** (see [COPYING](COPYING)).

To keep future closed-source **OEM/SDK integration** and **enterprise compliance licensing** legally clean, Carbene uses a **dual-licensing model (AGPL-3.0 + Commercial)**. Before your first Pull Request is merged, please confirm the Contributor License Agreement in [CLA.md](CLA.md), which lets you keep full copyright while granting the Maintainer the right to sublicense under both AGPL-3.0 and commercial terms.

### Development setup & required checks

Prerequisites: Node.js 20.19+ / 22.12+ (required by Vite 8), `pnpm`, and the Rust toolchain (`rustup`).

```powershell
# Install dependencies (automatically copies OpenChemLib assets)
pnpm install

# Run the full test & quality gate before opening a PR
pnpm exec tsc --noEmit
pnpm test                 # Chemistry kernel, stereochemistry, 2D collision, mechanism anchor, contrast, IPC & arch guards
pnpm run audit:licenses   # Dual-licensing dependency audit (no GPL/AGPL/NC/SA contamination)
cargo test --workspace    # Rust chem-core + Tauri SQLite FTS5 tests

# Run locally
pnpm dev                  # Browser preview
pnpm tauri dev            # Desktop app
```

See [README.md](README.md) for full build and packaging instructions.

### Contributor License Agreement & DCO (CLA + DCO)

This project requires both the **[CLA.md](CLA.md)** (once per contributor) and the **Developer Certificate of Origin 1.1** ([DCO](DCO)) on commits:

- **First PR — CLA acceptance**: reply `I have read the CLA Document and I hereby sign the CLA.` in the PR comment thread (you keep your copyright; you grant the Maintainer AGPL-3.0 and commercial sublicensing rights).
- **Every commit — DCO sign-off**: append a `Signed-off-by` trailer certifying provenance.

```bash
git commit -s -m "fix: correct a chemistry misjudgement"
```

which produces:

```
Signed-off-by: Your Name <you@example.com>
```

Most editors and IDEs add this automatically; you can also enable it globally with `git config --global format.signoff true`.

**Pull requests without CLA confirmation and DCO sign-off are blocked by CI.** Existing history is not retroactively checked.

### Versioning rules (important)

This project uses semantic versioning `MAJOR.MINOR.PATCH`:

| Change type | Bump | Example | Test |
|---|---|---|---|
| Bug fix, copy tweak, minor styling, dependency bump | **PATCH** | 1.5.1 → 1.5.2 | Users gain no new capability |
| New user-visible feature or clear capability improvement | **MINOR** | 1.5.2 → 1.6.0 | There is something new to use |
| Breaking change or milestone | **MAJOR** | 1.x → 2.0.0 | Incompatible or major architectural shift |

**Do not cut a release for every commit.** Bump only when you have one describable improvement. Several MINOR releases in a single day usually means those changes should have shipped together.

> **Note: External contributors must NOT bump version numbers in PRs; versions are updated exclusively by maintainers at release time via the script.**

Always change the version with the script, **never by hand** (seven files must stay in sync, so manual edits will drift):

```bash
pnpm version:show      # current version
pnpm version:patch     # bug-fix level
pnpm version:minor     # significant new features
pnpm version:major     # milestone

# or set it explicitly
node scripts/bump-version.mjs 1.6.0
```

The script updates `package.json`, the workspace `Cargo.toml`, `src-tauri/Cargo.toml`,
`src-tauri/tauri.conf.json`, the fallback in `src/kernel/kernelBridge.ts`, `public/sw.js`, and the `SECURITY.md` support table
(`crates/*` inherit the workspace version).

The tag annotation becomes the release notes automatically, so write both
"new" and "fixed" sections there.

### What gets reviewed

- **Correctness over speed.** This project makes chemical claims; a wrong octet check, false `(R)/(S)` label on a racemate, broken curved-arrow electron conservation, or wrong molar mass is a real defect, not a cosmetic issue.
- **No silent fallbacks.** If a computation cannot complete, it must say so. Returning a plausible-looking
  but wrong geometry (for example an unoptimized conformer presented as 3D) is treated as a bug.
- **Reproducible assertions.** Changes to `crates/chem-core/`, `src/kernel/`, 2D layout, or `src/data/mechanismVisualAtlas.ts` (semantic anchors) should include tests asserting real values and invariants.
- **AI-assisted contributions.** Reasonable AI assistance is allowed, but contributors remain fully responsible for chemical accuracy, copyright/license compliance, and verified test results. Submitting unverified AI-generated mechanisms or experimental data is strictly prohibited.
- **No secrets or local runtime binaries.** Keep `data/` (`config.json`, `substances.sqlite`, `xtb`, `orca`, etc.) strictly out of commits.
- **Honest documentation.** If a feature needs an external engine, downloadable ONNX model weights, or an API key,
  the README must say so plainly.

### Reporting bugs

Please include:

- What you did, what you expected, and what happened;
- A minimal reproducing molecule (**SMILES**, `.mol`, `.sdf`, or `.chemdoc` snippet) for any suspected wrong chemistry — this is far more useful than a screenshot alone;
- Your OS and whether you were running the Web Demo or the desktop build.
