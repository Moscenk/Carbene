//! Pure-Rust inorganic nomenclature table, IUPAC EN→ZH translator,
//! ion suffix normalization, and untranslated-residue gate.
//!
//! Single source of truth for `src/kernel/iupacEngine.ts`.
//! Zero external crates, zero `.unwrap()` in production paths.

pub const INORGANIC_FORMULA_EN: &[(&str, &str)] = &[
    ("H2O", "water (oxidane)"),
    ("OH2", "water (oxidane)"),
    ("H3N", "ammonia (azane)"),
    ("NH3", "ammonia (azane)"),
    ("ClH", "hydrogen chloride"),
    ("HCl", "hydrogen chloride"),
    ("BrH", "hydrogen bromide"),
    ("HBr", "hydrogen bromide"),
    ("FH", "hydrogen fluoride"),
    ("HF", "hydrogen fluoride"),
    ("HI", "hydrogen iodide"),
    ("IH", "hydrogen iodide"),
    ("H2S", "hydrogen sulfide"),
    ("H2O2", "hydrogen peroxide"),
    ("H2O4S", "sulfuric acid"),
    ("H2SO4", "sulfuric acid"),
    ("H2O3S", "sulfurous acid"),
    ("H2SO3", "sulfurous acid"),
    ("H2O7S2", "pyrosulfuric acid (oleum)"),
    ("HNO3", "nitric acid"),
    ("HNO2", "nitrous acid"),
    ("H3O4P", "phosphoric acid"),
    ("H3PO4", "phosphoric acid"),
    ("BH3O3", "boric acid"),
    ("ClHO4", "perchloric acid"),
    ("ClHO3", "chloric acid"),
    ("ClHO", "hypochlorous acid"),
    ("Cl2OS", "thionyl chloride"),
    ("Cl2O2S", "sulfuryl chloride"),
    ("O3S", "sulfur trioxide"),
    ("O2S", "sulfur dioxide"),
    ("Cl3P", "phosphorus trichloride"),
    ("Cl5P", "phosphorus pentachloride"),
    ("Cl3OP", "phosphoryl chloride"),
    ("Br3P", "phosphorus tribromide"),
    ("F3P", "phosphorus trifluoride"),
    ("PF3", "phosphorus trifluoride"),
    ("F5P", "phosphorus pentafluoride"),
    ("PF5", "phosphorus pentafluoride"),
    ("AsF5", "arsenic pentafluoride"),
    ("F5As", "arsenic pentafluoride"),
    ("AsF3", "arsenic trifluoride"),
    ("F3As", "arsenic trifluoride"),
    ("AsCl3", "arsenic trichloride"),
    ("Cl3As", "arsenic trichloride"),
    ("AsBr3", "arsenic tribromide"),
    ("Br3As", "arsenic tribromide"),
    ("AsI3", "arsenic triiodide"),
    ("I3As", "arsenic triiodide"),
    ("SbF5", "antimony pentafluoride"),
    ("F5Sb", "antimony pentafluoride"),
    ("SbCl5", "antimony pentachloride"),
    ("Cl5Sb", "antimony pentachloride"),
    ("SbCl3", "antimony trichloride"),
    ("Cl3Sb", "antimony trichloride"),
    ("F6S", "sulfur hexafluoride"),
    ("SF6", "sulfur hexafluoride"),
    ("F4S", "sulfur tetrafluoride"),
    ("SF4", "sulfur tetrafluoride"),
    ("F4Si", "silicon tetrafluoride"),
    ("SiF4", "silicon tetrafluoride"),
    ("Cl4Ge", "germanium tetrachloride"),
    ("GeCl4", "germanium tetrachloride"),
    ("ClF3", "chlorine trifluoride"),
    ("F3Cl", "chlorine trifluoride"),
    ("BrF3", "bromine trifluoride"),
    ("F3Br", "bromine trifluoride"),
    ("F5I", "iodine pentafluoride"),
    ("IF5", "iodine pentafluoride"),
    ("F7I", "iodine heptafluoride"),
    ("IF7", "iodine heptafluoride"),
    ("F2Xe", "xenon difluoride"),
    ("XeF2", "xenon difluoride"),
    ("F4Xe", "xenon tetrafluoride"),
    ("XeF4", "xenon tetrafluoride"),
    ("F6Xe", "xenon hexafluoride"),
    ("XeF6", "xenon hexafluoride"),
    ("F6Se", "selenium hexafluoride"),
    ("SeF6", "selenium hexafluoride"),
    ("O5P2", "phosphorus pentoxide"),
    ("O10P4", "phosphorus pentoxide"),
    ("O6P4", "tetraphosphorus hexoxide"),
    ("P4O6", "tetraphosphorus hexoxide"),
    ("P4S3", "tetraphosphorus trisulfide"),
    ("S3P4", "tetraphosphorus trisulfide"),
    ("P4S10", "tetraphosphorus decasulfide"),
    ("S10P4", "tetraphosphorus decasulfide"),
    ("P4", "white phosphorus"),
    ("S8", "octasulfur"),
    ("AlCl3", "aluminum chloride"),
    ("Cl3Fe", "iron(III) chloride"),
    ("Br3Fe", "iron(III) bromide"),
    ("BF3", "boron trifluoride"),
    ("BBr3", "boron tribromide"),
    ("Cl2Zn", "zinc chloride"),
    ("Cl2Cu", "copper(II) chloride"),
    ("ClCu", "copper(I) chloride"),
    ("Cl2Mg", "magnesium chloride"),
    ("CaCl2", "calcium chloride"),
    ("Cl4Ti", "titanium(IV) chloride"),
    ("Cl4Sn", "tin(IV) chloride"),
    ("HNaO", "sodium hydroxide"),
    ("HKO", "potassium hydroxide"),
    ("HLiO", "lithium hydroxide"),
    ("CaH2O2", "calcium hydroxide"),
    ("H2MgO2", "magnesium hydroxide"),
    ("BaH2O2", "barium hydroxide"),
    ("ClNa", "sodium chloride"),
    ("ClK", "potassium chloride"),
    ("BrNa", "sodium bromide"),
    ("BrK", "potassium bromide"),
    ("INa", "sodium iodide"),
    ("IK", "potassium iodide"),
    ("FNa", "sodium fluoride"),
    ("FK", "potassium fluoride"),
    ("AgCl", "silver chloride"),
    ("AgBr", "silver bromide"),
    ("AgI", "silver iodide"),
    ("ClH4N", "ammonium chloride"),
    ("KMnO4", "potassium permanganate"),
    ("MnNaO4", "sodium permanganate"),
    ("Cr2K2O7", "potassium dichromate"),
    ("CrO3", "chromium trioxide"),
    ("MnO2", "manganese dioxide"),
    ("O4Os", "osmium tetroxide"),
    ("BH4Na", "sodium borohydride"),
    ("AlH4Li", "lithium aluminum hydride"),
    ("HNa", "sodium hydride"),
    ("HK", "potassium hydride"),
    ("HLi", "lithium hydride"),
    ("CaH2", "calcium hydride"),
    ("BH3", "borane"),
    ("B2H6", "diborane"),
    ("AgNO3", "silver nitrate"),
    ("NNaO3", "sodium nitrate"),
    ("KNO3", "potassium nitrate"),
    ("NNaO2", "sodium nitrite"),
    ("ClNaO", "sodium hypochlorite"),
    ("Na2O4S", "sodium sulfate"),
    ("HNaO4S", "sodium bisulfate"),
    ("K2O4S", "potassium sulfate"),
    ("HKO4S", "potassium bisulfate"),
    ("CuO4S", "copper(II) sulfate"),
    ("MgO4S", "magnesium sulfate"),
    ("BaO4S", "barium sulfate"),
    ("Na2O3S", "sodium sulfite"),
    ("Na2O3S2", "sodium thiosulfate"),
    ("H2NaO4P", "monosodium phosphate"),
    ("HNa2O4P", "disodium phosphate"),
    ("Na3O4P", "trisodium phosphate"),
    ("H2", "hydrogen"),
    ("N2", "nitrogen"),
    ("O2", "oxygen"),
    ("O3", "ozone"),
    ("F2", "fluorine"),
    ("Cl2", "chlorine"),
    ("Br2", "bromine"),
    ("I2", "iodine"),
    ("NO", "nitric oxide"),
    ("NO2", "nitrogen dioxide"),
    ("N2O", "nitrous oxide"),
    ("H4N2", "hydrazine"),
    ("H3NO", "hydroxylamine"),
    ("CO", "carbon monoxide"),
    ("CO2", "carbon dioxide"),
    ("CHN", "hydrogen cyanide"),
    ("CNNa", "sodium cyanide"),
    ("CKN", "potassium cyanide"),
    ("CHNaO3", "sodium bicarbonate"),
    ("CNa2O3", "sodium carbonate"),
    ("CK2O3", "potassium carbonate"),
    ("CCaO3", "calcium carbonate"),
];

