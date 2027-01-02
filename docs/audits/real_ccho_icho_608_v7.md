# Carbene Full-Stack Reaction Audit (Seed `20270807`)

- **Generated**: 2027-01-01T17:22:33.181Z
- **Source**: `benchmarks/real_ccho_icho_exams.jsonl`
- **Sampled**: 608 · **Evaluated**: 608 · **Parse-skipped**: 0 · **Crashes**: 0
- **Elapsed**: 10.6s · **Latency**: mean=17 ms, p50=9 ms, p95=50 ms

## Summary Across All User-Visible Dimensions

| Dimension | Rate |
| --- | --- |
| Prediction Coverage (matched) | 46.4% (282/608) |
| Product Formula Hit | 29.1% (177/608) |
| Exact Canonical SMILES Hit | 27.5% (167/608) |
| Atom/Charge Conservation (no mismatch) | 43.9% (267/608) |
| ΔG Thermo Plausibility | 46.4% (282/608) |
| Mechanism Label Sanity | 46.4% (282/608) |
| Solvent Advisor Sanity | 100.0% (608/608) |
| 2D Rendering/Coords Sanity | 100.0% (608/608) |

## Breakdown by Dataset

| Dataset | N | Matched | Formula Hit | Exact SMILES | Conserved | Mean ms | Solvent OK | 2D OK |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `CChO-2015-Prelim` | 22 | 86.4% | 77.3% | 72.7% | 86.4% | 37 | 100.0% | 100.0% |
| `CChO-2016-Prelim` | 10 | 100.0% | 100.0% | 90.0% | 100.0% | 11 | 100.0% | 100.0% |
| `CChO-2018-Prelim` | 15 | 26.7% | 13.3% | 13.3% | 26.7% | 11 | 100.0% | 100.0% |
| `CChO-2019-Final` | 3 | 66.7% | 66.7% | 66.7% | 66.7% | 19 | 100.0% | 100.0% |
| `CChO-2020-Prelim` | 23 | 69.6% | 43.5% | 43.5% | 60.9% | 28 | 100.0% | 100.0% |
| `CChO-2021-Prelim` | 23 | 60.9% | 56.5% | 56.5% | 60.9% | 8 | 100.0% | 100.0% |
| `CChO-2021-Final` | 6 | 83.3% | 83.3% | 83.3% | 83.3% | 6 | 100.0% | 100.0% |
| `IChO-2016-Tbilisi` | 22 | 63.6% | 45.5% | 45.5% | 63.6% | 11 | 100.0% | 100.0% |
| `IChO-2019-Paris` | 7 | 57.1% | 28.6% | 28.6% | 57.1% | 16 | 100.0% | 100.0% |
| `CChO-2005-Final` | 7 | 42.9% | 42.9% | 42.9% | 42.9% | 16 | 100.0% | 100.0% |
| `CChO-2006-Final` | 15 | 40.0% | 20.0% | 20.0% | 33.3% | 26 | 100.0% | 100.0% |
| `CChO-2007-Prelim` | 12 | 33.3% | 16.7% | 16.7% | 33.3% | 25 | 100.0% | 100.0% |
| `CChO-2008-Final` | 5 | 80.0% | 0.0% | 0.0% | 60.0% | 28 | 100.0% | 100.0% |
| `CChO-2009-Final` | 10 | 30.0% | 30.0% | 30.0% | 30.0% | 18 | 100.0% | 100.0% |
| `CChO-2010-Final` | 5 | 60.0% | 40.0% | 40.0% | 60.0% | 22 | 100.0% | 100.0% |
| `CChO-2011-Prelim` | 11 | 27.3% | 27.3% | 18.2% | 27.3% | 16 | 100.0% | 100.0% |
| `CChO-2012-Prelim` | 12 | 50.0% | 33.3% | 33.3% | 33.3% | 24 | 100.0% | 100.0% |
| `CChO-2013-Prelim` | 18 | 33.3% | 11.1% | 11.1% | 33.3% | 33 | 100.0% | 100.0% |
| `CChO-2017-Prelim` | 14 | 50.0% | 7.1% | 7.1% | 50.0% | 32 | 100.0% | 100.0% |
| `CChO-2018-Final` | 14 | 14.3% | 7.1% | 7.1% | 14.3% | 13 | 100.0% | 100.0% |
| `CChO-2019-Prelim` | 9 | 77.8% | 22.2% | 22.2% | 66.7% | 24 | 100.0% | 100.0% |
| `CChO-2022-Prelim2` | 21 | 28.6% | 9.5% | 9.5% | 28.6% | 16 | 100.0% | 100.0% |
| `CChO-2023-Prelim` | 19 | 36.8% | 15.8% | 15.8% | 26.3% | 11 | 100.0% | 100.0% |
| `CChO-2024-Prelim` | 7 | 71.4% | 42.9% | 42.9% | 71.4% | 18 | 100.0% | 100.0% |
| `CChO-2025-Prelim` | 13 | 0.0% | 0.0% | 0.0% | 0.0% | 17 | 100.0% | 100.0% |
| `CChO-2025-Final` | 5 | 0.0% | 0.0% | 0.0% | 0.0% | 4 | 100.0% | 100.0% |
| `IChO-1995-Beijing` | 7 | 28.6% | 14.3% | 14.3% | 28.6% | 23 | 100.0% | 100.0% |
| `IChO-1996-Moscow` | 1 | 0.0% | 0.0% | 0.0% | 0.0% | 3 | 100.0% | 100.0% |
| `IChO-1997-Montreal` | 11 | 18.2% | 18.2% | 18.2% | 18.2% | 14 | 100.0% | 100.0% |
| `IChO-1998-Melbourne` | 7 | 14.3% | 14.3% | 14.3% | 14.3% | 2 | 100.0% | 100.0% |
| `IChO-1999-Bangkok` | 1 | 100.0% | 100.0% | 100.0% | 100.0% | 101 | 100.0% | 100.0% |
| `IChO-2000-Copenhagen` | 9 | 55.6% | 33.3% | 33.3% | 55.6% | 15 | 100.0% | 100.0% |
| `IChO-2001-Mumbai` | 9 | 55.6% | 33.3% | 33.3% | 55.6% | 15 | 100.0% | 100.0% |
| `IChO-2002-Groningen` | 2 | 50.0% | 50.0% | 50.0% | 50.0% | 58 | 100.0% | 100.0% |
| `IChO-2003-Athens` | 13 | 53.8% | 23.1% | 23.1% | 53.8% | 15 | 100.0% | 100.0% |
| `IChO-2004-Kiel` | 8 | 25.0% | 25.0% | 25.0% | 25.0% | 26 | 100.0% | 100.0% |
| `IChO-2005-Taipei` | 10 | 20.0% | 20.0% | 20.0% | 10.0% | 5 | 100.0% | 100.0% |
| `IChO-2006-Gyeongsan` | 5 | 60.0% | 40.0% | 40.0% | 60.0% | 5 | 100.0% | 100.0% |
| `IChO-2007-Moscow` | 11 | 63.6% | 27.3% | 27.3% | 63.6% | 23 | 100.0% | 100.0% |
| `IChO-2008-Budapest` | 12 | 16.7% | 0.0% | 0.0% | 16.7% | 20 | 100.0% | 100.0% |
| `IChO-2009-Cambridge` | 2 | 50.0% | 50.0% | 50.0% | 50.0% | 44 | 100.0% | 100.0% |
| `IChO-2010-Tokyo` | 6 | 33.3% | 16.7% | 0.0% | 33.3% | 25 | 100.0% | 100.0% |
| `IChO-2011-Ankara` | 13 | 23.1% | 15.4% | 15.4% | 23.1% | 18 | 100.0% | 100.0% |
| `IChO-2013-Moscow` | 15 | 46.7% | 13.3% | 13.3% | 46.7% | 24 | 100.0% | 100.0% |
| `IChO-2014-Hanoi` | 3 | 0.0% | 0.0% | 0.0% | 0.0% | 25 | 100.0% | 100.0% |
| `IChO-2015-Baku` | 4 | 0.0% | 0.0% | 0.0% | 0.0% | 10 | 100.0% | 100.0% |
| `IChO-2018-BratislavaPrague` | 2 | 0.0% | 0.0% | 0.0% | 0.0% | 5 | 100.0% | 100.0% |
| `IChO-2020-Istanbul` | 11 | 36.4% | 27.3% | 27.3% | 27.3% | 20 | 100.0% | 100.0% |
| `IChO-2021-Osaka` | 6 | 50.0% | 16.7% | 16.7% | 50.0% | 23 | 100.0% | 100.0% |
| `IChO-2021-Osaka-Prep` | 17 | 52.9% | 47.1% | 47.1% | 41.2% | 11 | 100.0% | 100.0% |
| `IChO-2022-Tianjin` | 20 | 50.0% | 35.0% | 35.0% | 50.0% | 13 | 100.0% | 100.0% |
| `IChO-2025-UAE-Prep` | 7 | 28.6% | 14.3% | 14.3% | 28.6% | 24 | 100.0% | 100.0% |
| `IChO-1989-Halle` | 12 | 83.3% | 16.7% | 16.7% | 75.0% | 8 | 100.0% | 100.0% |
| `IChO-1990-Paris` | 28 | 60.7% | 46.4% | 35.7% | 57.1% | 5 | 100.0% | 100.0% |
| `IChO-1991-Lodz` | 2 | 50.0% | 0.0% | 0.0% | 50.0% | 8 | 100.0% | 100.0% |
| `IChO-1992-Pittsburgh` | 10 | 60.0% | 20.0% | 10.0% | 60.0% | 6 | 100.0% | 100.0% |
| `IChO-1993-Perugia` | 1 | 100.0% | 100.0% | 100.0% | 100.0% | 2 | 100.0% | 100.0% |
| `IChO-1994-Oslo` | 10 | 50.0% | 30.0% | 10.0% | 50.0% | 6 | 100.0% | 100.0% |
| `IChO-2025-Dubai-Prep` | 1 | 100.0% | 100.0% | 100.0% | 100.0% | 50 | 100.0% | 100.0% |
| `IChO-2018-Bratislava-Prague` | 4 | 0.0% | 0.0% | 0.0% | 0.0% | 2 | 100.0% | 100.0% |

