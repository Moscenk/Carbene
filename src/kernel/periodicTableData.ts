export type ElementCategory =
  | 'nonmetal'
  | 'noble'
  | 'alkali'
  | 'alkaline'
  | 'metalloid'
  | 'halogen'
  | 'transition'
  | 'post'
  | 'lanth'
  | 'act';

export type ElementBlock = 's' | 'p' | 'd' | 'f';
export type ElementPhase = 'solid' | 'liquid' | 'gas' | 'synthetic';

export interface PeriodicElementRecord {
  z: number;
  sym: string;
  zh: string;
  enName: string;
  mass: number;
  en: number | null; // Pauling 电负性
  ie1: number | null; // 第一电离能 (kJ/mol)
  ea: number | null; // 第一电子亲和能 (kJ/mol，正值表示放热)
  covRadius: number | null; // 共价半径 (pm)
  vdwRadius: number | null; // 范德华半径 (pm)
  mpK: number | null; // 熔点 (K)
  bpK: number | null; // 沸点 (K)
  density: number | null; // 密度 (g/cm³，气体为 g/L @ STP)
  phase: ElementPhase;
  group: number; // 1..18
  period: number; // 1..7 (8=La, 9=Ac 布局行)
  actualPeriod: number; // 真实周期 1..7
  block: ElementBlock;
  cat: ElementCategory;
  config: string; // 惰性气体简写排布
  oxStates: string; // 常见氧化态
  crystal: string; // 常见晶体结构
  discovery: string; // 发现年份
  notes?: string; // 大学化学要点
}

export const CATEGORY_LABEL_ZH: Record<ElementCategory, string> = {
  nonmetal: '活性非金属',
  noble: '稀有气体',
  alkali: '碱金属',
  alkaline: '碱土金属',
  metalloid: '类金属 / 半金属',
  halogen: '卤素',
  transition: '过渡金属',
  post: '后过渡金属',
  lanth: '镧系元素',
  act: '锕系元素',
};

export const PHASE_LABEL_ZH: Record<ElementPhase, string> = {
  solid: '固态 (s)',
  liquid: '液态 (l)',
  gas: '气态 (g)',
  synthetic: '人工合成放射性',
};

// 紧凑元组格式：[z, sym, zh, enName, mass, en, ie1, ea, covR, vdwR, mpK, bpK, density, phase, group, period, block, cat, config, oxStates, crystal, discovery, notes]
type RawRow = [
  number, string, string, string, number, number | null, number | null, number | null,
  number | null, number | null, number | null, number | null, number | null, ElementPhase,
  number, number, ElementBlock, ElementCategory, string, string, string, string, string?
];