pub const EXACT_EN_TO_ZH: &[(&str, &str)] = &[
    ("benzene", "苯"),
    ("buckminsterfullerene", "富勒烯 (C60)"),
    ("fullerene", "富勒烯"),
    ("fullerene-c60", "富勒烯 (C60)"),
    ("fullerene c60", "富勒烯 (C60)"),
    ("(c60-ih)[5,6]fullerene", "富勒烯 (C60)"),
    ("(c70-d5h(6))[5,6]fullerene", "富勒烯 (C70)"),
    ("fullerene-c70", "富勒烯 (C70)"),
    ("fullerene c70", "富勒烯 (C70)"),
    ("hexahelicene", "六螺烯"),
    ("[6]helicene", "六螺烯"),
    ("(6)helicene", "六螺烯"),
    ("pentahelicene", "五螺烯"),
    ("[5]helicene", "五螺烯"),
    ("(5)helicene", "五螺烯"),
    ("heptahelicene", "七螺烯"),
    ("[7]helicene", "七螺烯"),
    ("(7)helicene", "七螺烯"),
    ("tetrahelicene", "四螺烯"),
    ("[4]helicene", "四螺烯"),
    ("(4)helicene", "四螺烯"),
    ("cholesterol", "胆固醇"),
    ("adamantane", "金刚烷"),
    ("cubane", "立方烷"),
    ("dodecahedrane", "正十二面体烷"),
    ("triptycene", "三蝶烯"),
    ("twistane", "扭烷"),
    ("barrelene", "桶烯"),
    ("bullvalene", "瞬烯"),
    ("norbornane", "降冰片烷"),
    ("camphor", "樟脑"),
    ("menthol", "薄荷醇"),
    ("morphine", "吗啡"),
    ("quinine", "奎宁"),
    ("sucrose", "蔗糖"),
    ("ferrocene", "二茂铁"),
    ("azulene", "薁"),
    ("tetracene", "并四苯"),
    ("naphthacene", "并四苯"),
    ("pentacene", "并五苯"),
    ("hexacene", "并六苯"),
    ("heptacene", "并七苯"),
    ("octacene", "并八苯"),
    ("perylene", "苝"),
    ("ovalene", "卵苯"),
    ("fluorene", "芴"),
    ("carbazole", "咔唑"),
    ("acridine", "吖啶"),
    ("acenaphthylene", "苊烯"),
    ("coronene", "晕苯"),
    ("pyrene", "芘"),
    ("chrysene", "䓛"),
    ("triphenylene", "三亚苯"),
    ("benzo[a]pyrene", "苯并[a]芘"),
    ("1,3-cyclopentadiene", "环戊二烯"),
    ("toluene (methylbenzene)", "甲苯"),
    ("toluene", "甲苯"),
    ("carbonic acid", "碳酸"),
    ("hydrogen carbonate", "碳酸氢根"),
    ("carbonate", "碳酸根"),
    ("phenol", "苯酚"),
    ("aniline", "苯胺"),
    ("chlorobenzene", "氯苯"),
    ("bromobenzene", "溴苯"),
    ("fluorobenzene", "氟苯"),
    ("iodobenzene", "碘苯"),
    ("benzoic acid", "苯甲酸"),
    ("benzaldehyde", "苯甲醛"),
    ("water (oxidane)", "水"),
    ("water", "水"),
    ("ammonia (azane)", "氨"),
    ("ammonia", "氨"),
    ("hydrogen chloride", "氯化氢"),
    ("hydrogen bromide", "溴化氢"),
    ("hydrogen fluoride", "氟化氢"),
    ("hydrogen iodide", "碘化氢"),
    ("carbon dioxide", "二氧化碳"),
    ("chlorine", "氯气"),
    ("bromine", "溴"),
    ("oxygen", "氧气"),
    ("hydrogen", "氢气"),
    ("sodium chloride", "氯化钠"),
    ("sodium hydroxide", "氢氧化钠"),
    ("silver chloride", "氯化银"),
    ("hydrogen cyanide", "氰化氢"),
    ("sodium cyanide", "氰化钠"),
    ("potassium cyanide", "氰化钾"),
    ("carbon monoxide", "一氧化碳"),
    ("sulfuric acid", "硫酸"),
    ("sodium hydrogen sulfate", "硫酸氢钠"),
    ("potassium hydrogen sulfate", "硫酸氢钾"),
    ("ammonium hydrogen sulfate", "硫酸氢铵"),
    ("sodium sulfate", "硫酸钠"),
    ("benzenesulfonic acid", "苯磺酸"),
    ("4-methylbenzenesulfonic acid", "对甲苯磺酸"),
    ("2-methylbenzenesulfonic acid", "邻甲苯磺酸"),
    ("3-methylbenzenesulfonic acid", "间甲苯磺酸"),
    ("p-toluenesulfonic acid", "对甲苯磺酸"),
    ("o-toluenesulfonic acid", "邻甲苯磺酸"),
    ("m-toluenesulfonic acid", "间甲苯磺酸"),
    ("dimethyl sulfoxide", "二甲基亚砜"),
    ("dmso", "二甲基亚砜"),
    ("tetrahydrofuran", "四氢呋喃"),
    ("thf", "四氢呋喃"),
    ("dichloromethane", "二氯甲烷"),
    ("chloroform", "氯仿"),
    ("acetonitrile", "乙腈"),
    ("n,n-dimethylformamide", "N,N-二甲基甲酰胺"),
    ("dmf", "N,N-二甲基甲酰胺"),
    ("glycerol", "丙三醇"),
    ("maleic anhydride", "顺丁烯二酸酐"),
    ("acetic anhydride", "乙酸酐"),
    ("succinic anhydride", "丁二酸酐"),
    ("phthalic anhydride", "邻苯二甲酸酐"),
    ("benzoic anhydride", "苯甲酸酐"),
    ("trifluoroacetic anhydride", "三氟乙酸酐"),
    ("acetyl chloride", "乙酰氯"),
    ("benzoyl chloride", "苯甲酰氯"),
    ("thionyl chloride", "氯化亚砜"),
    ("oxalyl chloride", "草酰氯"),
    ("potassium tert-butoxide", "叔丁醇钾"),
    ("sodium tert-butoxide", "叔丁醇钠"),
    ("sodium methoxide", "甲醇钠"),
    ("sodium ethoxide", "乙醇钠"),
    ("sodium borohydride", "硼氢化钠"),
    ("lithium aluminum hydride", "氢化铝锂"),
    ("diisobutylaluminum hydride", "二异丁基氢化铝"),
    ("aluminum trichloride", "三氯化铝"),
    ("boron trifluoride", "三氟化硼"),
    ("benzyl alcohol", "苯甲醇"),
    ("allyl bromide", "烯丙基溴"),
    ("vinyl chloride", "氯乙烯"),
    ("oxirane", "环氧乙烷"),
    ("piperidine", "哌啶"),
    ("morpholine", "吗啉"),
    ("imidazole", "咪唑"),
    ("indole", "吲哚"),
    ("quinoline", "喹啉"),
    ("pyrimidine", "嘧啶"),
    ("1,4-benzoquinone", "1,4-苯醌"),
    ("1,2-benzoquinone", "1,2-苯醌"),
    ("1,3-butadiene", "1,3-丁二烯"),
    ("butadiene", "1,3-丁二烯"),
    ("cyclopenta-1,3-diene", "1,3-环戊二烯"),
    ("cyclopentadiene", "环戊二烯"),
    ("cyclohexene", "环己烯"),
    ("4-vinylcyclohexene", "4-乙烯基环己烯"),
    ("4-ethenylcyclohexene", "4-乙烯基环己烯"),
    ("methylene", "亚甲基"),
    ("dichlorocarbene", "二氯卡宾"),
    ("difluorocarbene", "二氟卡宾"),
    ("dibromocarbene", "二溴卡宾"),
    ("diiodocarbene", "二碘卡宾"),
    ("nadic anhydride", "纳迪克酸酐"),
    ("diethyl ether", "乙醚"),
    ("ethyl methyl ketone", "甲乙酮"),
    ("sulfurous acid", "亚硫酸"),
    ("pyrosulfuric acid (oleum)", "焦硫酸（发烟硫酸）"),
    ("nitric acid", "硝酸"),
    ("nitrous acid", "亚硝酸"),
    ("phosphoric acid", "磷酸"),
    ("boric acid", "硼酸"),
    ("perchloric acid", "高氯酸"),
    ("chloric acid", "氯酸"),
    ("hypochlorous acid", "次氯酸"),
    ("hydrogen peroxide", "过氧化氢"),
    ("hydrogen sulfide", "硫化氢"),
    ("sulfuryl chloride", "硫酰氯"),
    ("sulfur trioxide", "三氧化硫"),
    ("sulfur dioxide", "二氧化硫"),
    ("phosphorus trichloride", "三氯化磷"),
    ("phosphorus pentachloride", "五氯化磷"),
    ("phosphoryl chloride", "三氯氧磷"),
    ("phosphorus tribromide", "三溴化磷"),
    ("phosphorus trifluoride", "三氟化磷"),
    ("phosphorus pentafluoride", "五氟化磷"),
    ("arsenic pentafluoride", "五氟化砷"),
    ("arsenic trifluoride", "三氟化砷"),
    ("arsenic trichloride", "三氯化砷"),
    ("arsenic tribromide", "三溴化砷"),
    ("arsenic triiodide", "三碘化砷"),
    ("antimony pentafluoride", "五氟化锑"),
    ("antimony pentachloride", "五氯化锑"),
    ("antimony trichloride", "三氯化锑"),
    ("sulfur hexafluoride", "六氟化硫"),
    ("sulfur tetrafluoride", "四氟化硫"),
    ("silicon tetrafluoride", "四氟化硅"),
    ("germanium tetrachloride", "四氯化锗"),
    ("chlorine trifluoride", "三氟化氯"),
    ("bromine trifluoride", "三氟化溴"),
    ("iodine pentafluoride", "五氟化碘"),
    ("iodine heptafluoride", "七氟化碘"),
    ("xenon difluoride", "二氟化氙"),
    ("xenon tetrafluoride", "四氟化氙"),
    ("xenon hexafluoride", "六氟化氙"),
    ("selenium hexafluoride", "六氟化硒"),
    ("phosphorus pentoxide", "五氧化二磷"),
    ("aluminum chloride", "三氯化铝"),
    ("iron(iii) chloride", "三氯化铁"),
    ("iron(iii) bromide", "三溴化铁"),
    ("zinc chloride", "氯化锌"),
    ("copper(ii) chloride", "氯化铜"),
    ("copper(i) chloride", "氯化亚铜"),
    ("magnesium chloride", "氯化镁"),
    ("calcium chloride", "氯化钙"),
    ("titanium(iv) chloride", "四氯化钛"),
    ("tin(iv) chloride", "四氯化锡"),
    ("potassium hydroxide", "氢氧化钾"),
    ("lithium hydroxide", "氢氧化锂"),
    ("calcium hydroxide", "氢氧化钙"),
    ("magnesium hydroxide", "氢氧化镁"),
    ("barium hydroxide", "氢氧化钡"),
    ("potassium chloride", "氯化钾"),
    ("sodium bromide", "溴化钠"),
    ("potassium bromide", "溴化钾"),
    ("sodium iodide", "碘化钠"),
    ("potassium iodide", "碘化钾"),
    ("sodium fluoride", "氟化钠"),
    ("potassium fluoride", "氟化钾"),
    ("silver bromide", "溴化银"),
    ("silver iodide", "碘化银"),
    ("ammonium chloride", "氯化铵"),
    ("potassium permanganate", "高锰酸钾"),
    ("sodium permanganate", "高锰酸钠"),
    ("potassium dichromate", "重铬酸钾"),
    ("chromium trioxide", "三氧化铬"),
    ("manganese dioxide", "二氧化锰"),
    ("osmium tetroxide", "四氧化锇"),
    ("sodium hydride", "氢化钠"),
    ("potassium hydride", "氢化钾"),
    ("lithium hydride", "氢化锂"),
    ("calcium hydride", "氢化钙"),
    ("borane", "硼烷"),
    ("diborane", "乙硼烷"),
    ("silver nitrate", "硝酸银"),
    ("sodium nitrate", "硝酸钠"),
    ("potassium nitrate", "硝酸钾"),
    ("sodium nitrite", "亚硝酸钠"),
    ("sodium hypochlorite", "次氯酸钠"),
    ("sodium bisulfate", "硫酸氢钠"),
    ("potassium sulfate", "硫酸钾"),
    ("potassium bisulfate", "硫酸氢钾"),
    ("copper(ii) sulfate", "硫酸铜"),
    ("magnesium sulfate", "硫酸镁"),
    ("barium sulfate", "硫酸钡"),
    ("sodium sulfite", "亚硫酸钠"),
    ("sodium thiosulfate", "硫代硫酸钠"),
    ("monosodium phosphate", "磷酸二氢钠"),
    ("disodium phosphate", "磷酸氢二钠"),
    ("trisodium phosphate", "磷酸钠"),
    ("ozone", "臭氧"),
    ("fluorine", "氟气"),
    ("iodine", "碘"),
    ("nitric oxide", "一氧化氮"),
    ("nitrogen dioxide", "二氧化氮"),
    ("nitrous oxide", "一氧化二氮"),
    ("hydrazine", "肼"),
    ("hydroxylamine", "羟胺"),
    ("sodium bicarbonate", "碳酸氢钠"),
    ("sodium carbonate", "碳酸钠"),
    ("potassium carbonate", "碳酸钾"),
    ("calcium carbonate", "碳酸钙"),
    ("hydronium ion", "水合氢离子"),
    ("ammonium ion", "铵根离子"),
    ("nitronium ion", "硝鎓离子"),
    ("protonated sulfur trioxide", "质子化三氧化硫"),
    ("hydroxide ion", "氢氧根离子"),
    ("bisulfate ion", "硫酸氢根离子"),
    ("sulfate ion", "硫酸根离子"),
    ("nitrate ion", "硝酸根离子"),
    ("chloride ion", "氯离子"),
    ("bromide ion", "溴离子"),
    ("fluoride ion", "氟离子"),
    ("iodide ion", "碘离子"),
    ("cyanide ion", "氰根离子"),
];