## Breakdown by RxnINSIGHT Reaction Class

| Class | N | Matched | Formula Hit | Exact SMILES | Solvent OK |
| --- | ---: | ---: | ---: | ---: | ---: |
| Inorganic-Redox | 204 | 50.5% | 34.8% | 33.8% | 100.0% |
| Inorganic-AcidBase | 37 | 75.7% | 56.8% | 56.8% | 100.0% |
| Electrochemistry-HalfReaction | 33 | 6.1% | 6.1% | 6.1% | 100.0% |
| Inorganic-Precipitation | 26 | 53.8% | 23.1% | 11.5% | 100.0% |
| Inorganic-Hydrolysis | 25 | 68.0% | 44.0% | 44.0% | 100.0% |
| Inorganic-Synthesis | 22 | 31.8% | 13.6% | 9.1% | 100.0% |
| Inorganic-Disproportionation | 17 | 41.2% | 35.3% | 35.3% | 100.0% |
| Inorganic-Coordination | 15 | 46.7% | 20.0% | 13.3% | 100.0% |
| Inorganic-Decomposition | 14 | 28.6% | 0.0% | 0.0% | 100.0% |
| Electrochemistry | 12 | 25.0% | 16.7% | 16.7% | 100.0% |
| Inorganic-Acid-Base | 9 | 77.8% | 33.3% | 33.3% | 100.0% |
| Inorganic-Thermal-Decomp | 9 | 22.2% | 11.1% | 11.1% | 100.0% |
| Organic-Hydrolysis | 8 | 75.0% | 50.0% | 50.0% | 100.0% |
| Organometallic | 7 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Redox-Coord | 6 | 16.7% | 16.7% | 16.7% | 100.0% |
| Inorganic-Equilibrium | 6 | 50.0% | 16.7% | 0.0% | 100.0% |
| Coordination | 6 | 50.0% | 0.0% | 0.0% | 100.0% |
| Organic-Addition | 5 | 80.0% | 60.0% | 40.0% | 100.0% |
| Organic-Combustion | 5 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Metathesis | 5 | 80.0% | 20.0% | 20.0% | 100.0% |
| Organic-Redox | 4 | 75.0% | 50.0% | 50.0% | 100.0% |
| Inorganic-Kinetics | 4 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Materials | 4 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Thermal | 4 | 75.0% | 0.0% | 0.0% | 100.0% |
| Atmospheric-Radical | 4 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Oxidation | 4 | 25.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Solid-Gas | 3 | 33.3% | 0.0% | 0.0% | 100.0% |
| Organic-Substitution | 3 | 66.7% | 66.7% | 66.7% | 100.0% |
| Inorganic-Redox-Precip | 3 | 33.3% | 0.0% | 0.0% | 100.0% |
| Inorganic-Catalysis | 3 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Complexation | 3 | 33.3% | 0.0% | 0.0% | 100.0% |
| Industrial-Reforming | 3 | 66.7% | 0.0% | 0.0% | 100.0% |
| Inorganic-LewisAcidBase | 2 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Dissociation | 2 | 50.0% | 50.0% | 50.0% | 100.0% |
| Organic-Acylation | 2 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-SolidGas | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-ThermalDecomp | 2 | 100.0% | 50.0% | 50.0% | 100.0% |
| Inorganic-Hydrolysis-Redox | 2 | 100.0% | 100.0% | 100.0% | 100.0% |
| Organic-Condensation | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Solvolysis | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Solid-Solid | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Electrochemistry | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Coordination-Redox | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Photochemistry | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Coordination-Organic | 2 | 100.0% | 50.0% | 50.0% | 100.0% |
| Inorganic-Electrochem | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Combustion | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-AcidBase | 2 | 50.0% | 50.0% | 50.0% | 100.0% |
| Environmental-Desulfurization | 2 | 100.0% | 0.0% | 0.0% | 100.0% |
| Industrial-Fertilizer | 2 | 100.0% | 100.0% | 100.0% | 100.0% |
| Analytical-Winkler | 2 | 50.0% | 50.0% | 50.0% | 100.0% |
| Atmospheric-Chemistry | 2 | 50.0% | 50.0% | 50.0% | 100.0% |
| Inorganic-Dehydration | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Industrial-Bayer | 2 | 50.0% | 0.0% | 0.0% | 100.0% |
| Electrochemistry-Battery | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organometallic-Synthesis | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Solubility | 2 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Coordination-Redox | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Amphoteric | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Pyrolysis | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Comproportionation | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Addition | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Catalysis-Carbonylation | 1 | 100.0% | 100.0% | 0.0% | 100.0% |
| Organic-Multicomponent | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Elimination | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Electrolysis | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Dehydrogenation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Oxidation | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Organometallic-Substitution | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Alcoholysis | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Organic-Decarboxylation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Organic-Coord | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Displacement | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Organic-Synthesis | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Geochemistry | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Dehydrogenation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Polymerization | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Nuclear-Reaction | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Coordination-Synthesis | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Thermochemistry | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-HighPressure | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Coordination-Substitution | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Hydration | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Biochemistry-Combustion | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Inorganic-Isotope | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Biochemistry-Redox | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Organic | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Inorganic-Halogenation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Atmospheric-Redox | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Cracking | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organic-Hydrocracking | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Industrial-Metallurgy | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Electrochemistry-Cell | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Biochemistry-Photosynthesis | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Geochemistry-Weathering | 1 | 100.0% | 0.0% | 0.0% | 100.0% |
| Geochemistry-Redox | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Analytical-Mohr | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Analytical-KarlFischer | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Analytical-Titration | 1 | 100.0% | 100.0% | 100.0% | 100.0% |
| Kinetics-GasPhase | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Physical-Dissociation | 1 | 0.0% | 0.0% | 0.0% | 100.0% |
| Organometallic-Exchange | 1 | 0.0% | 0.0% | 0.0% | 100.0% |