const RAW_ELEMENTS: RawRow[] = [
  [1,'H','氢','Hydrogen',1.008,2.20,1312,72.8,31,120,14.01,20.28,0.0899,'gas',1,1,'s','nonmetal','1s¹','-1, +1','六方分子晶体','1766','最轻元素；兼具碱金属(+1)与卤素(-1)成键特征，氢键是水与生物大分子结构核心。'],
  [2,'He','氦','Helium',4.0026,null,2372,-48,28,140,0.95,4.22,0.1786,'gas',18,1,'s','noble','1s²','0','六方密堆积 (高压)','1868','全满 1s² 闭壳层，第一电离能全表最高；常压下即使接近 0 K 也不凝固。'],
  [3,'Li','锂','Lithium',6.94,0.98,520,59.6,128,182,453.65,1603,0.534,'solid',1,2,'s','alkali','[He] 2s¹','+1','体心立方 (bcc)','1817','最轻金属；与 Mg 具对角线规则（Li₂CO₃ 难溶、LiOH 碱性较弱、与 N₂ 直接生成 Li₃N）。'],
  [4,'Be','铍','Beryllium',9.0122,1.57,900,-50,96,153,1560,2742,1.85,'solid',2,2,'s','alkaline','[He] 2s²','+2','六方密堆积 (hcp)','1798','离子势极高导致强共价性；与 Al 具对角线规则，Be(OH)₂ 与 BeO 呈两性。'],
  [5,'B','硼','Boron',10.81,2.04,801,26.7,84,192,2349,4200,2.34,'solid',13,2,'p','metalloid','[He] 2s²2p¹','+3','菱方二十面体网络','1808','典型缺电子原子；硼烷形成三中心二电子 (3c-2e) 氢桥键，BF₃ 为强路易斯酸。'],
  [6,'C','碳','Carbon',12.011,2.55,1086,121.8,76,170,3823,4098,2.267,'solid',14,2,'p','nonmetal','[He] 2s²2p²','-4..+4','金刚石/石墨/富勒烯','史前','sp³/sp²/sp 杂化赋予极强成链与成环能力，是有机化学与生命分子的骨架元素。'],
  [7,'N','氮','Nitrogen',14.007,3.04,1402,-7,71,155,63.15,77.36,1.251,'gas',15,2,'p','nonmetal','[He] 2s²2p³','-3..+5','六方分子晶体','1772','2p³ 半满稳定构型致第一电离能高于 O；N≡N 三键键能达 945 kJ/mol，动力学极惰性。'],
  [8,'O','氧','Oxygen',15.999,3.44,1314,141.0,66,152,54.36,90.20,1.429,'gas',16,2,'p','nonmetal','[He] 2s²2p⁴','-2, -1','单斜分子晶体','1774','分子轨道 π*₂p 含 2 个未成对电子，故液氧呈顺磁性；强氧化剂与主要氢键受体。'],
  [9,'F','氟','Fluorine',18.998,3.98,1681,328.0,57,147,53.53,85.03,1.696,'gas',17,2,'p','halogen','[He] 2s²2p⁵','-1','单斜分子晶体','1886','Pauling 电负性最高(3.98)；因 2p 电子排斥大，电子亲和能略低于 Cl，F₂ 键能偏低且氧化性最强。'],
  [10,'Ne','氖','Neon',20.180,null,2081,-116,58,154,24.56,27.07,0.900,'gas',18,2,'p','noble','[He] 2s²2p⁶','0','面心立方 (fcc)','1898','第二周期 2s²2p⁶ 八隅体闭壳层，迄今未发现热力学稳定的中性化合物。'],
  [11,'Na','钠','Sodium',22.990,0.93,496,52.8,166,227,370.87,1156,0.971,'solid',1,3,'s','alkali','[Ne] 3s¹','+1','体心立方 (bcc)','1807','强还原性碱金属，遇水剧烈放氢；在空气中燃烧主要生成过氧化钠 Na₂O₂。'],
  [12,'Mg','镁','Magnesium',24.305,1.31,738,-40,141,173,923,1363,1.738,'solid',2,3,'s','alkaline','[Ne] 3s²','+2','六方密堆积 (hcp)','1755','Grignard 试剂 (RMgX) 核心金属；叶绿素卟啉环中心离子，与热水反应缓慢放氢。'],
  [13,'Al','铝','Aluminum',26.982,1.61,578,42.5,121,184,933.47,2792,2.70,'solid',13,3,'p','post','[Ne] 3s²3p¹','+3','面心立方 (fcc)','1825','典型两性金属，表面致密 Al₂O₃ 钝化膜防腐蚀；无水 AlCl₃ 为强路易斯酸，常以二聚体存在。'],
  [14,'Si','硅','Silicon',28.085,1.90,787,133.6,111,210,1687,3538,2.329,'solid',14,3,'p','metalloid','[Ne] 3s²3p²','-4, +4','金刚石型立方','1824','半导体基石；因 3p-3p π 键弱，SiO₂ 形成三维共价网状晶体而非分子晶体 CO₂。'],
  [15,'P','磷','Phosphorus',30.974,2.19,1012,72.0,107,180,317.3,553.7,1.823,'solid',15,3,'p','nonmetal','[Ne] 3s²3p³','-3, +3, +5','白磷(P₄)/红磷/黑磷','1669','3p³ 半满致第一电离能高于 S；白磷 P₄ 键角 60° 张力大易自燃，磷酸盐为 ATP/DNA 骨架。'],
  [16,'S','硫','Sulfur',32.06,2.58,1000,200.4,105,180,388.36,717.8,2.07,'solid',16,3,'p','nonmetal','[Ne] 3s²3p⁴','-2, +4, +6','正交 S₈ 皇冠环','史前','常温以皇冠型 S₈ 分子存在；氧化态跨度 -2 至 +6，浓硫酸兼具强酸性、脱水与氧化性。'],
  [17,'Cl','氯','Chlorine',35.45,3.16,1251,349.0,102,175,171.6,239.11,3.214,'gas',17,3,'p','halogen','[Ne] 3s²3p⁵','-1, +1, +3, +5, +7','正交分子晶体','1774','全周期表第一电子亲和能最高 (349 kJ/mol)；可形成 ClO⁻ 至 ClO₄⁻ 全系列含氧酸。'],
  [18,'Ar','氩','Argon',39.948,null,1521,-96,106,188,83.80,87.30,1.784,'gas',18,3,'p','noble','[Ne] 3s²3p⁶','0','面心立方 (fcc)','1894','空气中含量第三气体 (~0.93%)；无水无氧 Schlenk 操作与手套箱标准惰性保护气。'],
  [19,'K','钾','Potassium',39.098,0.82,419,48.4,203,275,336.53,1032,0.862,'solid',1,4,'s','alkali','[Ar] 4s¹','+1','体心立方 (bcc)','1807','极活泼碱金属，焰色呈紫色；燃烧主要生成超氧化钾 KO₂，遇水剧烈放热着火。'],
  [20,'Ca','钙','Calcium',40.078,1.00,590,2.37,176,231,1115,1757,1.54,'solid',2,4,'s','alkaline','[Ar] 4s²','+2','面心立方 (fcc)','1808','典型碱土金属，焰色砖红；CaCO₃/CaSO₄ 溶解度与水硬度、生物矿化密切相关。'],
  [21,'Sc','钪','Scandium',44.956,1.36,633,18.1,170,211,1814,3109,2.985,'solid',3,4,'d','transition','[Ar] 3d¹4s²','+3','六方密堆积 (hcp)','1879','首个 3d 过渡金属；Sc(OTf)₃ 为水相稳定的强路易斯酸催化剂，仅具 +3 稳定态。'],
  [22,'Ti','钛','Titanium',47.867,1.54,659,7.6,160,null,1941,3560,4.506,'solid',4,4,'d','transition','[Ar] 3d²4s²','+2, +3, +4','六方密堆积 (hcp)','1791','比强度高且耐蚀；TiCl₄ 极易水解冒白烟，Ti(OiPr)₄ 是 Sharpless 不对称环氧化核心。'],
  [23,'V','钒','Vanadium',50.942,1.63,651,50.6,153,null,2183,3680,6.11,'solid',5,4,'d','transition','[Ar] 3d³4s²','+2, +3, +4, +5','体心立方 (bcc)','1801','水溶液中 +5(黄)/+4(蓝)/+3(绿)/+2(紫) 四种价态颜色鲜明；V₂O₅ 是接触法制硫酸催化剂。'],
  [24,'Cr','铬','Chromium',51.996,1.66,653,64.3,139,null,2180,2944,7.15,'solid',6,4,'d','transition','[Ar] 3d⁵4s¹','+2, +3, +6','体心立方 (bcc)','1797','洪特规则特例：3d⁵ 半满交换能稳定化使排布为 3d⁵4s¹；Cr(VI) 具强氧化性与致癌性。'],
  [25,'Mn','锰','Manganese',54.938,1.55,717,-50,139,null,1519,2334,7.21,'solid',7,4,'d','transition','[Ar] 3d⁵4s²','+2, +4, +7','复杂立方 (α-Mn)','1774','最高氧化态达 +7 (KMnO₄ 强氧化剂)；Mn²⁺ 为 3d⁵ 高自旋几乎无色，MnO₂ 催化分解 H₂O₂。'],
  [26,'Fe','铁','Iron',55.845,1.83,762,15.7,132,null,1811,3134,7.874,'solid',8,4,'d','transition','[Ar] 3d⁶4s²','+2, +3','体心立方 (α-Fe)','史前','铁磁性金属；Fe²⁺/Fe³⁺ 氧化还原与血红蛋白载氧、哈伯法合成氨催化剂紧密相关。'],
  [27,'Co','钴','Cobalt',58.933,1.88,760,63.7,126,null,1768,3200,8.90,'solid',9,4,'d','transition','[Ar] 3d⁷4s²','+2, +3','六方密堆积 (hcp)','1735','Co(III) 八面体配合物多呈低自旋动力学惰性（维尔纳配位化学经典研究体系）；维生素 B₁₂ 中心。'],
  [28,'Ni','镍','Nickel',58.693,1.91,737,112.0,124,163,1728,3186,8.908,'solid',10,4,'d','transition','[Ar] 3d⁸4s²','+2','面心立方 (fcc)','1751','Raney Ni 为经典催化加氢催化剂；Ni²⁺ 遇丁二酮肟生成特征鲜红色螯合沉淀。'],
  [29,'Cu','铜','Copper',63.546,1.90,745,118.4,132,140,1357.77,2835,8.96,'solid',11,4,'d','transition','[Ar] 3d¹⁰4s¹','+1, +2','面心立方 (fcc)','史前','3d¹⁰ 全满异常排布；Cu²⁺ (d⁹) 具有显著 Jahn–Teller 畸变，水合铜离子呈天蓝色。'],
  [30,'Zn','锌','Zinc',65.38,1.65,906,-58,122,139,692.68,1180,7.14,'solid',12,4,'d','transition','[Ar] 3d¹⁰4s²','+2','六方密堆积 (hcp)','史前','d¹⁰ 闭壳层致 Zn²⁺ 无色且无 d-d 跃迁；Zn(OH)₂ 两性，广泛用于 Clemmensen/Reformatsky 反应。'],
  [31,'Ga','镓','Gallium',69.723,1.81,579,28.9,122,187,302.91,2477,5.91,'solid',13,4,'p','post','[Ar] 3d¹⁰4s²4p¹','+3','正交晶体','1875','熔点仅 29.76 °C（手心可熔）而沸点高达 2204 °C；GaAs/GaN 是核心化合物半导体。'],
  [32,'Ge','锗','Germanium',72.630,2.01,762,119.0,120,211,1211.4,3106,5.323,'solid',14,4,'p','metalloid','[Ar] 3d¹⁰4s²4p²','+2, +4','金刚石型立方','1886','门捷列夫预言的“类硅”，早期晶体管与红外光学窗口核心半导体材料。'],
  [33,'As','砷','Arsenic',74.922,2.18,947,78.0,119,185,1090,887,5.727,'solid',15,4,'p','metalloid','[Ar] 3d¹⁰4s²4p³','-3, +3, +5','菱方层状','史前','常压 614 °C 直接升华；As(III)/As(V) 氧化物具剧毒，马氏试砷法可检出痕量砷。'],
  [34,'Se','硒','Selenium',78.971,2.55,941,195.0,120,190,494,958,4.81,'solid',16,4,'p','nonmetal','[Ar] 3d¹⁰4s²4p⁴','-2, +4, +6','六方螺旋链','1817','具显著光电导效应；硒代半胱氨酸被称为第 21 种编码氨基酸，具抗氧化功能。'],
  [35,'Br','溴','Bromine',79.904,2.96,1140,324.6,120,185,265.8,332.0,3.1028,'liquid',17,4,'p','halogen','[Ar] 3d¹⁰4s²4p⁵','-1, +1, +5','正交分子晶体','1826','常温唯二液态元素（暗红棕色易挥发）；Br₂/CCl₄ 用于烯烃亲电加成鉴别。'],
  [36,'Kr','氪','Krypton',83.798,3.00,1351,-96,116,202,115.79,119.93,3.749,'gas',18,4,'p','noble','[Ar] 3d¹⁰4s²4p⁶','0, +2','面心立方 (fcc)','1898','在低温放电条件下可与 F₂ 生成 KrF₂（极强氟化剂）。'],
  [37,'Rb','铷','Rubidium',85.468,0.82,403,46.9,220,303,312.46,961,1.532,'solid',1,5,'s','alkali','[Kr] 5s¹','+1','体心立方 (bcc)','1861','极活泼软金属，原子钟与激光冷却玻色–爱因斯坦凝聚经典体系。'],
  [38,'Sr','锶','Strontium',87.62,0.95,550,5.0,195,249,1050,1655,2.64,'solid',2,5,'s','alkaline','[Kr] 5s²','+2','面心立方 (fcc)','1790','焰色呈深洋红色（烟花红光来源）；化学性质介于 Ca 与 Ba 之间。'],
  [39,'Y','钇','Yttrium',88.906,1.22,600,29.6,190,null,1799,3609,4.472,'solid',3,5,'d','transition','[Kr] 4d¹5s²','+3','六方密堆积 (hcp)','1794','稀土成员；YBCO 高温超导体与 Nd:YAG 固体激光晶体关键组分。'],
  [40,'Zr','锆','Zirconium',91.224,1.33,640,41.1,175,null,2128,4682,6.52,'solid',4,5,'d','transition','[Kr] 4d²5s²','+4','六方密堆积 (hcp)','1789','因镧系收缩与 Hf 原子半径几乎相同、化学性质极相似；热中子吸收截面极低。'],
  [41,'Nb','铌','Niobium',92.906,1.60,652,86.1,164,null,2750,5017,8.57,'solid',5,5,'d','transition','[Kr] 4d⁴5s¹','+5','体心立方 (bcc)','1801','异常排布 4d⁴5s¹；NbTi 与 Nb₃Sn 是 MRI 及粒子加速器超导磁体主力材料。'],
  [42,'Mo','钼','Molybdenum',95.95,2.16,684,71.9,154,null,2896,4912,10.28,'solid',6,5,'d','transition','[Kr] 4d⁵5s¹','+4, +6','体心立方 (bcc)','1778','4d⁵5s¹ 半满异常排布；固氮酶 FeMo-辅因子活性中心，MoS₂ 为二维层状催化剂。'],
  [43,'Tc','锝','Technetium',98,1.90,702,53.0,147,null,2430,4538,11.0,'synthetic',7,5,'d','transition','[Kr] 4d⁵5s²','+4, +7','六方密堆积 (hcp)','1937','最轻的纯放射性元素（无稳定同位素）；⁹⁹ᵐTc 广泛用于核医学显像。'],
  [44,'Ru','钌','Ruthenium',101.07,2.20,710,101.3,146,null,2607,4423,12.45,'solid',8,5,'d','transition','[Kr] 4d⁷5s¹','+2, +3, +4, +8','六方密堆积 (hcp)','1844','异常排布 4d⁷5s¹；Grubbs 烯烃复分解催化剂与光敏剂 [Ru(bpy)₃]²⁺ 核心金属。'],
  [45,'Rh','铑','Rhodium',102.91,2.28,720,109.7,142,null,2237,3968,12.41,'solid',9,5,'d','transition','[Kr] 4d⁸5s¹','+1, +3','面心立方 (fcc)','1803','异常排布 4d⁸5s¹；Wilkinson 均相加氢催化剂与三元汽车尾气催化核心。'],
  [46,'Pd','钯','Palladium',106.42,2.20,804,54.2,139,163,1828.05,3236,12.023,'solid',10,5,'d','transition','[Kr] 4d¹⁰','0, +2, +4','面心立方 (fcc)','1803','唯一基态 5s⁰ 异常排布 (4d¹⁰)；Suzuki/Heck/Sonogashira 交叉偶联与 Pd/C 氢化之王。'],
  [47,'Ag','银','Silver',107.87,1.93,731,125.6,145,172,1234.93,2435,10.49,'solid',11,5,'d','transition','[Kr] 4d¹⁰5s¹','+1','面心立方 (fcc)','史前','4d¹⁰5s¹ 异常排布；导电导热率全金属第一，卤化银光敏性与溶度积梯度为无机经典。'],
  [48,'Cd','镉','Cadmium',112.41,1.69,868,-68,144,158,594.22,1040,8.65,'solid',12,5,'d','transition','[Kr] 4d¹⁰5s²','+2','六方密堆积 (hcp)','1817','d¹⁰ 满壳层重金属（具毒）；CdSe/CdTe 量子点展现典型量子限域发光效应。'],
  [49,'In','铟','Indium',114.82,1.78,558,28.9,142,193,429.75,2345,7.31,'solid',13,5,'p','post','[Kr] 4d¹⁰5s²5p¹','+1, +3','体心四方','1863','极软低熔金属；氧化铟锡 (ITO) 是透明导电触摸屏核心薄膜材料。'],
  [50,'Sn','锡','Tin',118.71,1.96,709,107.3,139,217,505.08,2875,7.31,'solid',14,5,'p','post','[Kr] 4d¹⁰5s²5p²','+2, +4','白锡(四方)/灰锡(立方)','史前','白锡 (β-Sn) 在 13.2 °C 以下可转变为粉末状灰锡 (α-Sn，锡疫)；SnCl₂ 具强还原性。'],
  [51,'Sb','锑','Antimony',121.76,2.05,834,103.2,139,206,903.78,1860,6.697,'solid',15,5,'p','metalloid','[Kr] 4d¹⁰5s²5p³','-3, +3, +5','菱方层状','史前','典型类金属，凝固时体积膨胀；SbF₅ 为极强路易斯酸（与 HF 构成魔酸超强酸）。'],
  [52,'Te','碲','Tellurium',127.60,2.10,869,190.2,138,206,722.66,1261,6.24,'solid',16,5,'p','metalloid','[Kr] 4d¹⁰5s²5p⁴','-2, +4, +6','六方螺旋链','1782','原子量大于紧随其后的碘 (126.90)，凸显周期表按原子序数 Z 而非原子量排列。'],
  [53,'I','碘','Iodine',126.90,2.66,1008,295.2,139,198,386.85,457.4,4.933,'solid',17,5,'p','halogen','[Kr] 4d¹⁰5s²5p⁵','-1, +1, +5, +7','正交分子晶体','1811','紫黑色易升华晶体；I₂ 与淀粉形成深蓝色包合物，I₃⁻ 易溶于碘化钾溶液。'],
  [54,'Xe','氙','Xenon',131.29,2.60,1170,-77,140,216,161.4,165.03,5.894,'gas',18,5,'p','noble','[Kr] 4d¹⁰5s²5p⁶','0, +2, +4, +6, +8','面心立方 (fcc)','1898','1962 年 Bartlett 合成 XePtF₆ 打破稀有气体绝对惰性神话；XeF₂/XeF₄/XeF₆ 为 VSEPR 经典。'],
  [55,'Cs','铯','Cesium',132.91,0.79,376,45.5,244,343,301.59,944,1.93,'solid',1,6,'s','alkali','[Xe] 6s¹','+1','体心立方 (bcc)','1860','稳定元素中电负性最低、第一电离能最低、原子半径最大；¹³³Cs 定义国际单位制“秒”。'],
  [56,'Ba','钡','Barium',137.33,0.89,503,13.95,215,268,1000,2170,3.51,'solid',2,6,'s','alkaline','[Xe] 6s²','+2','体心立方 (bcc)','1808','BaSO₄ 难溶于水与酸（Ksp ≈ 1.1×10⁻¹⁰），用作消化道 X 光造影剂（钡餐）。'],
  [57,'La','镧','Lanthanum',138.91,1.10,538,48.0,207,null,1193,3737,6.162,'solid',4,8,'f','lanth','[Xe] 5d¹6s²','+3','双六方密堆积','1839','镧系起点，基态先填 5d¹6s² 而非 4f¹；镧系收缩深刻影响第 6 周期过渡金属性质。'],
  [58,'Ce','铈','Cerium',140.12,1.12,534,55.0,204,null,1068,3716,6.77,'solid',5,8,'f','lanth','[Xe] 4f¹5d¹6s²','+3, +4','面心立方 (fcc)','1803','丰度最高稀土；Ce(IV) 为 4f⁰ 稳定态，硝酸铈铵 (CAN) 是常用单电子氧化剂。'],
  [59,'Pr','镨','Praseodymium',140.91,1.13,527,93.0,203,null,1208,3793,6.77,'solid',6,8,'f','lanth','[Xe] 4f³6s²','+3','双六方密堆积','1885','玻璃护目镜着色剂（滤除钠黄光），与 Nd 共用于高性能稀土永磁合金。'],
  [60,'Nd','钕','Neodymium',144.24,1.14,533,184.9,201,null,1297,3347,7.01,'solid',7,8,'f','lanth','[Xe] 4f⁴6s²','+3','双六方密堆积','1885','Nd₂Fe₁₄B 为迄今磁能积最高永磁材料；Nd:YAG 激光器输出 1064 nm 近红外光。'],
  [61,'Pm','钷','Promethium',145,1.13,540,12.5,199,null,1315,3273,7.26,'synthetic',8,8,'f','lanth','[Xe] 4f⁵6s²','+3','双六方密堆积','1945','镧系中唯一纯放射性元素，用于微型核电池与夜光涂料。'],
  [62,'Sm','钐','Samarium',150.36,1.17,545,15.6,198,null,1345,2067,7.52,'solid',9,8,'f','lanth','[Xe] 4f⁶6s²','+2, +3','菱方晶体','1879','SmI₂ (Kagan 试剂) 是有机合成中极具选择性的温和单电子还原剂；SmCo₅ 耐高温永磁。'],
  [63,'Eu','铕','Europium',151.96,1.20,547,11.2,198,null,1099,1802,5.244,'solid',10,8,'f','lanth','[Xe] 4f⁷6s²','+2, +3','体心立方 (bcc)','1901','Eu²⁺ 具有 4f⁷ 半满稳定构型故 +2 态稳定；Eu³⁺ 具特征红光发射，用于荧光防伪。'],
  [64,'Gd','钆','Gadolinium',157.25,1.20,593,13.2,196,null,1585,3546,7.90,'solid',11,8,'f','lanth','[Xe] 4f⁷5d¹6s²','+3','六方密堆积 (hcp)','1880','4f⁷ 半满异常排布，Gd³⁺ 含 7 个未成对电子，强顺磁性用作临床 MRI 造影剂核心。'],
  [65,'Tb','铽','Terbium',158.93,1.20,566,112.4,194,null,1629,3503,8.23,'solid',12,8,'f','lanth','[Xe] 4f⁹6s²','+3','六方密堆积 (hcp)','1843','Tb³⁺ 具特征强绿光荧光，用于三基色荧光粉与磁致伸缩合金 (Terfenol-D)。'],
  [66,'Dy','镝','Dysprosium',162.50,1.22,573,34.0,192,null,1680,2840,8.54,'solid',13,8,'f','lanth','[Xe] 4f¹⁰6s²','+3','六方密堆积 (hcp)','1886','极高磁矩与热中子吸收截面，掺杂于钕铁硼磁体可显著提高矫顽力与耐温性。'],
  [67,'Ho','钬','Holmium',164.93,1.23,581,32.6,192,null,1734,2993,8.79,'solid',14,8,'f','lanth','[Xe] 4f¹¹6s²','+3','六方密堆积 (hcp)','1878','自然界所有元素中磁矩最高；Ho:YAG 激光广泛用于微创外科手术。'],
  [68,'Er','铒','Erbium',167.26,1.24,589,30.1,189,null,1802,3141,9.066,'solid',15,8,'f','lanth','[Xe] 4f¹²6s²','+3','六方密堆积 (hcp)','1843','Er³⁺ 在 1550 nm 通信窗口放大光信号，是掺铒光纤放大器 (EDFA) 核心。'],
  [69,'Tm','铥','Thulium',168.93,1.25,597,99.0,190,null,1818,2223,9.32,'solid',16,8,'f','lanth','[Xe] 4f¹³6s²','+3','六方密堆积 (hcp)','1879','最稀有的稳定稀土元素之一，用于便携式 X 射线源与掺铥光纤激光器。'],
  [70,'Yb','镱','Ytterbium',173.05,1.10,603,-1.9,187,null,1097,1469,6.90,'solid',17,8,'f','lanth','[Xe] 4f¹⁴6s²','+2, +3','面心立方 (fcc)','1878','Yb²⁺ 为 4f¹⁴ 全满稳定构型；Yb(OTf)₃ 为水相兼容路易斯酸，Yb 光晶格钟精度极高。'],
  [71,'Lu','镥','Lutetium',174.97,1.27,524,33.4,187,null,1925,3675,9.841,'solid',18,8,'f','lanth','[Xe] 4f¹⁴5d¹6s²','+3','六方密堆积 (hcp)','1907','镧系末位元素，半径最小、密度与硬度最高；Lu-177 用于靶向放射性核素治疗。'],
  [72,'Hf','铪','Hafnium',178.49,1.30,659,17.2,175,null,2506,4876,13.31,'solid',4,6,'d','transition','[Xe] 4f¹⁴5d²6s²','+4','六方密堆积 (hcp)','1923','受镧系收缩影响与 Zr 极难分离；HfO₂ 为先进制程芯片高介电常数 (High-k) 栅介质。'],
  [73,'Ta','钽','Tantalum',180.95,1.50,761,31.0,170,null,3290,5731,16.69,'solid',5,6,'d','transition','[Xe] 4f¹⁴5d³6s²','+5','体心立方 (bcc)','1802','极耐王水以外几乎所有酸蚀（表面 Ta₂O₅ 致密膜），广泛用于高可靠钽电容器与外科植入物。'],
  [74,'W','钨','Tungsten',183.84,2.36,770,78.6,162,null,3695,5828,19.25,'solid',6,6,'d','transition','[Xe] 4f¹⁴5d⁴6s²','+4, +6','体心立方 (bcc)','1783','所有金属中熔点最高 (3422 °C)；碳化钨 WC 硬度极高，用作切削刀具。'],
  [75,'Re','铼','Rhenium',186.21,1.90,760,5.8,151,null,3459,5869,21.02,'solid',7,6,'d','transition','[Xe] 4f¹⁴5d⁵6s²','+4, +7','六方密堆积 (hcp)','1925','单晶高温合金关键添加元素（航空发动机涡轮叶片）；[Re₂Cl₈]²⁻ 含经典四重金属–金属键。'],
  [76,'Os','锇','Osmium',190.23,2.20,840,106.1,144,null,3306,5285,22.59,'solid',8,6,'d','transition','[Xe] 4f¹⁴5d⁶6s²','+4, +8','六方密堆积 (hcp)','1803','自然界密度最高元素 (22.59 g/cm³)；OsO₄ 为烯烃顺式双羟化经典氧化剂（易挥发剧毒）。'],
  [77,'Ir','铱','Iridium',192.22,2.20,880,150.9,141,null,2719,4701,22.56,'solid',9,6,'d','transition','[Xe] 4f¹⁴5d⁷6s²','+1, +3, +4','面心立方 (fcc)','1803','耐腐蚀性之最（甚至不溶于王水）；Ir(III) 配合物是 OLED 磷光发射与光氧化还原催化主力。'],
  [78,'Pt','铂','Platinum',195.08,2.28,870,205.3,136,175,2041.4,4098,21.45,'solid',10,6,'d','transition','[Xe] 4f¹⁴5d⁹6s¹','+2, +4','面心立方 (fcc)','1735','异常排布 5d⁹6s¹；氢燃料电池电极、催化加氢与抗癌配合物顺铂 cis-[Pt(NH₃)₂Cl₂] 核心。'],
  [79,'Au','金','Gold',196.97,2.54,890,222.8,136,166,1337.33,3129,19.30,'solid',11,6,'d','transition','[Xe] 4f¹⁴5d¹⁰6s¹','+1, +3','面心立方 (fcc)','史前','相对论效应使 6s 收缩、5d 扩张，赋予金黄色泽、高电负性(2.54)及化学惰性（仅溶于王水/氰化物）。'],
  [80,'Hg','汞','Mercury',200.59,2.00,1007,-48,132,155,234.32,629.88,13.534,'liquid',12,6,'d','transition','[Xe] 4f¹⁴5d¹⁰6s²','+1, +2','菱方晶体 (低温)','史前','相对论 6s² 惰性电子对效应削弱金属键，使其成为常温唯一液态金属；亚汞离子以 Hg₂²⁺ 双聚体存在。'],
  [81,'Tl','铊','Thallium',204.38,1.62,589,30.9,145,196,577,1746,11.85,'solid',13,6,'p','post','[Xe] 4f¹⁴5d¹⁰6s²6p¹','+1, +3','六方密堆积 (hcp)','1861','典型惰性电子对效应：Tl(I) 比 Tl(III) 更稳定，Tl⁺ 半径似 K⁺ 故具极高生物毒性。'],
  [82,'Pb','铅','Lead',207.2,2.33,716,35.1,146,202,600.61,2022,11.34,'solid',14,6,'p','post','[Xe] 4f¹⁴5d¹⁰6s²6p²','+2, +4','面心立方 (fcc)','史前','惰性电子对效应致 Pb(II) 稳定而 PbO₂ 呈强氧化性；铅酸蓄电池电极核心。'],
  [83,'Bi','铋','Bismuth',208.98,2.02,703,91.2,148,207,544.7,1837,9.78,'solid',15,6,'p','post','[Xe] 4f¹⁴5d¹⁰6s²6p³','+3, +5','菱方晶体','史前','抗磁性最强的天然金属，低毒重金属；NaBiO₃ (Bi⁵⁺) 氧化性极强，可将 Mn²⁺ 氧化为 MnO₄⁻。'],
  [84,'Po','钋','Polonium',209,2.00,812,183.3,140,197,527,1235,9.196,'solid',16,6,'p','metalloid','[Xe] 4f¹⁴5d¹⁰6s²6p⁴','+2, +4','简单立方 (α-Po)','1898','居里夫妇发现，唯一常温呈简单立方晶体结构的金属，强 α 放射性。'],
  [85,'At','砹','Astatine',210,2.20,899,233.1,150,202,575,610,null,'solid',17,6,'p','halogen','[Xe] 4f¹⁴5d¹⁰6s²6p⁵','-1, +1','推测面心立方','1940','地壳中最稀有的天然放射性卤素，²¹¹At 用于靶向 α 粒子放疗研究。'],
  [86,'Rn','氡','Radon',222,null,1037,-68,150,220,202,211.3,9.73,'gas',18,6,'p','noble','[Xe] 4f¹⁴5d¹⁰6s²6p⁶','0, +2','面心立方 (低温)','1900','铀/钍衰变链产生的放射性重稀有气体，室内累积需通风防护。'],
  [87,'Fr','钫','Francium',223,0.70,380,46.9,260,348,300,950,null,'synthetic',1,7,'s','alkali','[Rn] 7s¹','+1','推测体心立方','1939','极不稳定放射性碱金属（最稳定同位素 ²²³Fr 半衰期仅 22 分钟）。'],
  [88,'Ra','镭','Radium',226,0.90,509,9.6,221,283,973,2010,5.5,'solid',2,7,'s','alkaline','[Rn] 7s²','+2','体心立方 (bcc)','1898','强放射性碱土金属，居里夫妇从沥青铀矿中分离，化学性质类似 Ba。'],
  [89,'Ac','锕','Actinium',227,1.10,499,33.8,215,null,1323,3471,10.07,'solid',4,9,'f','act','[Rn] 6d¹7s²','+3','面心立方 (fcc)','1899','锕系起点元素，强放射性在暗处发出淡蓝色切伦科夫/电离荧光。'],
  [90,'Th','钍','Thorium',232.04,1.30,587,58.6,206,null,2115,5061,11.72,'solid',5,9,'f','act','[Rn] 6d²7s²','+4','面心立方 (fcc)','1828','丰度为铀的 3–4 倍，熔盐堆潜在核燃料；基态 6d²7s² 无 5f 电子。'],
  [91,'Pa','镤','Protactinium',231.04,1.50,568,53.0,200,null,1841,4300,15.37,'solid',6,9,'f','act','[Rn] 5f²6d¹7s²','+4, +5','体心四方','1913','首现 5f 电子填充的锕系元素，高放射性且极稀有。'],
  [92,'U','铀','Uranium',238.03,1.38,598,30.4,196,186,1405.3,4404,19.1,'solid',7,9,'f','act','[Rn] 5f³6d¹7s²','+3, +4, +5, +6','正交晶体','1789','²³⁵U 为核裂变燃料；水溶液中常以线形铀酰离子 [UO₂]²⁺ 存在（黄绿色荧光）。'],
  [93,'Np','镎','Neptunium',237,1.36,605,45.8,190,null,917,4273,20.45,'synthetic',8,9,'f','act','[Rn] 5f⁴6d¹7s²','+3..+7','正交晶体','1940','首个合成的超铀元素，氧化态丰富（+3 至 +7）。'],
  [94,'Pu','钚','Plutonium',244,1.28,585,-48.3,187,null,912.5,3501,19.816,'synthetic',9,9,'f','act','[Rn] 5f⁶7s²','+3..+6','单斜 (6 种同素异形体)','1940','常温至熔点具 6 种晶型相变；²³⁸Pu 用作深空探测器放射性同位素热电机 (RTG)。'],
  [95,'Am','镅','Americium',243,1.30,578,9.9,180,null,1449,2880,12.0,'synthetic',10,9,'f','act','[Rn] 5f⁷7s²','+3','双六方密堆积','1944','²⁴¹Am 曾广泛用于电离式烟雾探测器中的微量 α 放射源。'],
  [96,'Cm','锔','Curium',247,1.30,581,27.2,169,null,1613,3383,13.51,'synthetic',11,9,'f','act','[Rn] 5f⁷6d¹7s²','+3','双六方密堆积','1944','5f⁷ 半满异常排布，类似 Gd；用于火星车 α 粒子 X 射线光谱仪。'],
  [97,'Bk','锫','Berkelium',247,1.30,601,-165,168,null,1259,2900,14.78,'synthetic',12,9,'f','act','[Rn] 5f⁹7s²','+3, +4','双六方密堆积','1949','用于合成 117 号元素鿬 (Ts) 的靶核材料。'],
  [98,'Cf','锎','Californium',251,1.30,608,-97,168,null,1173,1743,15.1,'synthetic',13,9,'f','act','[Rn] 5f¹⁰7s²','+3','双六方密堆积','1950','²⁵²Cf 是极强自发裂变中子源，用于核反应堆启动与中子活化分析。'],
  [99,'Es','锿','Einsteinium',252,1.30,619,-29,165,null,1133,1269,8.84,'synthetic',14,9,'f','act','[Rn] 5f¹¹7s²','+3','面心立方 (fcc)','1952','首次在热核试验残骸中发现的锕系重元素。'],
  [100,'Fm','镄','Fermium',257,1.30,627,34,167,null,1800,null,null,'synthetic',15,9,'f','act','[Rn] 5f¹²7s²','+3','未知','1952','可通过中子俘获逐级合成的最重元素。'],
  [101,'Md','钔','Mendelevium',258,1.30,635,94,173,null,1100,null,null,'synthetic',16,9,'f','act','[Rn] 5f¹³7s²','+2, +3','未知','1955','纪念元素周期表创始人门捷列夫，单原子化学实验证明其 +2/+3 态。'],
  [102,'No','锘','Nobelium',259,1.30,642,-223,176,null,1100,null,null,'synthetic',17,9,'f','act','[Rn] 5f¹⁴7s²','+2, +3','未知','1958','5f¹⁴ 全满稳定构型，在水溶液中 +2 态比 +3 态更稳定（与 Yb 类似但更显著）。'],
  [103,'Lr','铹','Lawrencium',266,1.30,470,-30,161,null,1900,null,null,'synthetic',18,9,'f','act','[Rn] 5f¹⁴7s²7p¹','+3','未知','1961','强相对论效应使最外层填入 7p¹ 而非 6d¹，第一电离能显著降低。'],
  [104,'Rf','𬬻','Rutherfordium',267,null,580,null,157,null,null,null,null,'synthetic',4,7,'d','transition','[Rn] 5f¹⁴6d²7s²','+4','未知','1964','首个超锕系（第 7 周期 d 区）元素，化学性质似 Zr/Hf。'],
  [105,'Db','𬭊','Dubnium',268,null,665,null,149,null,null,null,null,'synthetic',5,7,'d','transition','[Rn] 5f¹⁴6d³7s²','+5','未知','1968','超重过渡金属，化学行为近似 Nb/Ta。'],
  [106,'Sg','𬭳','Seaborgium',269,null,757,null,143,null,null,null,null,'synthetic',6,7,'d','transition','[Rn] 5f¹⁴6d⁴7s²','+6','未知','1974','气相单原子实验证实可生成挥发性 Sg(CO)₆，符合第 6 族规律。'],
  [107,'Bh','𬭛','Bohrium',270,null,740,null,141,null,null,null,null,'synthetic',7,7,'d','transition','[Rn] 5f¹⁴6d⁵7s²','+7','未知','1981','纪念玻尔；单原子热色谱证实生成类似 ReO₃Cl 的 BhO₃Cl。'],
  [108,'Hs','𬭶','Hassium',277,null,730,null,134,null,null,null,null,'synthetic',8,7,'d','transition','[Rn] 5f¹⁴6d⁶7s²','+8','未知','1984','可形成易挥发四氧化物 HsO₄，验证其作为 Os 同族元素特性。'],
  [109,'Mt','鿏','Meitnerium',278,null,800,null,129,null,null,null,null,'synthetic',9,7,'d','transition','[Rn] 5f¹⁴6d⁷7s²','+3, +6','未知','1982','纪念核裂变发现者莉泽·迈特纳，人工合成超重元素。'],
  [110,'Ds','𫟼','Darmstadtium',281,null,960,null,128,null,null,null,null,'synthetic',10,7,'d','transition','[Rn] 5f¹⁴6d⁸7s²','+2, +4','未知','1994','超重铂族同族元素，仅通过重离子聚变产生极少数原子。'],
  [111,'Rg','𬬭','Roentgenium',282,null,1020,null,121,null,null,null,null,'synthetic',11,7,'d','transition','[Rn] 5f¹⁴6d⁹7s²','+3','未知','1994','纪念伦琴；相对论效应预计使其 +3 态显著稳定。'],
  [112,'Cn','鿔','Copernicium',285,null,1155,null,122,null,null,null,null,'synthetic',12,7,'d','transition','[Rn] 5f¹⁴6d¹⁰7s²','0, +2','未知','1996','相对论 7s² 闭壳层收缩极强，挥发性极高，化学性质接近稀有气体。'],
  [113,'Nh','鿭','Nihonium',286,null,705,null,136,null,null,null,null,'synthetic',13,7,'p','post','[Rn] 5f¹⁴6d¹⁰7s²7p¹','+1','未知','2004','首个由亚洲团队（日本 RIKEN）发现命名的超重元素。'],
  [114,'Fl','𫓧','Flerovium',289,null,832,null,143,null,null,null,null,'synthetic',14,7,'p','post','[Rn] 5f¹⁴6d¹⁰7s²7p²','0, +2','未知','1999','7p₁/₂ 亚壳层强自旋–轨道分裂闭合，呈现极弱金属键与高挥发性。'],
  [115,'Mc','镆','Moscovium',290,null,538,null,162,null,null,null,null,'synthetic',15,7,'p','post','[Rn] 5f¹⁴6d¹⁰7s²7p³','+1, +3','未知','2003','位于“稳定岛”邻域的超重 p 区元素。'],
  [116,'Lv','𫟷','Livermorium',293,null,664,null,175,null,null,null,null,'synthetic',16,7,'p','post','[Rn] 5f¹⁴6d¹⁰7s²7p⁴','+2','未知','2000','第 16 族超重元素，预计呈现显著金属特性。'],
  [117,'Ts','鿬','Tennessine',294,null,743,null,165,null,null,null,null,'synthetic',17,7,'p','halogen','[Rn] 5f¹⁴6d¹⁰7s²7p⁵','+1, +3','未知','2010','强自旋–轨道耦合预计弱化卤素特征，可能呈准金属/金属性。'],
  [118,'Og','鿫','Oganesson',294,null,860,null,157,null,null,null,null,'synthetic',18,7,'p','noble','[Rn] 5f¹⁴6d¹⁰7s²7p⁶','0, +2, +4','未知','2002','目前周期表最重元素；极强相对论效应预计使其常温可能为半导体固体而非气体。'],
];