const SALT_CATION_PREFIX_ZH: &[(&str, &str)] = &[
    ("sodium ", "钠"),
    ("potassium ", "钾"),
    ("lithium ", "锂"),
    ("ammonium ", "铵"),
    ("calcium ", "钙"),
    ("magnesium ", "镁"),
    ("silver ", "银"),
    ("zinc ", "锌"),
    ("copper ", "铜"),
    ("aluminum ", "铝"),
];

const STEM_EN_TO_ZH: &[(&str, &str)] = &[
    ("benzenesulfonic acid", "苯磺酸"),
    ("benzenesulfonicacid", "苯磺酸"),
    ("toluenesulfonic acid", "甲苯磺酸"),
    ("toluenesulfonicacid", "甲苯磺酸"),
    ("benzenesulfonate", "苯磺酸"),
    ("toluenesulfonate", "甲苯磺酸"),
    ("benzoic acid", "苯甲酸"),
    ("benzaldehyde", "苯甲醛"),
    ("anthraquinone", "蒽醌"),
    ("naphthoquinone", "萘醌"),
    ("benzoquinone", "苯醌"),
    ("isoquinoline", "异喹啉"),
    ("quinoline", "喹啉"),
    ("isoxazole", "异噁唑"),
    ("isothiazole", "异噻唑"),
    ("phenothiazine", "吩噻嗪"),
    ("carbazole", "咔唑"),
    ("acridine", "吖啶"),
    ("xanthene", "氧杂蒽"),
    ("chromone", "色酮"),
    ("coumarin", "香豆素"),
    ("pyrimidine", "嘧啶"),
    ("pyrazine", "吡嗪"),
    ("pyridazine", "哒嗪"),
    ("piperidine", "哌啶"),
    ("piperazine", "哌嗪"),
    ("pyrrolidine", "吡咯烷"),
    ("morpholine", "吗啉"),
    ("imidazole", "咪唑"),
    ("pyrazole", "吡唑"),
    ("oxazole", "噁唑"),
    ("thiazole", "噻唑"),
    ("indole", "吲哚"),
    ("purine", "嘌呤"),
    ("octacene", "并八苯"),
    ("heptacene", "并七苯"),
    ("hexacene", "并六苯"),
    ("pentacene", "并五苯"),
    ("tetracene", "并四苯"),
    ("naphthacene", "并四苯"),
    ("anthracene", "蒽"),
    ("phenanthrene", "菲"),
    ("naphthalene", "萘"),
    ("pyridine", "吡啶"),
    ("thiophene", "噻吩"),
    ("pyrrole", "吡咯"),
    ("furan", "呋喃"),
    ("oxirane", "环氧乙烷"),
    ("aziridine", "氮丙啶"),
    ("thiirane", "环硫乙烷"),
    ("oxetane", "氧杂环丁烷"),
    ("thietane", "硫杂环丁烷"),
    ("azetidine", "氮杂环丁烷"),
    ("dioxane", "二氧六环"),
    ("benzene", "苯"),
    ("toluene", "甲苯"),
    ("phenol", "苯酚"),
    ("aniline", "苯胺"),
    ("acetamide", "乙酰胺"),
    ("formamide", "甲酰胺"),
    ("acetonitrile", "乙腈"),
    ("benzonitrile", "苯甲腈"),
    ("butadiene", "丁二烯"),
    ("acetate", "乙酸"),
    ("benzoate", "苯甲酸"),
    ("formate", "甲酸"),
    ("azanidylidyne", "氮杂三键"),
    ("sulfonic acid", "磺酸"),
    ("sulfonate", "磺酸"),
    ("hydrogen sulfate", "硫酸氢"),
    ("bisulfate", "硫酸氢"),
    ("sulfate", "硫酸"),
    ("sulfoxide", "亚砜"),
    ("sulfone", "砜"),
    ("borohydride", "硼氢化"),
    ("hydride", "氢化"),
    ("cyanide", "氰化"),
    ("chloride", "氯化"),
    ("bromide", "溴化"),
    ("fluoride", "氟化"),
    ("iodide", "碘化"),
    ("tert-butyl", "叔丁基"),
    ("tertbutyl", "叔丁基"),
    ("sec-butyl", "仲丁基"),
    ("secbutyl", "仲丁基"),
    ("isobutyl", "异丁基"),
    ("isopropyl", "异丙基"),
    ("trifluoromethyl", "三氟甲基"),
    ("benzyloxy", "苄氧基"),
    ("benzyl", "苄基"),
    ("benzoyl", "苯甲酰基"),
    ("acetyloxy", "乙酰氧基"),
    ("acetoxy", "乙酰氧基"),
    ("acetyl", "乙酰基"),
    ("formyl", "甲酰基"),
    ("allyl", "烯丙基"),
    ("vinyl", "乙烯基"),
    ("methyl", "甲基"),
    ("ethyl", "乙基"),
    ("propyl", "丙基"),
    ("butyl", "丁基"),
    ("pentyl", "戊基"),
    ("hexyl", "己基"),
    ("trihydroxy", "三羟基"),
    ("dihydroxy", "二羟基"),
    ("hydroxy", "羟基"),
    ("decahydro", "十氢"),
    ("octahydro", "八氢"),
    ("hexahydro", "六氢"),
    ("tetrahydro", "四氢"),
    ("dihydro", "二氢"),
    ("undec", "十一"),
    ("dodec", "十二"),
    ("cyclo", "环"),
    ("trimethylsilyl", "三甲基硅基"),
    ("sulfanylsulfinyl", "硫代亚磺酰基"),
    ("sulfanylsulfonyl", "硫代磺酰基"),
    ("disulfanyl", "二硫基"),
    ("sulfanyl", "硫基"),
    ("sulfinyl", "亚磺酰基"),
    ("sulfonyl", "磺酰基"),
    ("sulfo", "磺基"),
    ("phosphono", "膦酰基"),
    ("phosphanyl", "膦基"),
    ("silyl", "硅基"),
    ("borono", "硼酸基"),
    ("phenoxy", "苯氧基"),
    ("phenyl", "苯基"),
    ("hydroxy", "羟基"),
    ("amino", "氨基"),
    ("nitro", "硝基"),
    ("cyano", "氰基"),
    ("fluoro", "氟"),
    ("chloro", "氯"),
    ("bromo", "溴"),
    ("iodo", "碘"),
    ("dienoic acid", "二烯酸"),
    ("enoic acid", "烯酸"),
    ("ynoic acid", "炔酸"),
    ("anoic acid", "酸"),
    ("dioic acid", "二酸"),
    ("oic acid", "酸"),
    ("amide", "酰胺"),
    ("nitrile", "腈"),
    ("amine", "胺"),
    ("thiol", "硫醇"),
    ("enol", "烯醇"),
    ("enone", "烯酮"),
    ("ynol", "炔醇"),
    ("oate", "酸"),
    ("oxo", "氧代"),
    ("oxy", "氧基"),
    ("tetrakis", "四"),
    ("tris", "三"),
    ("tetra", "四"),
    ("tri", "三"),
    ("bis", "二"),
    ("anoic acid", "酸"),
    ("anoic", "酸"),
    ("anone", "酮"),
    ("anol", "醇"),
    ("anal", "醛"),
    ("anamine", "胺"),
    ("methane", "甲烷"),
    ("methan-", "甲-"),
    ("meth", "甲"),
    ("ethane", "乙烷"),
    ("ethan-", "乙-"),
    ("eth", "乙"),
    ("propane", "丙烷"),
    ("propan-", "丙-"),
    ("prop", "丙"),
    ("butane", "丁烷"),
    ("butan-", "丁-"),
    ("buta", "丁"),
    ("but", "丁"),
    ("pentane", "戊烷"),
    ("pentan-", "戊-"),
    ("penta", "戊"),
    ("pent", "戊"),
    ("hexane", "己烷"),
    ("hexan-", "己-"),
    ("hexa", "己"),
    ("hex", "己"),
    ("heptane", "庚烷"),
    ("heptan-", "庚-"),
    ("hepta", "庚"),
    ("hept", "庚"),
    ("octane", "辛烷"),
    ("octan-", "辛-"),
    ("octa", "辛"),
    ("oct", "辛"),
    ("nonane", "壬烷"),
    ("nonan-", "壬-"),
    ("nona", "壬"),
    ("non", "壬"),
    ("decane", "癸烷"),
    ("decan-", "癸-"),
    ("deca", "癸"),
    ("dec", "癸"),
    ("diene", "二烯"),
    ("diyne", "二炔"),
    ("dien", "二烯"),
    ("diyn", "二炔"),
    ("ene", "烯"),
    ("yne", "炔"),
    ("ane", "烷"),
    ("ol", "醇"),
    ("al", "醛"),
    ("one", "酮"),
    ("en", "烯"),
    ("yn", "炔"),
    ("an", ""),
    ("yl", "基"),
    ("di", "二"),
];

