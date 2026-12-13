# Contributing to Carbene / 参与 Carbene 开发

感谢你对 Carbene 的关注与贡献！下方包含中英文贡献指南（法律条款以英文原文为准，中文为对照说明）。

*[中文](#中文) · [English](#english)*

---

<a id="中文"></a>

## 中文

### 1. 贡献许可与双重许可保留条款

Carbene 目前基于 **GNU Affero General Public License v3.0（AGPL-3.0）** 发布（详见 [LICENSE](LICENSE)）。

**向本项目提交 Pull Request、补丁或其他代码/数据贡献，即表示你同意：**

1. 你是该贡献的原始作者，或有权提交该内容；
2. 你授予项目维护者一项**永久、全球、非独占、免版税、不可撤销**的许可，允许其使用、复制、修改、分发以及**重新许可（relicense）**你的贡献（包括在未来以商业许可或其他协议发布）；
3. 你的贡献同时按 AGPL-3.0 条款随本项目开源，不附加额外限制。

> **为什么需要这条声明？**  
> 本项目保留未来提供商业双重许可的可能。无需单独签署 CLA，发起 PR 即视为同意上述条款。如果你不愿接受该条款，欢迎直接提 Issue 描述需求或 Bug，由维护者自行实现。

---

### 2. 开发环境与必跑门禁

**环境要求**：Node.js 18+、`pnpm`、Rust 工具链（Windows 需 MSVC Build Tools）。

```powershell
# 1. 安装前端依赖（自动同步 OpenChemLib 资源）
pnpm install

# 2. 运行全部门禁检查（提交 PR 前必须全部通过）
pnpm exec tsc --noEmit
pnpm test                 # 29+ 项化学内核/立体化学/2D 避碰/机理锚点测试 + 459 组主题对比度门禁
cargo test --workspace    # Rust chem-core 与 Tauri SQLite FTS5 单元测试

# 3. 本地开发运行
pnpm dev                  # 浏览器试玩模式
pnpm tauri dev            # 完整桌面端模式
```

---

### 3. 代码与化学数据审核标准

- **化学正确性优先**：分子式、精确质量、价态校验、手性 `(R)/(S)`、电子守恒或机理箭头出错属于实质性 Bug，而非小瑕疵。外消旋体禁止误标单一构型。
- **拒绝静默降级**：无法完成的量子/构象计算或查库必须明确提示原因，严禁把未优化或错误的几何结构伪装成有效结果。
- **可复现的数值断言**：对化学内核（`crates/chem-core/` 或 `src/kernel/`）、2D 渲染几何或机理图谱（`src/kernel/mechanismVisualAtlas.ts`）的改动，请补充实际数值/几何断言测试。
- **严禁提交私有密钥或大体积外部二进制**：本地运行数据（`data/` 下的 `config.json`、`substances.sqlite`、`xtb.exe`、`orca` 等）均属于本机便携数据，切勿纳入 Git。
- **诚实的文档**：凡涉及外部引擎（xTB / ORCA / OpenBabel）、可选 Python 模型或联网回退（PubChem / LLM API），文档中必须如实写明边界。

---

### 4. 提交 Bug / 化学误判反馈

欢迎使用仓库自带的 Issue 模板，特别是反馈**化学结构/价态/波谱/机理误判**时，请尽量附上：
- 复现用的 **SMILES**、`.mol` / `.sdf` / `.chemdoc` 片段（比纯截图更有助于快速定位）；
- 你的操作步骤、预期化学结果与实际结果；
- 运行环境（Windows / macOS / Linux，桌面版还是在线 Web Demo）。

---

<a id="english"></a>

## English

Thanks for your interest in improving Carbene.

### Licensing of contributions

Carbene is released under the **GNU Affero General Public License v3.0** (see [LICENSE](LICENSE)).

**By submitting a pull request, patch, or any other contribution to this project, you agree that:**

1. You are the original author of the contribution, or you have the right to submit it;
2. You grant the project maintainer a **perpetual, worldwide, non-exclusive, royalty-free, irrevocable**
   license to use, reproduce, modify, distribute, and **relicense** your contribution, including under
   commercial or other license terms;
3. Your contribution is provided under the same AGPL-3.0 terms as the rest of the project, and does not
   impose any additional restrictions.

#### Why this matters

This is a **dual-license reservation clause**. Carbene is distributed under AGPL-3.0 today. Clause 2 keeps
the option open for the maintainer to also offer the project under a separate commercial license in the
future. Without this grant, a single external contribution would permanently prevent that — the contributor
would retain copyright over their part and could not be relicensed without their explicit permission.

If you are not comfortable with this, please open an issue describing the change you want instead of
submitting a patch, and a maintainer can implement it. You are never required to contribute.

#### Sign-off

There is no separate CLA document to sign. The act of opening a pull request constitutes acceptance of the
terms above. If your employer holds rights to work you create, please make sure you are authorized to
contribute under these terms.

### Development setup & required checks

Prerequisites: Node.js 18+, `pnpm`, and the Rust toolchain (`rustup`).

```powershell
# Install dependencies (automatically copies OpenChemLib assets)
pnpm install

# Run the full test & quality gate before opening a PR
pnpm exec tsc --noEmit
pnpm test                 # Chemistry kernel, stereochemistry, 2D collision, mechanism anchor & 459-pair contrast tests
cargo test --workspace    # Rust chem-core + Tauri SQLite FTS5 tests

# Run locally
pnpm dev                  # Browser preview
pnpm tauri dev            # Desktop app
```

See [README.md](README.md) for full build and packaging instructions.

### What gets reviewed

- **Correctness over speed.** This project makes chemical claims; a wrong octet check, false `(R)/(S)` label on a racemate, broken curved-arrow electron conservation, or wrong molar mass is a real defect, not a cosmetic issue.
- **No silent fallbacks.** If a computation cannot complete, it must say so. Returning a plausible-looking
  but wrong geometry (for example an unoptimized conformer presented as 3D) is treated as a bug.
- **Reproducible assertions.** Changes to `crates/chem-core/`, `src/kernel/`, 2D layout, or `src/kernel/mechanismVisualAtlas.ts` (semantic anchors) should include tests asserting real values and invariants.
- **No secrets or local runtime binaries.** Keep `data/` (`config.json`, `substances.sqlite`, `xtb`, `orca`, etc.) strictly out of commits.
- **Honest documentation.** If a feature needs an external engine, a Python package, or an API key,
  the README must say so plainly.

### Reporting bugs

Please include:

- What you did, what you expected, and what happened;
- A minimal reproducing molecule (**SMILES**, `.mol`, `.sdf`, or `.chemdoc` snippet) for any suspected wrong chemistry — this is far more useful than a screenshot alone;
- Your OS and whether you were running the Web Demo or the desktop build.