export const PERIODIC_ELEMENTS: PeriodicElementRecord[] = RAW_ELEMENTS.map((r) => ({
  z: r[0],
  sym: r[1],
  zh: r[2],
  enName: r[3],
  mass: r[4],
  en: r[5],
  ie1: r[6],
  ea: r[7],
  covRadius: r[8],
  vdwRadius: r[9],
  mpK: r[10],
  bpK: r[11],
  density: r[12],
  phase: r[13],
  group: r[14],
  period: r[15],
  actualPeriod: r[15] === 8 ? 6 : r[15] === 9 ? 7 : r[15],
  block: r[16],
  cat: r[17],
  config: r[18],
  oxStates: r[19],
  crystal: r[20],
  discovery: r[21],
  notes: r[22],
}));

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
};

const CORE_CONFIGS: Record<string, string> = {
  He: '1s²',
  Ne: '1s² 2s² 2p⁶',
  Ar: '1s² 2s² 2p⁶ 3s² 3p⁶',
  Kr: '1s² 2s² 2p⁶ 3s² 3p⁶ 3d¹⁰ 4s² 4p⁶',
  Xe: '1s² 2s² 2p⁶ 3s² 3p⁶ 3d¹⁰ 4s² 4p⁶ 4d¹⁰ 5s² 5p⁶',
  Rn: '1s² 2s² 2p⁶ 3s² 3p⁶ 3d¹⁰ 4s² 4p⁶ 4d¹⁰ 4f¹⁴ 5s² 5p⁶ 5d¹⁰ 6s² 6p⁶',
};