const ELEMENT_EN_ZH: &[(&str, &str, &str)] = &[
    ("H", "hydrogen", "氢"), ("He", "helium", "氦"), ("Li", "lithium", "锂"), ("Be", "beryllium", "铍"),
    ("B", "boron", "硼"), ("C", "carbon", "碳"), ("N", "nitrogen", "氮"), ("O", "oxygen", "氧"),
    ("F", "fluorine", "氟"), ("Ne", "neon", "氖"), ("Na", "sodium", "钠"), ("Mg", "magnesium", "镁"),
    ("Al", "aluminum", "铝"), ("Al", "aluminium", "铝"), ("Si", "silicon", "硅"), ("P", "phosphorus", "磷"),
    ("S", "sulfur", "硫"), ("S", "sulphur", "硫"), ("Cl", "chlorine", "氯"), ("Ar", "argon", "氩"),
    ("K", "potassium", "钾"), ("Ca", "calcium", "钙"), ("Sc", "scandium", "钪"), ("Ti", "titanium", "钛"),
    ("V", "vanadium", "钒"), ("Cr", "chromium", "铬"), ("Mn", "manganese", "锰"), ("Fe", "iron", "铁"),
    ("Co", "cobalt", "钴"), ("Ni", "nickel", "镍"), ("Cu", "copper", "铜"), ("Zn", "zinc", "锌"),
    ("Ga", "gallium", "镓"), ("Ge", "germanium", "锗"), ("As", "arsenic", "砷"), ("Se", "selenium", "硒"),
    ("Br", "bromine", "溴"), ("Kr", "krypton", "氪"), ("Rb", "rubidium", "铷"), ("Sr", "strontium", "锶"),
    ("Y", "yttrium", "钇"), ("Zr", "zirconium", "锆"), ("Nb", "niobium", "铌"), ("Mo", "molybdenum", "钼"),
    ("Tc", "technetium", "锝"), ("Ru", "ruthenium", "钌"), ("Rh", "rhodium", "铑"), ("Pd", "palladium", "钯"),
    ("Ag", "silver", "银"), ("Cd", "cadmium", "镉"), ("In", "indium", "铟"), ("Sn", "tin", "锡"),
    ("Sb", "antimony", "锑"), ("Te", "tellurium", "碲"), ("I", "iodine", "碘"), ("Xe", "xenon", "氙"),
    ("Cs", "cesium", "铯"), ("Cs", "caesium", "铯"), ("Ba", "barium", "钡"), ("La", "lanthanum", "镧"),
    ("Ce", "cerium", "铈"), ("W", "tungsten", "钨"), ("Os", "osmium", "锇"), ("Ir", "iridium", "铱"),
    ("Pt", "platinum", "铂"), ("Au", "gold", "金"), ("Hg", "mercury", "汞"), ("Tl", "thallium", "铊"),
    ("Pb", "lead", "铅"), ("Bi", "bismuth", "铋"), ("Ra", "radium", "镭"), ("Th", "thorium", "钍"),
    ("U", "uranium", "铀"),
];

