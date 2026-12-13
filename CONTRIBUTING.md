# Contributing to Carbene

Thanks for your interest in improving Carbene.

## Licensing of contributions

Carbene is released under the **GNU Affero General Public License v3.0** (see [LICENSE](LICENSE)).

**By submitting a pull request, patch, or any other contribution to this project, you agree that:**

1. You are the original author of the contribution, or you have the right to submit it;
2. You grant the project maintainer a **perpetual, worldwide, non-exclusive, royalty-free, irrevocable**
   license to use, reproduce, modify, distribute, and **relicense** your contribution, including under
   commercial or other license terms;
3. Your contribution is provided under the same AGPL-3.0 terms as the rest of the project, and does not
   impose any additional restrictions.

### Why this matters

This is a **dual-license reservation clause**. Carbene is distributed under AGPL-3.0 today. Clause 2 keeps
the option open for the maintainer to also offer the project under a separate commercial license in the
future. Without this grant, a single external contribution would permanently prevent that — the contributor
would retain copyright over their part and could not be relicensed without their explicit permission.

If you are not comfortable with this, please open an issue describing the change you want instead of
submitting a patch, and a maintainer can implement it. You are never required to contribute.

### Sign-off

There is no separate CLA document to sign. The act of opening a pull request constitutes acceptance of the
terms above. If your employer holds rights to work you create, please make sure you are authorized to
contribute under these terms.

## Development setup

```powershell
# Prerequisites: Node.js 18+, pnpm, Rust toolchain (rustup)
pnpm install --config.minimum-release-age=0 --allow-build=esbuild

# Run the kernel tests before anything else
cd src-tauri
cargo test --workspace
```

See [README.md](README.md) for full build and test instructions.

## What gets reviewed

- **Correctness over speed.** This project makes chemical claims; a wrong octet check or a wrong molar
  mass is a real defect, not a cosmetic issue.
- **No silent fallbacks.** If a computation cannot complete, it must say so. Returning a plausible-looking
  but wrong geometry (for example an unoptimized conformer presented as 3D) is treated as a bug.
- **Reproducible numbers.** Changes to the chemistry kernel should come with a test that asserts actual
  values, not just that "it runs".
- **Honest documentation.** If a feature needs an external engine, a Python package, or a model download,
  the README must say so plainly.

## Reporting bugs

Please include:

- What you did, what you expected, what happened;
- The molecule (SMILES or a `.mol`/`.sdf` snippet) if the issue is chemical;
- Your OS and whether you were running the browser preview or the desktop build.

For suspected **wrong chemistry** (incorrect formula, mass, valence verdict, or reaction product), a minimal
reproducing structure is far more useful than a screenshot.