const EXCEPTION_Z = new Set([24, 29, 41, 42, 44, 45, 46, 47, 57, 58, 64, 78, 79, 89, 90, 91, 92, 93, 96, 103]);

export interface SubshellOccupancy {
  n: number;
  subshell: 's' | 'p' | 'd' | 'f';
  l: number;
  electrons: number;
  maxElectrons: number;
  orbitals: Array<'empty' | 'up' | 'pair'>; // 洪特规则轨道盒
  unpaired: number;
}

export interface AtomicStructureDetails {
  fullConfig: string;
  shells: number[]; // K, L, M, N, O, P, Q 电子数
  valenceSubshells: SubshellOccupancy[];
  unpairedCount: number;
  isException: boolean;
  lastQuantumNumbers: { n: number; l: number; ml: number; ms: '+½' | '-½' } | null;
}

function parseSupInt(sup: string): number {
  const ascii = sup.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUPERSCRIPT_MAP[c] ?? '');
  return parseInt(ascii, 10) || 0;
}

const L_MAP: Record<string, number> = { s: 0, p: 1, d: 2, f: 3 };
const MAX_E: Record<string, number> = { s: 2, p: 6, d: 10, f: 14 };

function fillHundOrbitals(sub: 's' | 'p' | 'd' | 'f', count: number): {
  orbitals: Array<'empty' | 'up' | 'pair'>;
  unpaired: number;
} {
  const numOrb = MAX_E[sub] / 2;
  const orbs: Array<'empty' | 'up' | 'pair'> = Array(numOrb).fill('empty');
  let rem = Math.max(0, Math.min(MAX_E[sub], count));
  for (let i = 0; i < numOrb && rem > 0; i++) {
    orbs[i] = 'up';
    rem--;
  }
  for (let i = 0; i < numOrb && rem > 0; i++) {
    orbs[i] = 'pair';
    rem--;
  }
  const unpaired = orbs.filter((o) => o === 'up').length;
  return { orbitals: orbs, unpaired };
}