const INORGANIC_ION_EN_TO_ZH: &[(&str, &str)] = &[
    ("hydroxide", "氢氧根"), ("oxide", "氧离子"), ("peroxide", "过氧根"), ("superoxide", "超氧根"),
    ("hydride", "氢负离子"), ("sulfide", "硫离子"), ("bisulfide", "硫氢根"), ("hydrogen sulfide", "硫氢根"),
    ("nitride", "氮离子"), ("azide", "叠氮根"), ("phosphide", "磷离子"), ("carbide", "碳离子"),
    ("chloride", "氯离子"), ("bromide", "溴离子"), ("fluoride", "氟离子"), ("iodide", "碘离子"),
    ("cyanide", "氰根"), ("cyanate", "氰酸根"), ("thiocyanate", "硫氰酸根"),
    ("hypochlorite", "次氯酸根"), ("chlorite", "亚氯酸根"), ("chlorate", "氯酸根"), ("perchlorate", "高氯酸根"),
    ("hypobromite", "次溴酸根"), ("bromate", "溴酸根"), ("iodate", "碘酸根"), ("periodate", "高碘酸根"),
    ("nitrate", "硝酸根"), ("nitrite", "亚硝酸根"), ("sulfate", "硫酸根"), ("sulfite", "亚硫酸根"),
    ("bisulfate", "硫酸氢根"), ("hydrogen sulfate", "硫酸氢根"), ("bisulfite", "亚硫酸氢根"),
    ("thiosulfate", "硫代硫酸根"), ("peroxydisulfate", "过二硫酸根"),
    ("carbonate", "碳酸根"), ("bicarbonate", "碳酸氢根"), ("hydrogen carbonate", "碳酸氢根"),
    ("phosphate", "磷酸根"), ("hydrogen phosphate", "磷酸氢根"), ("dihydrogen phosphate", "磷酸二氢根"),
    ("phosphite", "亚磷酸根"), ("borate", "硼酸根"), ("silicate", "硅酸根"), ("aluminate", "偏铝酸根"),
    ("permanganate", "高锰酸根"), ("manganate", "锰酸根"), ("chromate", "铬酸根"), ("dichromate", "重铬酸根"),
    ("acetate", "乙酸根"), ("formate", "甲酸根"), ("oxalate", "草酸根"), ("citrate", "柠檬酸根"),
    ("ammonium", "铵离子"), ("hydronium", "水合氢离子"), ("nitronium", "硝鎓离子"), ("nitrosonium", "亚硝鎓离子"),
];