## Top Failure Clusters

| Tag | Count | Share |
| --- | ---: | ---: |
| `no_prediction` | 326 | 53.6% |
| `product_miss` | 105 | 17.3% |
| `unbalanced_atoms_charge` | 15 | 2.5% |
| `isomer_miss` | 10 | 1.6% |
| `stoich_diff` | 10 | 1.6% |

## Sample Failed / Interesting Cases (first 40)

| # | Source | Reactants | Expected | Predicted | Mechanism | ΔG | Solvent | Tags |
| ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 1 | `CChO-2015-Prelim:1` | `C#N + [Fe] + [K+] + [K+] + [O-]C(=O)[O-]` | `K + C6FeN6 + H2 + CO2 + H2O` | `C2HNO3` | 亲核加成（CO3 → CHN） | -5.2 | `water` | product_miss |
| 2 | `CChO-2015-Prelim:2` | `[Ag+] + [Ag+] + [O-]S(=O)(=O)[O-] + [S] + O` | `Ag2S + H2O4S` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 9 | `CChO-2015-Prelim:9` | `O=S=O + O` | `O4S + S + H` | `H2O3S` | 酸性硫氧化物水合（O=S=O + H₂O ⇌ H₂SO₃） | -12 | `dmso` | product_miss |
| 12 | `CChO-2015-Prelim:12` | `C` | `C + H2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `toluene` | no_prediction |
| 18 | `CChO-2015-Prelim:18` | `Cl[Sn](Cl)(Cl)Cl + Br[Mg]c1ccccc1` | `C24H20Sn + BrClMg` | `` | 可逆路易斯酸碱配位缔合（无不可逆共价反应） | — | `dcm` | no_prediction |
| 22 | `CChO-2015-Prelim:22` | `C=CC=C + BrBr` | `C4H6Br2` | `C4H6Br2` | 烯烃亲电加成（C=CC=C + BrBr） | -95 | `ccl4` | isomer_miss |
| 29 | `CChO-2016-Prelim:29` | `CO + [C-]#[O+]` | `C2H4O2` | `C2H4O2` | 亲核加成（CH4O → CO） | -46.2 | `neat` | isomer_miss |
| 33 | `CChO-2018-Prelim:33` | `[SiH4] + N` | `HN4Si3 + H2` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 35 | `CChO-2018-Prelim:35` | `O=[Ge]=O + O=PO` | `Ge + HO3P + H2O` | `GeHO4P` | 前线轨道极性成键（GeO2 HOMO #1 → HO2P LUM | -65 | `dmso` | product_miss |
| 37 | `CChO-2018-Prelim:37` | `II + [HH]` | `HI` | `` | 催化/高温还原氧化还原（II 氧化 [HH]，ΔE° ≈ +0. | -104.2 | `neat` | no_prediction |
| 39 | `CChO-2019-Final:39` | `O=Cc1ccccc1 + CC(=O)CC(=O)OC + CC(=O)CC(=O)OC + N` | `C17H19NO4 + H2O` | `C12H12O3 + H2O` | Knoevenagel 缩合（C7H6O + C5H8O3） | -44 | `dcm` | stoich_diff:4 |
| 40 | `CChO-2019-Final:40` | `O[Ca]O + [S]` | `Ca + S + O3S2 + H2O` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 44 | `CChO-2020-Prelim:44` | `[NH4+] + [O-][N+](=O)[O-]` | `NO2 + N2 + H2O` | `H3N + HNO3` | 阳离子酸碱质子转移（H4N + NO3） | -45 | `water` | product_miss |
| 45 | `CChO-2020-Prelim:45` | `[Cu+2] + [Cu+2] + [OH-] + [OH-] + [O-]C(=O)[O-] + [HH]` | `Cu + H2O + CO2` | `CCuO3` | 离子复分解沉淀（Cu2+ + CO3^2- → CuCO₃↓ ( | -48 | `neat` | product_miss |
| 46 | `CChO-2020-Prelim:46` | `[Cu+2] + [Cu+2] + [OH-] + [OH-] + [O-]C(=O)[O-] + [C-]#[O+]` | `Cu + CO2 + H2O` | `Cu + H2O + CO2` | 还原性气体还原碱式盐/金属离子（Cu + CO → Cu + H | -145 | `neat` | unbalanced_atoms_charge:4 |
| 49 | `CChO-2021-Prelim:49` | `[Ga] + Cl[As](Cl)Cl + [HH]` | `AsGa + ClH` | `` | 未命中确定基元反应（超出适用域） | — | `neat` | no_prediction |
| 60 | `CChO-2021-Final:60` | `[Na+] + [NH2-] + P` | `Na + H2P + H3N` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 62 | `IChO-2016-Tbilisi:62` | `FNF + FNF` | `F2N2 + FH` | `F2N2 + FH` | 二卤代胺脱卤化氢偶联（2 F2HN → F2N2 + FH） | -58 | `dmso` | stoich_diff:2 |
| 69 | `IChO-2019-Paris:69` | `O` | `H2 + O2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmso` | no_prediction |
| 72 | `CChO-2005-Final:72` | `OI(O)(O)(O)(O)=O + [I-] + [I-] + [H+]` | `I2 + IO3 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 73 | `CChO-2005-Final:73` | `CO` | `CH2O + H2` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmso` | no_prediction |
| 75 | `CChO-2005-Final:75` | `[HH] + [HH] + O=O` | `H2O` | `` | 未命中确定基元反应（超出适用域） | — | `neat` | no_prediction |
| 76 | `CChO-2005-Final:76` | `[Ag] + [Ag] + [Ag] + [Ag] + O=O` | `Ag2O` | `` | 未命中确定基元反应（超出适用域） | — | `neat` | no_prediction |
| 77 | `CChO-2006-Final:77` | `[Fe+2] + [O-][W](=O)(=O)[O-] + [Fe+2] + [O-][W](=O)(=O)[O-] ` | `Na + O4W + Fe2O3 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 78 | `CChO-2006-Final:78` | `[Mn+2] + [O-][W](=O)(=O)[O-] + [Mn+2] + [O-][W](=O)(=O)[O-] ` | `Na + O4W + MnO2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 79 | `CChO-2006-Final:79` | `[Na+] + [Na+] + [O-][W](=O)(=O)[O-] + Cl + Cl` | `H2O4W + Na + Cl` | `Cl2 + Cl2W + H2O` | 高价含氧金属酸盐氧化氢卤酸制卤素单质（O4W + HCl → C | -240 | `water` | product_miss, unbalanced_atoms_charge:7 |
| 80 | `CChO-2006-Final:80` | `O[W](=O)(=O)O` | `O3W + H2O` | `` | 单组分当前条件稳定（未发生分解或溶剂反应） | — | `dmso` | no_prediction |
| 81 | `CChO-2006-Final:81` | `O=[W](=O)=O + O=[W](=O)=O + [C] + [C] + [C]` | `W + CO2` | `` | 未命中确定基元反应（超出适用域） | — | `toluene` | no_prediction |
| 83 | `CChO-2006-Final:83` | `OP(=O)(O)P(=O)(O)O + O` | `H3O4P + H3O3P` | `` | 未命中高确定度自发路径 | — | `dmso` | no_prediction |
| 84 | `CChO-2006-Final:84` | `[P] + [P] + [Na+] + [O-]Cl + [Na+] + [O-]Cl` | `Na + H2O6P2 + Cl` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 85 | `CChO-2006-Final:85` | `O=[Mn]O + O=[Mn]O` | `Mn2O3 + H2O` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
| 86 | `CChO-2006-Final:86` | `O=[Mn]O[Mn]=O + [O-]C(=O)C(=O)[O-] + [H+] + [H+] + [H+] + [H` | `Mn + CO2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `acetonitrile` | no_prediction |
| 88 | `CChO-2006-Final:88` | `[O-][Mn](=O)(=O)=O + [O-][Mn](=O)(=O)=O + [O-]C(=O)C(=O)[O-]` | `Mn + CO2 + H2O` | `` | 未命中确定基元反应（超出适用域） | — | `acetonitrile` | no_prediction |
| 89 | `CChO-2006-Final:89` | `[Ca+2] + [O-]C(=O)[O-] + [Ca+2] + [O-]C(=O)[O-] + [Mg+2]` | `Ca + Mg + CO3` | `CCaO3` | 离子复分解沉淀（Ca2+ + CO3^2- → CaCO₃↓ ( | -48 | `water` | product_miss |
| 90 | `CChO-2006-Final:90` | `[Mg+2] + [OH-] + [OH-] + [Ca+2] + [OH-] + [OH-]` | `Mg + CHO3 + Ca + CO3 + H2O` | `H2MgO2` | 离子复分解沉淀（Mg2+ + OH- → Mg(OH)₂↓ (白 | -48 | `water` | product_miss |
| 92 | `CChO-2007-Prelim:92` | `[Si] + [OH-] + [OH-] + [OH-] + [OH-]` | `O4Si + H2` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 93 | `CChO-2007-Prelim:93` | `[O-][Si]([O-])([O-])[O-] + O + O + O + O` | `H4O4Si + HO` | `` | 未命中确定基元反应（超出适用域） | — | `water` | no_prediction |
| 96 | `CChO-2007-Prelim:96` | `[Ag+] + [O-][N+](=O)[O-] + [Na+] + [Cl-]` | `Ag + Cl + Na + NO3` | `AgCl` | 离子复分解沉淀（Ag+ + Cl- → AgCl↓ (白色沉淀) | -48 | `water` | product_miss |
| 97 | `CChO-2007-Prelim:97` | `[NH4+] + [S-]C#N + [Ag+] + [O-][N+](=O)[O-]` | `Ag + CNS + H4N + NO3` | `H3N + CHNS` | 阳离子酸碱质子转移（H4N + CNS） | -45 | `water` | product_miss |
| 98 | `CChO-2007-Prelim:98` | `[Fe+3] + [S-]C#N` | `CFeNS` | `` | 未命中高确定度自发路径 | — | `water` | no_prediction |
