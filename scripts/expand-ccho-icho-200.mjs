import fs from 'fs';

const file = 'benchmarks/ccho_icho_20y.jsonl';
const existingLines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(0, 60);
const existing = existingLines.map((l) => JSON.parse(l));

const extra = [
  // === Pericyclic & Rearrangements (18) ===
  ['CChO-Dev', 'Pericyclic', 'Diels-Alder: 1,3-butadiene + maleic anhydride (CChO)', 'C=CC=C.O=C1OC(=O)C=C1>>O=C1OC(=O)C2CC=CCC12'],
  ['CChO-Dev', 'Pericyclic', 'Diels-Alder: cyclopentadiene + methyl vinyl ketone (CChO)', 'C1=CCC=C1.CC(=O)C=C>>CC(=O)C1CC2C=CC1C2'],
  ['CChO-Dev', 'Pericyclic', 'Diels-Alder: 1,3-butadiene + p-benzoquinone (IChO)', 'C=CC=C.O=C1C=CC(=O)C=C1>>O=C1C=CC(=O)C2CC=CCC12'],
  ['CChO-Dev', 'Pericyclic', 'Diels-Alder: 2,3-dimethyl-1,3-butadiene + acrylonitrile (CChO)', 'CC(=C)C(C)=C.C=CC#N>>CC1=C(C)CCC(C#N)C1'],
  ['CChO-Dev', 'Pericyclic', 'Diels-Alder: cyclopentadiene + DMAD (IChO)', 'C1=CCC=C1.COC(=O)C#CC(=O)OC>>COC(=O)C1=C(C(=O)OC)C2C=CC1C2'],
  ['CChO-Dev', 'Pericyclic', 'Huisgen 1,3-dipolar: benzyl azide + methyl propiolate (IChO)', '[N-]=[N+]=NCc1ccccc1.COC(=O)C#C>>COC(=O)c1cn(Cc2ccccc2)nn1'],
  ['CChO-Dev', 'Pericyclic', 'Nitrile oxide 1,3-dipolar: benzonitrile oxide + styrene (IChO)', '[O-][N+]#Cc1ccccc1.C=Cc1ccccc1>>c1ccc(C2CC(c3ccccc3)=NO2)cc1'],
  ['CChO-Dev', 'Rearrangement', 'Claisen rearrangement: allyl 4-methylphenyl ether (CChO)', 'C=CCOc1ccc(C)cc1>>C=CCc1cc(C)ccc1O'],
  ['CChO-Dev', 'Rearrangement', 'Cope rearrangement: 3-methyl-1,5-hexadiene (IChO)', 'C=CCC(C)C=C>>CC=CCCC=C'],
  ['CChO-Dev', 'Rearrangement', 'Beckmann rearrangement: acetophenone oxime + H+ (CChO)', 'CC(=NO)c1ccccc1.[H+]>>CC(=O)Nc1ccccc1'],
  ['CChO-Dev', 'Rearrangement', 'Pinacol rearrangement: pinacol + H+ (CChO)', 'CC(C)(O)C(C)(C)O.[H+]>>CC(=O)C(C)(C)C.O'],
  ['CChO-Dev', 'Rearrangement', 'Hofmann rearrangement: benzamide + Br2 + OH- (IChO)', 'NC(=O)c1ccccc1.BrBr.[OH-]>>Nc1ccccc1.O=C([O-])[O-].[Br-].O'],
  ['CChO-Dev', 'Rearrangement', 'Benzilic acid rearrangement: benzil + OH- (IChO)', 'O=C(c1ccccc1)C(=O)c1ccccc1.[OH-]>>O=C([O-])C(O)(c1ccccc1)c1ccccc1'],
  ['CChO-Dev', 'Rearrangement', 'Fries rearrangement: phenyl acetate + AlCl3 (CChO)', 'CC(=O)Oc1ccccc1.Cl[Al](Cl)Cl>>CC(=O)c1ccc(O)cc1'],
  ['IChO-Heldout', 'Pericyclic', 'Diels-Alder: 1,3-cyclohexadiene + maleic anhydride (IChO)', 'C1=CCCC=C1.O=C1OC(=O)C=C1>>O=C1OC(=O)C2C1C1CCC2C=C1'],
  ['IChO-Heldout', 'Pericyclic', 'Diels-Alder: isoprene + acrolein (para) (IChO)', 'C=C(C)C=C.C=CC=O>>CC1=CCC(C=O)CC1'],
  ['IChO-Heldout', 'Rearrangement', 'Beckmann rearrangement: cyclopentanone oxime + H+ (IChO)', 'ON=C1CCCC1.[H+]>>O=C1CCCCN1'],
  ['IChO-Heldout', 'Rearrangement', 'Baeyer-Villiger: cyclopentanone + mCPBA (IChO)', 'O=C1CCCC1.O=C(OO)c1cccc(Cl)c1>>O=C1CCCCO1.O=C(O)c1cccc(Cl)c1'],

  // === Carbonyl & C-C Bond Construction (28) ===
  ['CChO-Dev', 'Carbonyl', 'Claisen condensation: ethyl acetate self-condensation (EtO-) (CChO)', 'CCOC(C)=O.CCOC(C)=O.CC[O-]>>CCOC(=O)CC(C)=O.CCO'],
  ['CChO-Dev', 'Carbonyl', 'Dieckmann cyclization: diethyl adipate (EtO-) (IChO)', 'CCOC(=O)CCCCC(=O)OCC.CC[O-]>>CCOC(=O)C1CCCC1=O.CCO'],
  ['CChO-Dev', 'Carbonyl', 'Knoevenagel condensation: benzaldehyde + dimethyl malonate (base) (CChO)', 'O=Cc1ccccc1.COC(=O)CC(=O)OC.C1CCNCC1>>COC(=O)C(=Cc1ccccc1)C(=O)OC.O'],
  ['CChO-Dev', 'Carbonyl', 'Knoevenagel condensation: benzaldehyde + malononitrile (base) (CChO)', 'O=Cc1ccccc1.N#CCC#N.C1CCNCC1>>N#CC(=Cc1ccccc1)C#N.O'],
  ['CChO-Dev', 'Carbonyl', 'Michael addition: ethyl acetoacetate + methyl acrylate (base) (CChO)', 'CCOC(=O)CC(C)=O.COC(=O)C=C.CC[O-]>>CCOC(=O)C(CCC(=O)OC)C(C)=O'],
  ['CChO-Dev', 'Carbonyl', 'Michael addition: diethyl malonate + acrylonitrile (base) (CChO)', 'CCOC(=O)CC(=O)OCC.C=CC#N.CC[O-]>>CCOC(=O)C(CCC#N)C(=O)OCC'],
  ['CChO-Dev', 'Carbonyl', 'Aldol condensation: benzaldehyde + acetophenone (OH-) (CChO)', 'O=Cc1ccccc1.CC(=O)c1ccccc1.[OH-]>>O=C(C=Cc1ccccc1)c1ccccc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Aldol condensation: 4-chlorobenzaldehyde + acetone (OH-) (CChO)', 'O=Cc1ccc(Cl)cc1.CC(=O)C.[OH-]>>CC(=O)C=Cc1ccc(Cl)cc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Cannizzaro reaction: benzaldehyde + OH- (CChO)', 'O=Cc1ccccc1.O=Cc1ccccc1.[OH-]>>O=C([O-])c1ccccc1.OCc1ccccc1'],
  ['CChO-Dev', 'Carbonyl', 'Enamine formation: cyclohexanone + pyrrolidine (CChO)', 'O=C1CCCCC1.C1CCNC1>>C1CCC(=C1)N2CCCC2.O'],
  ['CChO-Dev', 'Carbonyl', 'Hydrazone formation: benzaldehyde + phenylhydrazine (CChO)', 'O=Cc1ccccc1.NNc1ccccc1>>c1ccc(C=NNc2ccccc2)cc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Imine formation: acetone + butylamine (CChO)', 'CC(=O)C.CCCCN>>CCCCN=C(C)C.O'],
  ['CChO-Dev', 'Carbonyl', 'Oxime formation: acetophenone + hydroxylamine (CChO)', 'CC(=O)c1ccccc1.NO>>CC(=NO)c1ccccc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Acetal formation: benzaldehyde + ethylene glycol (H+) (CChO)', 'O=Cc1ccccc1.OCCO.[H+]>>c1ccc(C2OCCO2)cc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Fischer esterification: benzoic acid + methanol (H+) (CChO)', 'O=C(O)c1ccccc1.CO.[H+]>>COC(=O)c1ccccc1.O'],
  ['CChO-Dev', 'Carbonyl', 'Ester aminolysis: methyl benzoate + methylamine (CChO)', 'COC(=O)c1ccccc1.CN>>CNC(=O)c1ccccc1.CO'],
  ['CChO-Dev', 'Carbonyl', 'Acyl chloride + amine: acetyl chloride + benzylamine (CChO)', 'CC(=O)Cl.NCc1ccccc1>>CC(=O)NCc1ccccc1.Cl'],
  ['CChO-Dev', 'Carbonyl', 'Anhydride + amine: phthalic anhydride + aniline (IChO)', 'O=C1OC(=O)c2ccccc12.Nc1ccccc1>>O=C(O)c1ccccc1C(=O)Nc1ccccc1'],
  ['CChO-Dev', 'Carbonyl', 'Grignard carboxylation: PhMgBr + CO2 (CChO)', 'Br[Mg]c1ccccc1.O=C=O>>O=C([O-])c1ccccc1.[Mg+2].[Br-]'],
  ['CChO-Dev', 'Carbonyl', 'Michaelis-Arbuzov: triethyl phosphite + benzyl bromide (IChO)', 'CCOP(OCC)OCC.BrCc1ccccc1>>CCOP(=O)(Cc1ccccc1)OCC.CCBr'],
  ['IChO-Heldout', 'Carbonyl', 'Wittig olefination: 4-methoxybenzaldehyde + Ph3P=CH2 (IChO)', 'COc1ccc(C=O)cc1.[CH2-][P+](c1ccccc1)(c1ccccc1)c1ccccc1>>C=Cc1ccc(OC)cc1'],
  ['IChO-Heldout', 'Carbonyl', 'Aldol condensation: furfural + acetone (OH-) (IChO)', 'O=Cc1ccco1.CC(=O)C.[OH-]>>CC(=O)C=Cc1ccco1.O'],
  ['IChO-Heldout', 'Carbonyl', 'Fischer esterification: propionic acid + ethanol (H+) (IChO)', 'CCC(=O)O.CCO.[H+]>>CCOC(=O)CC.O'],
  ['IChO-Heldout', 'Carbonyl', 'Ester saponification: methyl acetate + OH- (CChO)', 'COC(C)=O.[OH-]>>CC(=O)[O-].CO'],
  ['IChO-Heldout', 'Carbonyl', 'Acyl chloride + phenol: benzoyl chloride + phenol (IChO)', 'O=C(Cl)c1ccccc1.Oc1ccccc1>>O=C(Oc1ccccc1)c1ccccc1.Cl'],
  ['IChO-Heldout', 'Carbonyl', 'Anhydride + alcohol: acetic anhydride + ethanol (CChO)', 'CC(=O)OC(C)=O.CCO>>CCOC(C)=O.CC(=O)O'],
  ['IChO-Heldout', 'Carbonyl', 'Oxime formation: benzaldehyde + hydroxylamine (IChO)', 'O=Cc1ccccc1.NO>>ON=Cc1ccccc1.O'],
  ['IChO-Heldout', 'Carbonyl', 'Michael addition: dimethyl malonate + acrylonitrile (MeO-) (IChO)', 'COC(=O)CC(=O)OC.C=CC#N.C[O-]>>COC(=O)C(CCC#N)C(=O)OC'],

  // === Substitution, Elimination & Addition (26) ===
  ['CChO-Dev', 'Substitution', 'SN2: benzyl bromide + thiophenolate (CChO)', 'BrCc1ccccc1.[S-]c1ccccc1>>c1ccc(CSc2ccccc2)cc1.[Br-]'],
  ['CChO-Dev', 'Substitution', 'SN2: 1-bromopropane + acetylide (CChO)', 'CCCBr.C#[C-]>>CCCC#C.[Br-]'],
  ['CChO-Dev', 'Substitution', 'SN2: iodomethane + diethylamine (CChO)', 'CI.CCNCC>>CCN(C)CC.I'],
  ['CChO-Dev', 'Substitution', 'SN2: ethyl tosylate + CN- (IChO)', 'CCOS(=O)(=O)c1ccc(C)cc1.[C-]#N>>CCC#N.Cc1ccc(S(=O)(=O)[O-])cc1'],
  ['CChO-Dev', 'Substitution', 'Williamson ether: ethoxide + 1-bromobutane (CChO)', 'CC[O-].CCCCBr>>CCCCOCC.[Br-]'],
  ['CChO-Dev', 'Substitution', 'Alcohol chlorination: benzyl alcohol + SOCl2 (CChO)', 'OCc1ccccc1.O=S(Cl)Cl>>ClCc1ccccc1.O=S=O.Cl'],
  ['CChO-Dev', 'Substitution', 'SNAr: 2-chloropyridine + piperidine (IChO)', 'Clc1ccccn1.C1CCNCC1>>c1ccn(C2CCCCC2)cc1.Cl'],
  ['CChO-Dev', 'Substitution', 'SNAr: 1-fluoro-2-nitrobenzene + methoxide (IChO)', 'Fc1ccccc1[N+](=O)[O-].C[O-]>>COc1ccccc1[N+](=O)[O-].[F-]'],
  ['CChO-Dev', 'Substitution', 'SNAr: 4-chlorobenzonitrile + thiophenolate (IChO)', 'N#Cc1ccc(Cl)cc1.[S-]c1ccccc1>>N#Cc1ccc(Sc2ccccc2)cc1.[Cl-]'],
  ['CChO-Dev', 'Substitution', 'Epoxide opening (base): ethylene oxide + PhS- (CChO)', 'C1CO1.[S-]c1ccccc1>>[O-]CCSc1ccccc1'],
  ['CChO-Dev', 'Substitution', 'Epoxide opening (acid): propylene oxide + HBr (CChO)', 'CC1CO1.Br>>CC(Br)CO'],
  ['CChO-Dev', 'Elimination', 'E2 Zaitsev: 2-bromobutane + ethoxide (CChO)', 'CCC(C)Br.CC[O-]>>CC=CC.CCO.[Br-]'],
  ['CChO-Dev', 'Elimination', 'E2 Hofmann: 2-bromobutane + tert-butoxide (IChO)', 'CCC(C)Br.CC(C)(C)[O-]>>C=CCC.CC(C)(C)O.[Br-]'],
  ['CChO-Dev', 'Elimination', 'E2: bromocyclohexane + tert-butoxide (CChO)', 'BrC1CCCCC1.CC(C)(C)[O-]>>C1=CCCCC1.CC(C)(C)O.[Br-]'],
  ['CChO-Dev', 'Elimination', 'Alcohol dehydration: cyclohexanol + H+ (CChO)', 'OC1CCCCC1.[H+]>>C1=CCCCC1.O'],
  ['CChO-Dev', 'Addition', 'Alkene HBr addition: styrene + HBr (CChO)', 'C=Cc1ccccc1.Br>>CC(Br)c1ccccc1'],
  ['CChO-Dev', 'Addition', 'Alkene Cl2 addition: propene + Cl2 (CChO)', 'CC=C.ClCl>>CC(Cl)CCl'],
  ['CChO-Dev', 'Addition', 'Alkene Br2/H2O halohydrin: propene + Br2 + H2O (CChO)', 'CC=C.BrBr.O>>CC(O)CBr.Br'],
  ['CChO-Dev', 'Addition', 'Alkene hydration: cyclohexene + H2O (H+) (CChO)', 'C1=CCCCC1.O.[H+]>>OC1CCCCC1'],
  ['CChO-Dev', 'Addition', 'Alkyne HBr addition: phenylacetylene + HBr (CChO)', 'C#Cc1ccccc1.Br>>C=C(Br)c1ccccc1'],
  ['IChO-Heldout', 'Substitution', 'SN2: benzyl chloride + CN- (CChO)', 'ClCc1ccccc1.[C-]#N>>N#CCc1ccccc1.[Cl-]'],
  ['IChO-Heldout', 'Substitution', 'SN2: 1-iodopropane + N3- (IChO)', 'CCCI.[N-]=[N+]=[N-]>>CCCN=[N+]=[N-].[I-]'],
  ['IChO-Heldout', 'Substitution', 'SNAr: 2,4-dinitrofluorobenzene + methylamine (Sanger, IChO)', 'Fc1ccc([N+](=O)[O-])cc1[N+](=O)[O-].CN>>CNc1ccc([N+](=O)[O-])cc1[N+](=O)[O-].F'],
  ['IChO-Heldout', 'Substitution', 'Epoxide opening (base): styrene oxide + MeO- (IChO)', 'c1ccc(C2CO2)cc1.C[O-]>>COC[C@H]([O-])c1ccccc1'],
  ['IChO-Heldout', 'Addition', 'Alkene epoxidation: 1-methylcyclohexene + mCPBA (IChO)', 'CC1=CCCCC1.O=C(OO)c1cccc(Cl)c1>>CC12CCCCC1O2.O=C(O)c1cccc(Cl)c1'],
  ['IChO-Heldout', 'Addition', 'Alkene bromination: styrene + Br2 (CChO)', 'C=Cc1ccccc1.BrBr>>BrCC(Br)c1ccccc1'],

  // === Aromatic & Heterocycles (18) ===
  ['CChO-Dev', 'Aromatic', 'SEAr chlorination: benzene + Cl2 (FeCl3) (CChO)', 'c1ccccc1.ClCl.Cl[Fe](Cl)Cl>>Clc1ccccc1.Cl'],
  ['CChO-Dev', 'Aromatic', 'SEAr nitration: benzene + HNO3 (H2SO4) (CChO)', 'c1ccccc1.O=[N+]([O-])O.O=S(=O)(O)O>>O=[N+]([O-])c1ccccc1.O'],
  ['CChO-Dev', 'Aromatic', 'SEAr nitration: anisole + HNO3 (H2SO4) (CChO)', 'COc1ccccc1.O=[N+]([O-])O.O=S(=O)(O)O>>COc1ccc([N+](=O)[O-])cc1.O'],
  ['CChO-Dev', 'Aromatic', 'SEAr nitration: chlorobenzene + HNO3 (H2SO4) (CChO)', 'Clc1ccccc1.O=[N+]([O-])O.O=S(=O)(O)O>>O=[N+]([O-])c1ccc(Cl)cc1.O'],
  ['CChO-Dev', 'Aromatic', 'SEAr nitration: nitrobenzene + HNO3 (H2SO4) (meta, CChO)', 'O=[N+]([O-])c1ccccc1.O=[N+]([O-])O.O=S(=O)(O)O>>O=[N+]([O-])c1cccc([N+](=O)[O-])c1.O'],
  ['CChO-Dev', 'Aromatic', 'SEAr bromination: anisole + Br2 (FeBr3) (CChO)', 'COc1ccccc1.BrBr.Br[Fe](Br)Br>>COc1ccc(Br)cc1.Br'],
  ['CChO-Dev', 'Aromatic', 'SEAr bromination: thiophene + Br2 (CChO)', 'c1ccsc1.BrBr>>Brc1cccs1.Br'],
  ['CChO-Dev', 'Aromatic', 'SEAr sulfonation: benzene + H2SO4 (SO3) (CChO)', 'c1ccccc1.O=S(=O)=O>>O=S(=O)(O)c1ccccc1'],
  ['CChO-Dev', 'Aromatic', 'Friedel-Crafts acylation: benzene + acetyl chloride (AlCl3) (CChO)', 'c1ccccc1.CC(=O)Cl.Cl[Al](Cl)Cl>>CC(=O)c1ccccc1.Cl'],
  ['CChO-Dev', 'Aromatic', 'Friedel-Crafts acylation: benzene + benzoyl chloride (AlCl3) (CChO)', 'c1ccccc1.O=C(Cl)c1ccccc1.Cl[Al](Cl)Cl>>O=C(c1ccccc1)c1ccccc1.Cl'],
  ['CChO-Dev', 'Aromatic', 'Friedel-Crafts alkylation: benzene + tert-butyl chloride (AlCl3) (CChO)', 'c1ccccc1.CC(C)(C)Cl.Cl[Al](Cl)Cl>>CC(C)(C)c1ccccc1.Cl'],
  ['CChO-Dev', 'Heterocycle', 'Pyrazole synthesis: acetylacetone + hydrazine (IChO)', 'CC(=O)CC(C)=O.NN>>Cc1cc(C)[nH]n1.O'],
  ['CChO-Dev', 'Heterocycle', 'Isoxazole synthesis: acetylacetone + hydroxylamine (IChO)', 'CC(=O)CC(C)=O.NO>>Cc1cc(C)on1.O'],
  ['CChO-Dev', 'Heterocycle', 'Quinoxaline synthesis: o-phenylenediamine + glyoxal (IChO)', 'Nc1ccccc1N.O=CC=O>>c1ccc2nccnc2c1.O'],
  ['IChO-Heldout', 'Aromatic', 'SEAr bromination: toluene + Br2 (FeBr3) (IChO)', 'Cc1ccccc1.BrBr.Br[Fe](Br)Br>>Cc1ccc(Br)cc1.Br'],
  ['IChO-Heldout', 'Aromatic', 'SEAr chlorination: anisole + Cl2 (FeCl3) (IChO)', 'COc1ccccc1.ClCl.Cl[Fe](Cl)Cl>>COc1ccc(Cl)cc1.Cl'],
  ['IChO-Heldout', 'Aromatic', 'Friedel-Crafts acylation: chlorobenzene + acetyl chloride (AlCl3) (IChO)', 'Clc1ccccc1.CC(=O)Cl.Cl[Al](Cl)Cl>>CC(=O)c1ccc(Cl)cc1.Cl'],
  ['IChO-Heldout', 'Heterocycle', 'Benzimidazole synthesis: o-phenylenediamine + formic acid (IChO)', 'Nc1ccccc1N.O=CO>>c1ccc2[nH]cnc2c1.O'],

  // === Organic Redox & Organometallics (18) ===
  ['CChO-Dev', 'Redox_Organic', 'Catalytic hydrogenation: cyclohexene + H2 (Pd) (CChO)', 'C1=CCCCC1.[H][H].[Pd]>>C1CCCCC1'],
  ['CChO-Dev', 'Redox_Organic', 'Catalytic hydrogenation: 4-nitrotoluene + H2 (Pd) (CChO)', 'Cc1ccc([N+](=O)[O-])cc1.[H][H].[Pd]>>Cc1ccc(N)cc1.O'],
  ['CChO-Dev', 'Redox_Organic', 'Catalytic hydrogenation: diphenylacetylene + H2 (Pd) (IChO)', 'c1ccc(C#Cc2ccccc2)cc1.[H][H].[Pd]>>c1ccc(CCc2ccccc2)cc1'],
  ['CChO-Dev', 'Redox_Organic', 'Catalytic hydrogenation: benzonitrile + H2 (Pd) (IChO)', 'N#Cc1ccccc1.[H][H].[Pd]>>NCc1ccccc1'],
  ['CChO-Dev', 'Redox_Organic', 'NaBH4 chemoselective reduction: ethyl acetoacetate + BH4- (IChO)', 'CCOC(=O)CC(C)=O.[BH4-]>>CCOC(=O)CC(C)O'],
  ['CChO-Dev', 'Redox_Organic', 'NaBH4 reduction: cyclohexanone + BH4- (CChO)', 'O=C1CCCCC1.[BH4-]>>OC1CCCCC1'],
  ['CChO-Dev', 'Redox_Organic', 'Sulfide oxidation: thioanisole + H2O2 (CChO)', 'CSc1ccccc1.OO>>C[S+]([O-])c1ccccc1.O'],
  ['CChO-Dev', 'Redox_Organic', 'Thiol oxidation to disulfide: thiophenol + I2 (IChO)', 'Sc1ccccc1.Sc1ccccc1.II>>c1ccc(SSc2ccccc2)cc1.I'],
  ['CChO-Dev', 'Redox_Organic', 'Baeyer-Villiger: 4-methoxyacetophenone + mCPBA (IChO)', 'COc1ccc(C(C)=O)cc1.O=C(OO)c1cccc(Cl)c1>>COc1ccc(OC(C)=O)cc1.O=C(O)c1cccc(Cl)c1'],
  ['CChO-Dev', 'CrossCoupling', 'Suzuki coupling: 4-bromotoluene + phenylboronic acid (Pd, base) (CChO)', 'Cc1ccc(Br)cc1.OB(O)c1ccccc1.[Pd].O=C([O-])[O-]>>Cc1ccc(-c2ccccc2)cc1'],
  ['CChO-Dev', 'CrossCoupling', 'Suzuki coupling: 2-bromopyridine + phenylboronic acid (Pd, base) (IChO)', 'Brc1ccccn1.OB(O)c1ccccc1.[Pd].O=C([O-])[O-]>>c1ccc(-c2ccccn2)cc1'],
  ['CChO-Dev', 'CrossCoupling', 'Heck coupling: iodobenzene + methyl acrylate (Pd, base) (IChO)', 'Ic1ccccc1.COC(=O)C=C.[Pd].CCN(CC)CC>>COC(=O)C=Cc1ccccc1'],
  ['CChO-Dev', 'CrossCoupling', 'Sonogashira coupling: iodobenzene + phenylacetylene (Pd, Cu, base) (IChO)', 'Ic1ccccc1.C#Cc1ccccc1.[Pd].[Cu]I.CCN(CC)CC>>c1ccc(C#Cc2ccccc2)cc1'],
  ['CChO-Dev', 'CrossCoupling', 'Buchwald-Hartwig: 4-bromotoluene + aniline (Pd, t-BuO-) (IChO)', 'Cc1ccc(Br)cc1.Nc1ccccc1.[Pd].CC(C)(C)[O-]>>Cc1ccc(Nc2ccccc2)cc1'],
  ['IChO-Heldout', 'Redox_Organic', 'Catalytic hydrogenation: 1-octene + H2 (Pd) (CChO)', 'C=CCCCCCC.[H][H].[Pd]>>CCCCCCCC'],
  ['IChO-Heldout', 'Redox_Organic', 'Catalytic nitro reduction: 4-chloronitrobenzene + H2 (Pd) (IChO)', 'O=[N+]([O-])c1ccc(Cl)cc1.[H][H].[Pd]>>Nc1ccc(Cl)cc1.O'],
  ['IChO-Heldout', 'CrossCoupling', 'Suzuki coupling: iodobenzene + 4-methoxyphenylboronic acid (Pd, base) (IChO)', 'Ic1ccccc1.COc1ccc(B(O)O)cc1.[Pd].O=C([O-])[O-]>>COc1ccc(-c2ccccc2)cc1'],
  ['IChO-Heldout', 'CrossCoupling', 'Heck coupling: bromobenzene + styrene (Pd, base) (IChO)', 'Brc1ccccc1.C=Cc1ccccc1.[Pd].CCN(CC)CC>>c1ccc(C=Cc2ccccc2)cc1'],

  // === Inorganic Redox, Main-Group, Coordination & Precipitation (32) ===
  ['CChO-Dev', 'Inorganic_Redox', 'Halogen disproportionation: Br2 + OH- -> Br- + BrO- + H2O (CChO)', 'BrBr.[OH-]>>[Br-].[O-]Br.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Halogen displacement: Cl2 + Br- -> Cl- + Br2 (CChO)', 'ClCl.[Br-]>>[Cl-].BrBr'],
  ['CChO-Dev', 'Inorganic_Redox', 'Halogen displacement: Cl2 + I- -> Cl- + I2 (CChO)', 'ClCl.[I-]>>[Cl-].II'],
  ['CChO-Dev', 'Inorganic_Redox', 'Halogen displacement: Br2 + I- -> Br- + I2 (CChO)', 'BrBr.[I-]>>[Br-].II'],
  ['CChO-Dev', 'Inorganic_Redox', 'Iodometry comproportionation: IO3- + I- + H+ -> I2 + H2O (CChO)', 'O=I(=O)[O-].[I-].[H+]>>II.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Bromate comproportionation: BrO3- + Br- + H+ -> Br2 + H2O (CChO)', 'O=Br(=O)[O-].[Br-].[H+]>>BrBr.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Hypochlorite + iodide: ClO- + I- + H+ -> Cl- + I2 + H2O (CChO)', '[O-]Cl.[I-].[H+]>>[Cl-].II.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Permanganate + oxalate: MnO4- + C2O4^2- + H+ -> Mn2+ + CO2 + H2O (CChO)', 'O=[Mn](=O)(=O)[O-].O=C([O-])C(=O)[O-].[H+]>>[Mn+2].O=C=O.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Permanganate + H2O2: MnO4- + H2O2 + H+ -> Mn2+ + O2 + H2O (CChO)', 'O=[Mn](=O)(=O)[O-].OO.[H+]>>[Mn+2].O=O.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Permanganate + iodide: MnO4- + I- + H+ -> Mn2+ + I2 + H2O (CChO)', 'O=[Mn](=O)(=O)[O-].[I-].[H+]>>[Mn+2].II.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Permanganate + sulfite: MnO4- + SO3^2- + H+ -> Mn2+ + SO4^2- + H2O (CChO)', 'O=[Mn](=O)(=O)[O-].O=S([O-])[O-].[H+]>>[Mn+2].O=S(=O)([O-])[O-].O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Dichromate + iodide: Cr2O7^2- + I- + H+ -> Cr3+ + I2 + H2O (CChO)', 'O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-].[I-].[H+]>>[Cr+3].II.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Dichromate + sulfite: Cr2O7^2- + SO3^2- + H+ -> Cr3+ + SO4^2- + H2O (CChO)', 'O=[Cr](=O)([O-])O[Cr](=O)(=O)[O-].O=S([O-])[O-].[H+]>>[Cr+3].O=S(=O)([O-])[O-].O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Ferric + iodide: Fe3+ + I- -> Fe2+ + I2 (CChO)', '[Fe+3].[I-]>>[Fe+2].II'],
  ['CChO-Dev', 'Inorganic_Redox', 'Hydrogen peroxide + iodide: H2O2 + I- + H+ -> I2 + H2O (CChO)', 'OO.[I-].[H+]>>II.O'],
  ['CChO-Dev', 'Inorganic_Redox', 'Iodine + sulfite: I2 + SO3^2- + H2O -> I- + SO4^2- + H+ (CChO)', 'II.O=S([O-])[O-].O>>[I-].O=S(=O)([O-])[O-].[H+]'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Metal + acid: Zn + H+ -> Zn2+ + H2 (CChO)', '[Zn].[H+]>>[Zn+2].[H][H]'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Metal + acid: Fe + H+ -> Fe2+ + H2 (CChO)', '[Fe].[H+]>>[Fe+2].[H][H]'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Amphoteric metal: Zn + OH- + H2O -> [Zn(OH)4]2- + H2 (CChO)', '[Zn].[OH-].O>>O[Zn-2](O)(O)O.[H][H]'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Carbonate + acid: CO3^2- + H+ -> CO2 + H2O (CChO)', 'O=C([O-])[O-].[H+]>>O=C=O.O'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Bicarbonate + acid: HCO3- + H+ -> CO2 + H2O (CChO)', 'O=C(O)[O-].[H+]>>O=C=O.O'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Sulfite + acid: SO3^2- + H+ -> SO2 + H2O (CChO)', 'O=S([O-])[O-].[H+]>>O=S=O.O'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Sulfide + acid: S2- + H+ -> H2S (CChO)', '[S-2].[H+]>>S'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Ammonium + base: NH4+ + OH- -> NH3 + H2O (CChO)', '[NH4+].[OH-]>>N.O'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Acidic oxide + base: CO2 + OH- -> CO3^2- + H2O (CChO)', 'O=C=O.[OH-]>>O=C([O-])[O-].O'],
  ['CChO-Dev', 'Inorganic_AcidBase', 'Acidic oxide + base: SO2 + OH- -> SO3^2- + H2O (CChO)', 'O=S=O.[OH-]>>O=S([O-])[O-].O'],
  ['CChO-Dev', 'Inorganic_Hydrolysis', 'Hydride hydrolysis: NaH + H2O -> Na+ + OH- + H2 (CChO)', '[Na+].[H-].O>>[Na+].[OH-].[H][H]'],
  ['CChO-Dev', 'Inorganic_Hydrolysis', 'Phosphorus trichloride hydrolysis: PCl3 + H2O -> H3PO3 + HCl (CChO)', 'ClP(Cl)Cl.O>>O=P(O)O.Cl'],
  ['CChO-Dev', 'Inorganic_Hydrolysis', 'Thionyl chloride hydrolysis: SOCl2 + H2O -> SO2 + HCl (CChO)', 'O=S(Cl)Cl.O>>O=S=O.Cl'],
  ['IChO-Heldout', 'Inorganic_Redox', 'Thiosulfate + bromine: Br2 + S2O3^2- -> Br- + S4O6^2- (IChO)', 'BrBr.O=S(=O)([O-])[S-]>>[Br-].O=S(=O)([O-])SSS(=O)(=O)[O-]'],
  ['IChO-Heldout', 'Inorganic_Precipitation', 'Precipitation: Ba2+ + SO4^2- -> BaSO4 (CChO)', '[Ba+2].O=S(=O)([O-])[O-]>>O=S(=O)([O-])[O-].[Ba+2]'],
  ['IChO-Heldout', 'Inorganic_AcidBase', 'Acid-base neutralization: acetic acid + OH- (CChO)', 'CC(=O)O.[OH-]>>CC(=O)[O-].O'],
];

console.log('Existing:', existing.length, 'Extra:', extra.length, 'Total:', existing.length + extra.length);

const all = [...existing];
let lineNo = existing.length + 1;
const seenSmiles = new Set(existing.map((e) => e.rxnSmiles));
for (const [source, rxnClass, rxnName, rxnSmiles] of extra) {
  if (seenSmiles.has(rxnSmiles)) {
    console.warn('Duplicate skipped:', rxnName);
    continue;
  }
  seenSmiles.add(rxnSmiles);
  all.push({ source, lineNo: lineNo++, rxnClass, rxnName, rxnSmiles });
}

fs.writeFileSync(file, all.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log('Wrote', all.length, 'entries to', file);