fn lookup_element_zh_by_symbol(sym: &str) -> Option<&'static str> {
    ELEMENT_EN_ZH.iter().find(|(s, _, _)| *s == sym).map(|(_, _, zh)| *zh)
}

fn lookup_element_zh_by_name(name_lower: &str) -> Option<&'static str> {
    ELEMENT_EN_ZH.iter().find(|(_, en, _)| *en == name_lower).map(|(_, _, zh)| *zh)
}

fn lookup_inorganic_ion_zh(name_lower: &str) -> Option<&'static str> {
    INORGANIC_ION_EN_TO_ZH.iter().find(|(en, _)| *en == name_lower).map(|(_, zh)| *zh)
}

/// True when `s` is a pure ASCII chemical formula token like `CaClO`, `NH4`, `FeCl4`.
fn is_chemical_formula_token(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_uppercase() {
        return false;
    }
    let mut i = 0usize;
    let mut elem_count = 0usize;
    while i < bytes.len() {
        if !bytes[i].is_ascii_uppercase() {
            return false;
        }
        let start = i;
        i += 1;
        if i < bytes.len() && bytes[i].is_ascii_lowercase() {
            i += 1;
        }
        let sym = &s[start..i];
        if lookup_element_zh_by_symbol(sym).is_none() {
            return false;
        }
        elem_count += 1;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
    }
    elem_count >= 1
}

/// Translate PubChem-style charged element tokens such as `oxygen(2-)`, `calcium(2+)`, `iron(3+)`.
fn translate_charged_element_token(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let open = trimmed.find('(')?;
    if !trimmed.ends_with(')') || open == 0 {
        return None;
    }
    let elem_part = trimmed[..open].trim();
    let charge_part = trimmed[open + 1..trimmed.len() - 1].trim();
    if charge_part.is_empty()
        || !charge_part.chars().all(|c| c.is_ascii_digit() || matches!(c, '+' | '-'))
        || !charge_part.chars().any(|c| matches!(c, '+' | '-'))
    {
        return None;
    }
    let zh = lookup_element_zh_by_name(&elem_part.to_ascii_lowercase())
        .or_else(|| lookup_element_zh_by_symbol(elem_part))?;
    if charge_part == "+" || charge_part == "1+" || charge_part == "-" || charge_part == "1-" {
        Some(format!("{zh}离子"))
    } else {
        Some(format!("{zh}离子({charge_part})"))
    }
}

fn translate_semicolon_part_zh(part: &str) -> String {
    let p = part.trim();
    if let Some(charged) = translate_charged_element_token(p) {
        return charged;
    }
    let low = p.to_ascii_lowercase();
    if let Some(ion_zh) = lookup_inorganic_ion_zh(&low) {
        return ion_zh.to_string();
    }
    if let Some(elem_zh) = lookup_element_zh_by_name(&low) {
        return format!("{elem_zh}离子");
    }
    translate_iupac_en_to_zh(p)
}

fn strip_trailing_en_ion_suffix(s: &str) -> (&str, Option<&'static str>) {
    let trimmed = s.trim();
    let low = trimmed.to_ascii_lowercase();
    for (sfx, zh_kind) in [
        (" radical cation", "自由基阳离子"),
        (" radical anion", "自由基阴离子"),
        (" trication", "三价阳离子"),
        (" dication", "二价阳离子"),
        (" cation", "阳离子"),
        (" trianion", "三价阴离子"),
        (" dianion", "二价阴离子"),
        (" anion", "阴离子"),
        (" ion", "离子"),
    ] {
        if low.ends_with(sfx) {
            let mut base = trimmed[..trimmed.len() - sfx.len()].trim();
            if base.ends_with(')') {
                if let Some(open) = base.rfind('(') {
                    let inner = base[open + 1..base.len() - 1].trim();
                    if inner.chars().all(|c| c.is_ascii_digit() || matches!(c, '+' | '-'))
                        && inner.chars().any(|c| matches!(c, '+' | '-'))
                    {
                        base = base[..open].trim();
                    }
                }
            }
            return (base, Some(zh_kind));
        }
    }
    (trimmed, None)
}

pub fn lookup_inorganic_formula_en(formula: &str) -> Option<&'static str> {
    INORGANIC_FORMULA_EN
        .iter()
        .find(|(k, _)| *k == formula)
        .map(|(_, v)| *v)
}

pub fn lookup_exact_en_to_zh(en_lower: &str) -> Option<&'static str> {
    EXACT_EN_TO_ZH
        .iter()
        .find(|(k, _)| *k == en_lower)
        .map(|(_, v)| *v)
}

/// Detect leftover untranslated English morphemes or mixed Chinese-English tokens.
pub fn has_untranslated_english_residue(zh: &str) -> bool {
    let chars: Vec<char> = zh.chars().collect();
    let is_zh = |c: char| ('\u{4e00}'..='\u{9fa5}').contains(&c);
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if c == '(' {
            // Skip stereochemical/locant parens like (2E), (R), (2,3-E,Z)
            if let Some(end) = chars[i + 1..].iter().position(|&x| x == ')').map(|p| i + 1 + p) {
                let inside: String = chars[i + 1..end].iter().collect();
                if !inside.is_empty() && inside.chars().all(|x| x.is_ascii_digit() || matches!(x, ',' | 'E' | 'Z' | 'R' | 'S' | 'e' | 'z' | 'r' | 's' | '-')) {
                    i = end + 1;
                    continue;
                }
            }
        }
        if c.is_ascii_alphabetic() {
            // Allow isolated locants like N-, O-, S-, p-, m-, o-, cis-, trans-, tert-, sec-, D-, L-
            let start = i;
            while i < chars.len() && chars[i].is_ascii_alphabetic() {
                i += 1;
            }
            let tok: String = chars[start..i].iter().collect();
            let prev_ok = start == 0 || matches!(chars[start - 1], '-' | ',' | '(' | ' ');
            let next_ok = i < chars.len() && matches!(chars[i], '-' | ')' | ',' | '\u{4e00}'..='\u{9fa5}');
            if prev_ok && next_ok && matches!(tok.as_str(), "N" | "O" | "S" | "p" | "m" | "o" | "cis" | "trans" | "tert" | "sec" | "DL" | "D" | "L") {
                continue;
            }
            if tok.len() >= 2 {
                return true;
            }
            if (start > 0 && is_zh(chars[start - 1])) || (i < chars.len() && is_zh(chars[i])) {
                return true;
            }
            continue;
        }
        i += 1;
    }
    false
}

fn replace_ascii_ci(input: &str, needle: &str, replacement: &str) -> String {
    let n_lower = needle.to_ascii_lowercase();
    if n_lower.is_empty() {
        return input.to_string();
    }
    let mut cur = input.to_string();
    let mut search_from = 0usize;
    loop {
        if search_from >= cur.len() {
            break;
        }
        let lower = cur.to_ascii_lowercase();
        let Some(rel) = lower[search_from..].find(&n_lower) else {
            break;
        };
        let hit = search_from + rel;
        let end = hit + n_lower.len();
        if !cur.is_char_boundary(hit) || !cur.is_char_boundary(end) {
            break;
        }
        cur.replace_range(hit..end, replacement);
        search_from = hit + replacement.len();
    }
    cur
}