export function deriveAtomicStructure(el: PeriodicElementRecord): AtomicStructureDetails {
  let full = el.config;
  const coreMatch = /^\[(He|Ne|Ar|Kr|Xe|Rn)\]\s*(.*)$/.exec(el.config);
  const valenceStr = coreMatch ? coreMatch[2] : el.config;
  if (coreMatch) {
    full = `${CORE_CONFIGS[coreMatch[1]]} ${coreMatch[2]}`.trim();
  }

  const subshellRe = /([1-7])([spdf])([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g;
  const allTerms: Array<{ n: number; sub: 's' | 'p' | 'd' | 'f'; e: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = subshellRe.exec(full)) !== null) {
    allTerms.push({
      n: parseInt(m[1], 10),
      sub: m[2] as 's' | 'p' | 'd' | 'f',
      e: parseSupInt(m[3]),
    });
  }

  const maxN = allTerms.reduce((acc, t) => Math.max(acc, t.n), 1);
  const shells = Array(maxN).fill(0);
  for (const t of allTerms) {
    shells[t.n - 1] += t.e;
  }

  // 解析价层（简写括号后的部分）的洪特规则轨道盒
  const valenceSubshells: SubshellOccupancy[] = [];
  const valRe = /([1-7])([spdf])([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g;
  while ((m = valRe.exec(valenceStr)) !== null) {
    const n = parseInt(m[1], 10);
    const sub = m[2] as 's' | 'p' | 'd' | 'f';
    const electrons = parseSupInt(m[3]);
    const { orbitals, unpaired } = fillHundOrbitals(sub, electrons);
    valenceSubshells.push({
      n,
      subshell: sub,
      l: L_MAP[sub],
      electrons,
      maxElectrons: MAX_E[sub],
      orbitals,
      unpaired,
    });
  }

  const unpairedCount = valenceSubshells.reduce((s, v) => s + v.unpaired, 0);

  // 按 Madelung (n + l, 再按 n) 排序找到最高能级（最后填入电子）的四量子数
  let lastQuantumNumbers: AtomicStructureDetails['lastQuantumNumbers'] = null;
  if (valenceSubshells.length > 0) {
    const sorted = [...valenceSubshells].sort((a, b) => {
      const ka = a.n + a.l;
      const kb = b.n + b.l;
      return ka !== kb ? kb - ka : b.n - a.n;
    });
    const last = sorted[0];
    const numOrb = last.maxElectrons / 2;
    const isSecondHalf = last.electrons > numOrb;
    const idxInHalf = isSecondHalf ? last.electrons - numOrb - 1 : last.electrons - 1;
    const ml = -last.l + Math.max(0, Math.min(numOrb - 1, idxInHalf));
    lastQuantumNumbers = {
      n: last.n,
      l: last.l,
      ml,
      ms: isSecondHalf ? '-½' : '+½',
    };
  }

  return {
    fullConfig: full,
    shells,
    valenceSubshells,
    unpairedCount,
    isException: EXCEPTION_Z.has(el.z),
    lastQuantumNumbers,
  };
}

export function formatKelvinAndCelsius(k: number | null): string {
  if (k === null || !Number.isFinite(k)) return '—';
  const c = k - 273.15;
  return `${k.toFixed(k < 100 ? 2 : 1)} K (${c >= 0 ? '' : ''}${c.toFixed(1)} °C)`;
}

export type ElectronegativityScale = 'pauling' | 'allen' | 'allred-rochow' | 'mulliken';

export const ELECTRONEGATIVITY_SCALE_META: Record<
  ElectronegativityScale,
  { label: string; shortLabel: string; hint: string }
> = {
  pauling: {
    label: 'Pauling',
    shortLabel: 'Pauling',
    hint: '基于共价键能差（He / Ne / Ar 无稳定中性共价键，可切换 Allen / Mulliken 查看稀有气体）',
  },
  allen: {
    label: 'Allen 光谱',
    shortLabel: 'Allen',
    hint: '基于自由原子价层 s/p 电子平均结合能（完整覆盖 He / Ne / Ar / Kr / Xe / Rn 全部稀有气体）',
  },
  'allred-rochow': {
    label: 'Allred–Rochow',
    shortLabel: 'A–R',
    hint: '基于 Slater 有效核电荷 Z* 与共价半径静电引力（χ = 0.359 Z*/r² + 0.744）',
  },
  mulliken: {
    label: 'Mulliken',
    shortLabel: 'Mulliken',
    hint: '基于第一电离能与第一电子亲和能均值 (I₁ + EA₁)/2，并换算为 Pauling 等效标度',
  },
};

// Allen 光谱电负性（Allen 1989 JACS 111, 9003；Mann et al. 2000 JACS 122, 2780 & 5132）
const ALLEN_EN: Record<number, number> = {
  1: 2.30, 2: 4.16,
  3: 0.912, 4: 1.576, 5: 2.051, 6: 2.544, 7: 3.066, 8: 3.610, 9: 4.193, 10: 4.787,
  11: 0.869, 12: 1.293, 13: 1.613, 14: 1.916, 15: 2.253, 16: 2.589, 17: 2.869, 18: 3.242,
  19: 0.734, 20: 1.034, 21: 1.19, 22: 1.38, 23: 1.53, 24: 1.65, 25: 1.75, 26: 1.80,
  27: 1.84, 28: 1.88, 29: 1.85, 30: 1.59, 31: 1.756, 32: 1.994, 33: 2.211, 34: 2.424,
  35: 2.685, 36: 2.966,
  37: 0.706, 38: 0.963, 39: 1.12, 40: 1.32, 41: 1.41, 42: 1.47, 43: 1.51, 44: 1.54,
  45: 1.56, 46: 1.58, 47: 1.87, 48: 1.52, 49: 1.656, 50: 1.824, 51: 1.984, 52: 2.158,
  53: 2.359, 54: 2.582,
  55: 0.659, 56: 0.881, 71: 1.09, 72: 1.16, 73: 1.34, 74: 1.47, 75: 1.60, 76: 1.65,
  77: 1.68, 78: 1.72, 79: 1.92, 80: 1.76, 81: 1.789, 82: 1.854, 83: 2.01, 84: 2.19,
  85: 2.39, 86: 2.60,
  87: 0.67, 88: 0.89,
};

// Allred–Rochow 静电引力电负性（Allred & Rochow 1958; Little & Jones 1960）
const ALLRED_ROCHOW_EN: Record<number, number> = {
  1: 2.20,
  3: 0.97, 4: 1.47, 5: 2.01, 6: 2.50, 7: 3.07, 8: 3.50, 9: 4.10,
  11: 1.01, 12: 1.23, 13: 1.47, 14: 1.74, 15: 2.06, 16: 2.44, 17: 2.83,
  19: 0.91, 20: 1.04, 21: 1.20, 22: 1.32, 23: 1.45, 24: 1.56, 25: 1.60, 26: 1.64,
  27: 1.70, 28: 1.75, 29: 1.75, 30: 1.66, 31: 1.82, 32: 2.02, 33: 2.20, 34: 2.48, 35: 2.74,
  37: 0.89, 38: 0.99, 39: 1.11, 40: 1.22, 41: 1.23, 42: 1.30, 43: 1.36, 44: 1.42,
  45: 1.45, 46: 1.35, 47: 1.42, 48: 1.46, 49: 1.49, 50: 1.72, 51: 1.82, 52: 2.01, 53: 2.21,
  55: 0.86, 56: 0.97, 57: 1.08, 58: 1.08, 59: 1.07, 60: 1.07, 61: 1.07, 62: 1.07,
  63: 1.01, 64: 1.11, 65: 1.10, 66: 1.10, 67: 1.10, 68: 1.11, 69: 1.11, 70: 1.06,
  71: 1.14, 72: 1.23, 73: 1.33, 74: 1.40, 75: 1.46, 76: 1.52, 77: 1.55, 78: 1.44,
  79: 1.42, 80: 1.44, 81: 1.44, 82: 1.55, 83: 1.67, 84: 1.76, 85: 1.90,
  87: 0.86, 88: 0.97, 89: 1.00, 90: 1.11, 91: 1.14, 92: 1.22, 93: 1.22, 94: 1.22,
};

const KJ_MOL_PER_EV = 96.48533212;

export interface MullikenElectronegativity {
  /** 绝对 Mulliken 电负性 (I₁ + EA₁) / 2，单位 eV */
  ev: number;
  /** 换算为 Pauling 等效标度 0.336 × (χ_M[eV] - 0.615) */
  paulingEq: number;
}

export function computeMullikenElectronegativity(
  el: PeriodicElementRecord
): MullikenElectronegativity | null {
  if (el.ie1 === null || el.ea === null) return null;
  const ie1Ev = el.ie1 / KJ_MOL_PER_EV;
  const eaEv = el.ea / KJ_MOL_PER_EV;
  const ev = (ie1Ev + eaEv) / 2;
  const paulingEq = Math.max(0.5, 0.336 * (ev - 0.615));
  return { ev, paulingEq };
}

export function getElementElectronegativity(
  el: PeriodicElementRecord,
  scale: ElectronegativityScale
): number | null {
  switch (scale) {
    case 'pauling':
      return el.en;
    case 'allen':
      return ALLEN_EN[el.z] ?? null;
    case 'allred-rochow':
      return ALLRED_ROCHOW_EN[el.z] ?? null;
    case 'mulliken': {
      const m = computeMullikenElectronegativity(el);
      return m ? m.paulingEq : null;
    }
  }
}

export interface ElementElectronegativitySummary {
  pauling: number | null;
  allen: number | null;
  allredRochow: number | null;
  mulliken: MullikenElectronegativity | null;
  /** 单元素卡片默认主显值：优先 Pauling；无 Pauling 定义时（如 He/Ne/Ar）默认主显 Allen */
  primary: { value: number; scale: ElectronegativityScale; label: string } | null;
}

export function getElementElectronegativitySummary(
  el: PeriodicElementRecord
): ElementElectronegativitySummary {
  const pauling = el.en;
  const allen = ALLEN_EN[el.z] ?? null;
  const allredRochow = ALLRED_ROCHOW_EN[el.z] ?? null;
  const mulliken = computeMullikenElectronegativity(el);
  let primary: ElementElectronegativitySummary['primary'] = null;
  if (pauling !== null) {
    primary = { value: pauling, scale: 'pauling', label: 'Pauling' };
  } else if (allen !== null) {
    primary = { value: allen, scale: 'allen', label: 'Allen' };
  } else if (mulliken !== null) {
    primary = { value: mulliken.paulingEq, scale: 'mulliken', label: 'Mulliken' };
  } else if (allredRochow !== null) {
    primary = { value: allredRochow, scale: 'allred-rochow', label: 'A–R' };
  }
  return { pauling, allen, allredRochow, mulliken, primary };
}