fn translate_simple_segment_zh(seg: &str) -> String {
    let lower = seg.trim().to_ascii_lowercase();
    if let Some(exact) = lookup_exact_en_to_zh(&lower) {
        return exact.to_string();
    }
    let mut out = seg.to_string();
    for &(pat, zh) in STEM_EN_TO_ZH {
        out = replace_ascii_ci(&out, pat, zh);
    }
    // Strip hyphens between adjacent Chinese characters & tidy alkane-group wording
    let chars: Vec<char> = out.chars().collect();
    let is_zh = |c: char| ('\u{4e00}'..='\u{9fa5}').contains(&c);
    let mut cleaned = String::with_capacity(out.len());
    for (i, &c) in chars.iter().enumerate() {
        if c == '-' && i > 0 && i + 1 < chars.len() && is_zh(chars[i - 1]) && is_zh(chars[i + 1]) {
            continue;
        }
        if c.is_whitespace() {
            continue;
        }
        cleaned.push(c);
    }
    let cleaned = cleaned
        .replace("烷酸", "酸")
        .replace("烷醇", "醇")
        .replace("烷醛", "醛")
        .replace("烷酮", "酮")
        .replace("烷胺", "胺");
    match cleaned.as_str() {
        "乙烷腈" => "乙腈".to_string(),
        "丙烷二酸" => "丙二酸".to_string(),
        "丁烷二酸" => "丁二酸".to_string(),
        _ => cleaned,
    }
}

/// Translate English IUPAC systematic name into Chinese according to 2017 nomenclature rules.
pub fn translate_iupac_en_to_zh(en_name: &str) -> String {
    let raw = en_name.trim();
    if raw.is_empty() {
        return String::new();
    }
    let lower = raw.to_ascii_lowercase();
    if let Some(charged) = translate_charged_element_token(raw) {
        return charged;
    }
    if let Some(exact) = lookup_exact_en_to_zh(&lower) {
        return exact.to_string();
    }
    if let Some(ion_zh) = lookup_inorganic_ion_zh(&lower) {
        return ion_zh.to_string();
    }
    if lower.starts_with("3,5,7-trithia-1,2,4,6-tetraphosphatricyclo") || lower == "tetraphosphorus trisulfide" || lower == "phosphorus sesquisulfide" {
        return "三硫化四磷".to_string();
    }
    // General 2-word IUPAC ester rule: "<alkyl> <acyl>oate" / "<alkyl> acetate" / "<alkyl> benzoate" -> "<acyl>酸<alkyl>酯"
    if let Some((first, second)) = raw.split_once(' ') {
        if !second.contains(' ') {
            let s_low = second.to_ascii_lowercase();
            let acid_zh_opt = if s_low == "formate" {
                Some("甲酸".to_string())
            } else if s_low == "acetate" || s_low == "ethanoate" {
                Some("乙酸".to_string())
            } else if s_low == "benzoate" {
                Some("苯甲酸".to_string())
            } else if s_low.ends_with("formate") {
                let pfx = translate_simple_segment_zh(&second[..second.len() - 7]);
                Some(format!("{pfx}甲酸"))
            } else if s_low.ends_with("acetate") {
                let pfx = translate_simple_segment_zh(&second[..second.len() - 7]);
                Some(format!("{pfx}乙酸"))
            } else if s_low.ends_with("benzoate") {
                let pfx = translate_simple_segment_zh(&second[..second.len() - 8]);
                Some(format!("{pfx}苯甲酸"))
            } else if s_low.ends_with("oate") {
                Some(translate_simple_segment_zh(&format!("{}oic acid", &second[..second.len() - 4])))
            } else {
                None
            };
            if let Some(acid_zh) = acid_zh_opt {
                let alcohol_zh = translate_simple_segment_zh(first);
                if !has_untranslated_english_residue(&alcohol_zh) && !has_untranslated_english_residue(&acid_zh) {
                    let alkyl_zh = alcohol_zh.strip_suffix('基').unwrap_or(&alcohol_zh);
                    return format!("{acid_zh}{alkyl_zh}酯");
                }
            }
        }
    }
    match lower.as_str() {
        "tetraphosphorus hexoxide" => return "六氧化四磷".to_string(),
        "tetraphosphorus decasulfide" => return "十硫化四磷".to_string(),
        "white phosphorus" => return "白磷".to_string(),
        "octasulfur" => return "环八硫".to_string(),
        "cyclopentadienide" => return "环戊二烯负离子".to_string(),
        "tropylium" => return "䓬阳离子".to_string(),
        "cyclooctatetraene" => return "环辛四烯".to_string(),
        "nitrate" => return "硝酸根".to_string(),
        "carbonate" => return "碳酸根".to_string(),
        "testosterone" => return "睾酮".to_string(),
        _ => {}
    }
    if raw.contains(';') {
        let parts: Vec<&str> = raw.split(';').map(str::trim).filter(|s| !s.is_empty()).collect();
        if parts.len() >= 2 {
            let tail = parts[parts.len() - 1].to_ascii_lowercase();
            let hyd = match tail.as_str() {
                "hydrate" => Some("水合物"),
                "monohydrate" => Some("一水合物"),
                "dihydrate" => Some("二水合物"),
                "trihydrate" => Some("三水合物"),
                "tetrahydrate" => Some("四水合物"),
                "pentahydrate" => Some("五水合物"),
                "hexahydrate" => Some("六水合物"),
                "hemihydrate" => Some("半水合物"),
                _ => None,
            };
            if let Some(h) = hyd {
                let main = parts[..parts.len() - 1].join("; ");
                let main_zh = translate_iupac_en_to_zh(&main);
                if has_untranslated_english_residue(&main_zh) {
                    return raw.to_string();
                }
                return format!("{main_zh}（{h}）");
            }
            let translated: Vec<String> = parts.iter().map(|p| translate_semicolon_part_zh(p)).collect();
            if translated.iter().any(|t| has_untranslated_english_residue(t)) {
                return raw.to_string();
            }
            return translated.join(" · ");
        }
    }
    if raw.chars().any(|c| ('\u{4e00}'..='\u{9fa5}').contains(&c)) && !has_untranslated_english_residue(raw) {
        return raw.to_string();
    }
    for &(prefix, cat_zh) in SALT_CATION_PREFIX_ZH {
        if lower.starts_with(prefix) {
            let rest = raw[prefix.len()..].trim();
            let out = format!("{}{cat_zh}", translate_iupac_en_to_zh(rest));
            return if has_untranslated_english_residue(&out) { raw.to_string() } else { out };
        }
    }
    for (hal_en, hal_zh) in [("chloride", "氯"), ("bromide", "溴"), ("fluoride", "氟"), ("iodide", "碘")] {
        let pat = format!("oyl {hal_en}");
        if lower.ends_with(&pat) {
            let stem = raw[..raw.len() - pat.len()].trim();
            let mut stem_zh = translate_simple_segment_zh(&format!("{stem}ane"));
            if stem_zh.ends_with('烷') || stem_zh.ends_with('基') {
                stem_zh.pop();
            }
            let out = format!("{stem_zh}酰{hal_zh}");
            return if has_untranslated_english_residue(&out) { raw.to_string() } else { out };
        }
    }
    if let Some(pos) = lower.rfind(" alcohol") {
        if pos + " alcohol".len() == lower.len() {
            let mut base = translate_iupac_en_to_zh(&raw[..pos]);
            if base.ends_with('基') {
                base.pop();
            }
            let out = format!("{base}醇");
            return if has_untranslated_english_residue(&out) { raw.to_string() } else { out };
        }
    }
    if let Some(pos) = lower.rfind(" anhydride") {
        if pos + " anhydride".len() == lower.len() {
            let out = format!("{}酐", translate_iupac_en_to_zh(&raw[..pos]));
            return if has_untranslated_english_residue(&out) { raw.to_string() } else { out };
        }
    }
    if let Some(pos) = lower.rfind("-ylium") {
        if pos + "-ylium".len() == lower.len() {
            if let Some(dash_before_loc) = raw[..pos].rfind('-') {
                let loc = &raw[dash_before_loc + 1..pos];
                if !loc.is_empty() && loc.chars().all(|c| c.is_ascii_digit()) {
                    let base = format!("{}e", &raw[..dash_before_loc]);
                    let out = format!("{}-{loc}-基阳离子", translate_iupac_en_to_zh(&base));
                    return if has_untranslated_english_residue(&out) { raw.to_string() } else { out };
                }
            }
        }
    }
    let (ion_base, ion_zh_opt) = strip_trailing_en_ion_suffix(raw);
    if let Some(zh_kind) = ion_zh_opt {
        if !ion_base.is_empty() {
            if let Some(elem_zh) = lookup_element_zh_by_symbol(ion_base)
                .or_else(|| lookup_element_zh_by_name(&ion_base.to_ascii_lowercase()))
            {
                return match zh_kind {
                    "二价阳离子" | "三价阳离子" | "阳离子" | "离子" => format!("{elem_zh}离子"),
                    "二价阴离子" => format!("{elem_zh}离子(2-)"),
                    "三价阴离子" => format!("{elem_zh}离子(3-)"),
                    "阴离子" => format!("{elem_zh}负离子"),
                    _ => format!("{elem_zh}{zh_kind}"),
                };
            }
            if is_chemical_formula_token(ion_base) {
                return format!("{ion_base} {zh_kind}");
            }
            let base_zh = translate_iupac_en_to_zh(ion_base);
            if !has_untranslated_english_residue(&base_zh) {
                return format!("{base_zh}{zh_kind}");
            }
            return raw.to_string();
        }
    }

    // Recursive bracket segment translation
    let mut buf = String::new();
    let mut result = String::new();
    for ch in raw.chars() {
        if matches!(ch, '(' | ')' | '[' | ']' | '{' | '}') {
            if !buf.is_empty() {
                if (ch == ')' || ch == ']')
                    && buf.chars().all(|x| x.is_ascii_digit() || matches!(x, 'E' | 'Z' | 'R' | 'S' | 'e' | 'z' | 'r' | 's' | ','))
                {
                    result.push_str(&buf);
                } else {
                    result.push_str(&translate_simple_segment_zh(&buf));
                }
                buf.clear();
            }
            result.push(ch);
        } else {
            buf.push(ch);
        }
    }
    if !buf.is_empty() {
        result.push_str(&translate_simple_segment_zh(&buf));
    }
    if has_untranslated_english_residue(&result) {
        raw.to_string()
    } else {
        result
    }
}

pub fn ensure_ion_name_en(name_en: &str, net_charge: i32) -> String {
    let s = name_en.trim();
    if s.is_empty() || net_charge == 0 {
        return s.to_string();
    }
    let lower = s.to_ascii_lowercase();
    if net_charge > 0 {
        if ["cation", "ion", "ium", "ylium", "proton", "positron", "⁺", "+"].iter().any(|k| lower.contains(k)) {
            return s.to_string();
        }
        return match net_charge {
            1 => format!("{s} cation"),
            2 => format!("{s} dication"),
            3 => format!("{s} trication"),
            q => format!("{s} (+{q}) cation"),
        };
    }
    if ["anion", "ion", "ate", "ide", "ite", "electron", "⁻"].iter().any(|k| lower.contains(k)) || lower.ends_with('-') {
        return s.to_string();
    }
    match net_charge.abs() {
        1 => format!("{s} anion"),
        2 => format!("{s} dianion"),
        3 => format!("{s} trianion"),
        aq => format!("{s} (-{aq}) anion"),
    }
}

pub fn ensure_ion_title_zh(title_zh: &str, net_charge: i32) -> String {
    let raw = title_zh.trim();
    if raw.is_empty() || net_charge == 0 {
        return raw.to_string();
    }
    let (stripped, _) = strip_trailing_en_ion_suffix(raw);
    let s = if stripped.is_empty() { raw } else { stripped };
    if let Some(elem_zh) = lookup_element_zh_by_symbol(s)
        .or_else(|| lookup_element_zh_by_name(&s.to_ascii_lowercase()))
    {
        return if net_charge > 0 {
            format!("{elem_zh}离子")
        } else if net_charge == -1 {
            format!("{elem_zh}负离子")
        } else {
            format!("{elem_zh}离子({}-)", net_charge.abs())
        };
    }
    let sep = if s.chars().last().is_some_and(|c| c.is_ascii_alphanumeric()) { " " } else { "" };
    if net_charge > 0 {
        if ["阳离子", "正离子", "离子", "鎓", "铵", "钅", "质子", "正电子", "⁺", "+"].iter().any(|k| s.contains(k)) {
            return s.to_string();
        }
        return match net_charge {
            1 => format!("{s}{sep}阳离子"),
            2 => format!("{s}{sep}二价阳离子"),
            3 => format!("{s}{sep}三价阳离子"),
            q => format!("{s}{sep}(+{q})阳离子"),
        };
    }
    if ["阴离子", "负离子", "离子", "根", "酸根", "化物", "电子", "⁻"].iter().any(|k| s.contains(k)) || s.ends_with('-') {
        return s.to_string();
    }
    match net_charge.abs() {
        1 => format!("{s}{sep}阴离子"),
        2 => format!("{s}{sep}二价阴离子"),
        3 => format!("{s}{sep}三价阴离子"),
        aq => format!("{s}{sep}(-{aq})阴离子"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_and_stem_translations() {
        assert_eq!(translate_iupac_en_to_zh("benzene"), "苯");
        assert_eq!(translate_iupac_en_to_zh("sulfuric acid"), "硫酸");
        assert_eq!(translate_iupac_en_to_zh("potassium permanganate"), "高锰酸钾");
        assert_eq!(translate_iupac_en_to_zh("2-bromopropane"), "2-溴丙烷");
        assert_eq!(ensure_ion_name_en("methyl", 1), "methyl cation");
        assert_eq!(ensure_ion_title_zh("甲基", 1), "甲基阳离子");
    }

    #[test]
    fn no_mixed_cn_en_ion_or_salt_titles() {
        assert_eq!(translate_iupac_en_to_zh("oxygen(2-)"), "氧离子(2-)");
        assert_eq!(
            translate_iupac_en_to_zh("calcium;sodium;oxygen(2-);hydroxide"),
            "钙离子 · 钠离子 · 氧离子(2-) · 氢氧根"
        );
        assert_eq!(translate_iupac_en_to_zh("Na cation"), "钠离子");
        assert_eq!(translate_iupac_en_to_zh("CaClO anion"), "CaClO 阴离子");
        assert_eq!(ensure_ion_title_zh("Na cation", 1), "钠离子");
        assert_eq!(ensure_ion_title_zh("CaClO anion", -1), "CaClO 阴离子");
    }
}
