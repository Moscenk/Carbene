/**
 * Clean, zero-corruption Chinese -> English UI localization engine for Carbene.
 * Fixes double-pass stability by only normalizing Chinese punctuation when CJK chars
 * are gone (or after exact/phrase matching using punctuation-tolerant regexes).
 */

export const EN_EXACT_MAP: Record<string, string> = {
  // === Core Workbench Chrome ===
  '视图': 'View', '反应': 'Rxn', '物化': 'Props', '立体': 'Stereo', '波谱': 'Spectra',
  '草稿': 'Scratch', '任务': 'Tasks', '健康': 'Health',
  'AI助手': 'AI Copilot', 'AI 助手': 'AI Copilot', 'AI 副驾驶': 'AI Copilot',
  '实验': 'Lab', '筛选': 'Filter', '几何': 'Geom', '几何数据': 'Geometry',
  '多功能查看器': 'Inspector', '扩展信息': 'Inspector', '演算与草稿': 'Tools', '实验与筛选': 'Lab & Data',
  '反应详情': 'Reaction Detail', '百科图谱': 'Atlas', '百科': 'Encyclopedia', '机理': 'Mechanisms',
  '机理图谱': 'Mechanism Atlas', '工具箱': 'Toolbox', '组件': 'Panels', '收藏': 'Favorites',
  '收藏夹': 'Favorites', '设置': 'Settings', '控制台': 'Console', '绘图参数': 'Display', '说明文档': 'Docs',
  '新建': 'New', '打开': 'Open', '保存': 'Save', '另存为': 'Save As', '导出': 'Export', '导入': 'Import',
  '撤销': 'Undo', '重做': 'Redo', '删除': 'Delete', '取消': 'Cancel', '确认': 'Confirm', '确定': 'OK',
  '关闭': 'Close', '应用': 'Apply', '重置': 'Reset', '刷新': 'Refresh', '清空': 'Clear', '复制': 'Copy',
  '粘贴': 'Paste', '编辑': 'Edit', '添加': 'Add', '定位': 'Locate', '定位/更新': 'Locate / Update',
  '写入': 'Insert', '已写入': 'Inserted', '写入画布': 'Add to Canvas', '上画布': 'Add to Canvas',
  '添加物质': 'Add Substance', '快速添加': 'Quick Add', '加入': 'Add', '加入画布': 'Add to Canvas', '加入收藏夹': 'Favorite',
  '复制 CAS': 'Copy CAS', '自动推演': 'Predict Reaction', '推演反应': 'Predict Reaction', '重算 ΔG': 'Recalc ΔG',
  '重置布局': 'Reset Layout', '重置宽度': 'Reset Width', '恢复默认宽度': 'Reset Width', '恢复默认': 'Reset Defaults',
  '重置视角': 'Reset Camera', '全屏': 'Fullscreen', '全屏画布': 'Fullscreen Canvas',
  '单栏': 'Single Dock', '单栏布局': 'Single Dock Layout', '多栏': 'Multi Dock', '多栏布局': 'Multi Dock Layout',
  '浮动窗口': 'Float', '固定': 'Dock', '收起': 'Collapse', '展开': 'Expand', '详情': 'Details',
  '简洁': 'Brief', '完整': 'Full', '笔记': 'Notes', '宏观实验': 'Macro Lab', '返回': 'Back',
  '算错了？一键反馈问题': 'Wrong result? Report bug',
  '反馈反应计算错误': 'Report Reaction Error',
  '一键提交反馈': 'Submit Report',
  '提交中…': 'Submitting…',
  '复制报告': 'Copy Report',
  '已复制': 'Copied',
  '查看 Issue': 'View Issue',
  '哪里不对或期望什么产物？（选填，可直接点击提交）': 'What is wrong or what product did you expect? (Optional)',
  '将自动附带当前版本号、反应物/产物信息、条件、热力学与审计日志': 'Automatically attaches app version, reactants/products, conditions, thermo & audit logs',
  '提交当前反应的全部信息与版本号，帮助我们快速定位计算错误': 'Submit current reaction details and app version to help us fix calculation bugs',
  '在线提交暂不可用，已自动复制完整报告，可点击「GitHub」一键粘贴提交。': 'Online submit unavailable; full report copied to clipboard. Click GitHub to paste and submit.',
  '在线提交暂不可用，请点击「复制报告」或「GitHub」提交。': 'Online submit unavailable. Use Copy Report or GitHub to submit.',
  '搜索': 'Search', '继续': 'Continue', '停止': 'Stop', '重试': 'Retry', '下载': 'Download',
  '安装': 'Install', '卸载': 'Uninstall', '浏览': 'Browse', '全部': 'All', '无': 'None', '是': 'Yes', '否': 'No',
  '开启': 'On', '加载中': 'Loading', '计算中': 'Computing', '优化中': 'Optimizing',
  '已优化': 'Optimized', '未优化': 'Unoptimized', '已就绪': 'Ready', '未就绪': 'Not Ready',
  'ONNX 已就绪': 'ONNX Ready', '已启用': 'Enabled', '已关闭': 'Disabled', '待安装': 'Not Installed', '待下载模型': 'Model Pending',
  '已安装': 'Installed', '未安装': 'Not Installed', '已连接': 'Connected', '未连接': 'Disconnected',
  '在线': 'Online', '离线': 'Offline', '运行中': 'Running', '已完成': 'Done', '失败': 'Failed',
  '警告': 'Warning', '错误': 'Error', '提示': 'Hint', '说明': 'Note', '默认': 'Auto',
  '足量': 'Excess', '过量': 'Excess', '微量': 'Catalytic', '限量': 'Limiting', '待定': 'TBD',
  '估算值': 'Est.', '实测值': 'Exp.', '预测值': 'Pred.', '参考值': 'Ref.', '未选中': 'None Selected',
  '未命名项目': 'Untitled Project', '未命名化学画布': 'Untitled Canvas', '空白画布': 'Blank Canvas',
  '空白化学工作画布': 'Blank Chemistry Canvas', '已清空画布': 'Canvas cleared',
  '在线试玩版 · 下载桌面版': 'Web Demo · Download Desktop',
  '新建分子，搜索导入结构，或加载教学示范画布': 'Create a molecule, search to import, or load a tutorial canvas',
  '新建分子, 搜索导入结构, 或加载教学示范画布': 'Create a molecule, search to import, or load a tutorial canvas',
  '从空白画布开始你的结构绘制或合成设计': 'Start drawing structures or designing syntheses on a blank canvas',
  '添加物质 / 沙盒拼装': 'Add Substance / Sandbox',
  '无机 / 配合物 / 卡宾 / 有机 / 手绘': 'Inorganic / Complex / Carbene / Organic / Draw',
  '打开本地化学文件': 'Open Local Chemistry File',
  '加载 Carbene 旗舰教学关（单线态 vs 三线态卡宾）': 'Load Flagship Tutorial (Singlet vs Triplet Carbene)',
  '文件。': 'files.', '文件.': 'files.',
  '填充': 'Fill', '棒状': 'Stick', '球棍': 'Ball & Stick', '线框': 'Wire', '无面': 'No Surface', '极性': 'ESP',
  '轻量优化': 'Quick Opt', '振动动画': 'Vibrations', '路径精修': 'Path Refine',
  '选中任意分子节点实时计算 3D 构象': 'Select any molecule card to compute its 3D conformer',
  '结构简式': 'Condensed', '分子式': 'Formula', '实验式': 'Empirical', '分子量': 'MW',
  '外文名': 'English Name', '中文名': 'Chinese Name', '别名': 'Aliases', '类别': 'Category',
  '状态': 'Status', '相态': 'Phase', '气相': 'Gas', '液相': 'Liquid', '固相': 'Solid', '水相': 'Aqueous',
  '气态': 'Gas', '液态': 'Liquid', '固态': 'Solid', '固体': 'Solid', '液体': 'Liquid', '气体': 'Gas',
  '水溶液': 'Aqueous', '纯相': 'Neat', '无溶剂': 'Neat',
  '固态 (s)': 'Solid (s)', '液态 (l)': 'Liquid (l)', '气态 (g)': 'Gas (g)',
  '条件': 'Conditions', '温度': 'Temperature', '压强': 'Pressure', '压力': 'Pressure', '溶剂': 'Solvent',
  '光照': 'Light', '催化剂': 'Catalyst', '反应物': 'Reactants', '产物': 'Products',
  '副产物': 'Byproduct', '主产物': 'Major Product', '推演产物': 'Predicted Products', '待写入产物': 'Pending Products',
  '反应物不全': 'Missing reactant', '点击补齐': 'Click to add', '高确定度': 'High confidence',
  '低确定度': 'Low confidence', '多路径竞争': 'Competing pathways', '方法分歧': 'Method divergence',
  '谨慎参考': 'Review advised', '建议复核': 'Needs review', '表面钝化': 'Passivated', '反应受阻': 'Inhibited',
  '能垒曲线': 'Barrier Curve', '动力学 ODE': 'Kinetics ODE', '前线轨道 FMO': 'FMO Diagram',
  '反应结论与机理说明': 'Summary & Mechanism', '热力学与动力学': 'Thermodynamics & Kinetics',
  '多引擎求解审计明细': 'Multi-Engine Audit Log', '多模型排序候选': 'Ranked Model Candidates',
  '更多': 'More', '构造异构': 'Constitutional', '暗夜': 'Dark', '浅色': 'Light', '深色': 'Dark',
  '跟随系统': 'System', '暖白': 'Warm Stone', '冷白': 'Cool Paper',
  '撤销 (Ctrl+Z)': 'Undo (Ctrl+Z)', '重做 (Ctrl+Y)': 'Redo (Ctrl+Y)',
  '撤销（Ctrl+Z）': 'Undo (Ctrl+Z)', '重做（Ctrl+Y）': 'Redo (Ctrl+Y)',
  '选择模式（V）：左键框选 · 右键拖动画布': 'Select mode (V): Left-drag box select · Right-drag pan',
  '拖动模式（H）：左键抓手拖动画布 · 右键框选（按住 Space 亦可临时拖动）': 'Hand mode (H): Left-drag pan · Right-drag select (or hold Space)',
  '移动模式（M）：八象限按住左键持续漫游 · 右键短按瞬移居中 · 右键长按鸟瞰着陆 · 键盘 ↑↓←→': 'Move mode (M): Hold left-click roam · Right-click center · Arrows ↑↓←→',
  '刷新并重载全部物质卡片（清除旧缓存、重新解析结构与反应连线）': 'Refresh & reload all cards (clear cache, re-parse structures & edges)',
  '可直接新建分子进入 2D 编辑器、在顶部查库栏输入分子名 / SMILES / 多肽序列，或拖入本地': 'Create a molecule in the 2D editor, search name / SMILES / peptide in the top bar, or drop local',
  '浏览 50 套精绘弯箭头图谱 + 189+ 反应机理库（卡宾/自由基/有机/无机）': 'Browse 50 curved-arrow atlases + 189+ mechanisms (carbene / radical / organic / inorganic)',
  'ADCR (MD/CD) 探索完成：基于 8 个活性原子发现 2 个物种节点、1 条反应通道（最低近似能垒 38.8 kJ/mol：CD bond-driving C#2–N#11）。': 'ADCR (MD/CD) done: 8 active atoms, 2 species, 1 pathway (lowest barrier 38.8 kJ/mol: CD bond-driving C#2–N#11).',
  '画布操控模式': 'Canvas Interaction Mode',
  '元素周期表': 'Periodic Table', '核化学实验室': 'Nuclear Lab', '核化学': 'Nuclear Lab',
  '双卡对比': 'Dual View', '宏观卡片': 'Macro Card', '微观卡片': 'Micro Card', '物质双维度视图': 'Dual Substance View',
  '精选': 'Curated', '收录': 'Saved', '扩展': 'Ext.',
  '合成剂': 'Reagent', '基础原料': 'Feedstock', '生物学': 'Bio / Natural',
  '药物与天然产物': 'Drugs & Natural Products', '常见酸碱': 'Common Acids & Bases',
  '有机原料': 'Organic Feedstocks', '盐与氧化物': 'Salts & Oxides',
  '氧化与还原剂': 'Oxidizers & Reductants', '催化与金属试剂': 'Catalysts & Metal Reagents',
  '稀有气体': 'Noble Gases', '碱金属': 'Alkali Metals', '碱土金属': 'Alkaline Earth Metals',
  '类金属 / 半金属': 'Metalloids', '卤素': 'Halogens', '过渡金属': 'Transition Metals',
  '后过渡金属': 'Post-Transition Metals', '镧系元素': 'Lanthanides', '锕系元素': 'Actinides',
  '单击展开完整档案 · 双击直接设为 2D 绘图元素': 'Click for full profile · Double-click to select 2D element',
  'sp³/sp²/sp 杂化赋予极强成链与成环能力，是有机化学与生命分子的骨架元素。': 'sp³/sp²/sp hybridization enables strong catenation — backbone of organic chemistry.',
  'sp³/sp²/sp 杂化赋予极强成链与成环能力, 是有机化学与生命分子的骨架元素.': 'sp³/sp²/sp hybridization enables strong catenation — backbone of organic chemistry.',
  '切换 3× PNG 复制与 Smart-PNG 导出的透明背景': 'Toggle transparent BG for 3× PNG & Smart-PNG',
  '切换 3x PNG 复制与 Smart-PNG 导出的透明背景': 'Toggle transparent BG for 3× PNG & Smart-PNG',
  '逐原子 Fukui (f⁻/f⁺/f⁰) 区域选择性与前线轨道': 'Per-atom Fukui (f⁻/f⁺/f⁰) regioselectivity & FMO',
  '逐原子 Fukui (f-/f+/f0) 区域选择性与前线轨道': 'Per-atom Fukui (f-/f+/f0) regioselectivity & FMO',

  // === Settings Modal ===
  '关闭设置 (Esc)': 'Close Settings (Esc)', '界面缩放': 'UI Scale', '整体缩放': 'Global Scale',
  '紧凑': 'Compact', '标准': 'Standard', '舒适': 'Comfy', '大': 'Large', '特大': 'XL', '小': 'Small',
  '文字大小': 'Font Size', '自定义配色': 'Custom Colors', '导出主题': 'Export Theme', '导入主题': 'Import Theme',
  '界面基础': 'Base UI', '画布卡片与反应箭头': 'Canvas Cards & Arrows', '全局语义状态色': 'Semantic Status Colors',
  '画布底色': 'Canvas Background', '面板底色': 'Panel Surface', '主文字': 'Primary Ink', '分割线': 'Divider / Border',
  '大类强调色': 'Primary Accent', '细分强调色': 'Secondary Accent', '3D 背景': '3D Background',
  '主画布背景纸面色': 'Main canvas background color', '弹窗、侧栏与分子卡片底色': 'Modals, docks, and card surface',
  '正文、化学键线与元素符号': 'Body text, bond lines, and atom symbols', '边框线与面板分割线': 'Borders and panel dividers',
  '顶栏面板激活与一级分类高亮': 'Top-bar active state and primary accent',
  '细分类页签、徽章与交互组件高亮': 'Sub-tabs, badges, and interactive accent',
  '3D 分子视窗背景色': '3D molecule viewport background',
  '催化剂卡片与催化箭头': 'Catalyst Card & Arrow', '溶剂冲突卡片与冲突箭头': 'Conflict Card & Arrow',
  '中间体卡片与标注': 'Intermediate Card & Label', '过渡态卡片与 TS 标注': 'Transition State & TS Label',
  '光波卡与光化学标记': 'Photon Card & hν Marker', '常规卡片与反应箭头': 'Default Card & Arrow',
  '选中状态色': 'Selection Color', '核反应卡片与核反应箭头': 'Nuclear Card & Arrow',
  '成功 / 热力学有利': 'Success / Exergonic', '警示 / 宏观提醒': 'Warning / Advisory',
  '错误 / 拦截冲突': 'Error / Blocked', '动力学 / 能垒高亮': 'Kinetics / Barrier Highlight',
  '画布与显示': 'Canvas & Display', '模型与引擎': 'Models & Engines', '计算与推演': 'Compute & Predict',
  '界面与布局': 'Interface & Layout', '数据与备份': 'Data & Backup', '版本与关于': 'About & Updates',
  '外观': 'Appearance', '显示': 'Display', '画布': 'Canvas', '引擎': 'Engines', '数据': 'Data', '关于': 'About',
  '通用': 'General', '网络': 'Network', '代理': 'Proxy', '语言': 'Language', '主题': 'Theme',
  '超原子缩写': 'Superatom Abbrev.', '智能模式': 'Smart Mode', '自定义模式': 'Custom Mode',
  '全展开': 'Expanded', '全合并': 'Contracted', '显示氢原子': 'Show Hydrogens', '隐藏氢原子': 'Hide Hydrogens',
  '孤对电子': 'Lone Pairs', '形式电荷': 'Formal Charges', '大π键': 'Delocalized π', '大 π 键': 'Delocalized π',
  '线条粗细': 'Stroke Width', '无代理直连': 'Direct (No Proxy)', '系统代理': 'System Proxy', '手动填写': 'Manual Proxy',
  '更多设置': 'More Settings',

  // === Engines Modal ===
  '引擎与组件': 'Engines & Components', '当前运行版本': 'Runtime Edition',
  '本地 ONNX 化学模型': 'Local ONNX Chemistry Models', '能力分层说明：': 'Capability Tiers:', '能力分层说明:': 'Capability Tiers:',
  '实测数据': 'Empirical Data', 'USPTO / 离线库实测训练': 'Trained on USPTO / offline experimental data',
  '模板图核': 'Template Graph Kernel', '经典反应族/波谱约束图核': 'Classic reaction-family & spectral-constraint kernel',
  '轻量辅助': 'Lightweight Assist',
  '反应与选择性': 'Reactions & Selectivity', '电子结构与表征': 'Electronic & Characterization',
  '溶液与电化学': 'Solution & Electrochemistry', '安全与配平': 'Safety & Balancing', '前沿与材料': 'Frontier & Materials',
  '内置 Rust 化学内核': 'Built-in Rust Chemistry Kernel', '✓ 已内置': '✓ Built-in',
  '核心离线物质库与 NASA9 热力学': 'Core Offline KB & NASA9 Thermo', '✓ 云端已启用': '✓ Cloud Ready',
  'GFN2-xTB 量化引擎': 'GFN2-xTB Quantum Engine', 'BE 核已内置': 'BE Kernel Built-in',
  'OpenBabel 格式转换': 'OpenBabel Format Converter', '按需扩展': 'Optional Extension',
  '重新探测本地计算引擎': 'Re-scan Local Engines', '仅桌面端': 'Desktop Only',

  // === Nuclear, ADCR, Export, Macro Lab, Isomer ===
  '关闭核化学实验室': 'Close Nuclear Lab', '衰变链与巴特曼方程': 'Decay Chains & Bateman',
  '核反应配平与 Q 值': 'Reactions & Q-Value', '核素图与结合能曲线': 'Segrè Chart & Binding E',
  '画布分子同位素标记与嬗变': 'Isotope Labeling', '母核核素': 'Parent Nuclide',
  '最大衰变步数': 'Max Steps', '步': 'steps', '将衰变链写入画布': 'Insert Decay Chain',
  '∑Nᵢ(t) = 1.000 严格守恒': '∑Nᵢ(t) = 1.000 conserved',
  'α 衰变': 'α decay', 'β⁻ 衰变': 'β⁻ decay', 'β⁺ 衰变': 'β⁺ decay',
  'ACS / Smart-PNG / LaTeX 导出': 'ACS / Smart-PNG / LaTeX Export', '期刊反应式 / SI & SOP': 'Publication Scheme / SI & SOP',
  '透明背景': 'Transparent BG', '复制 SVG': 'Copy SVG', 'save Smart-SVG': 'Save Smart-SVG', '保存 Smart-SVG': 'Save Smart-SVG',
  '保存 Carbene 工程文件 (.r2c)': 'Save Carbene Project (.r2c)',
  '导出软件配置 (.json)': 'Export Settings (.json)', '导入软件配置 (.json)': 'Import Settings (.json)',
  '宏观实验过程仿真': 'Macro Lab Simulation', '异构与共振': 'Isomers & Resonance', '未选中节点': 'No node selected',
  '关闭异构体展开器': 'Close Isomer Explorer',

  // === Quick Add & Atlas & Hazards ===
  '添加物质到画布': 'Add Substance to Canvas', '物质库': 'Library', '多肽': 'Peptide',
  '新建空白手绘节点': 'New Blank Molecule', '联网检索候选': 'Online Candidates',
  '核心精选词条': 'Curated Entry', '百科图谱切换': 'Atlas Mode', '物质百科': 'Encyclopedia',
  '切换至添加物质界面批量挑选入画布': 'Switch to Quick Add for batch insertion',
  '只看收藏夹': 'Favorites Only', '单质': 'Element', '无机物': 'Inorganic', '有机物': 'Organic',
  '混合物': 'Mixture', '酸碱': 'Acid/Base', '氧化还原剂': 'Redox Agent',
  '打开控制台（Ctrl/Cmd + K）': 'Open Console (Ctrl/Cmd + K)',
  '新建节点（2D / 3D）、画布或项目': 'New node (2D / 3D), canvas, or project',
  '常用物质收藏夹（随配置文件保存）': 'Favorite substances (saved locally)',
  '外观、画布、导出、计算、网络与系统设置': 'Appearance, canvas, export, compute, network & system settings',
  '化学工具箱（周期表 · 百科 · 批量筛选 · 实验模拟 · 量子计算 · 识图）': 'Chemistry Toolbox (Periodic Table · Atlas · SDF · Lab · Quantum · OCSR)',
  '未命名化学画布（双击重命名 · 右键更多 · 中键关闭）': 'Untitled Canvas (double-click rename · right-click menu · middle-click close)',
  '添加无机、配合物、卡宾/自由基、有机或空白分子': 'Add inorganic, complex, carbene/radical, organic, or blank molecule',
  '打开百科图谱（56.7 万物质百科 + 50 套弯箭头图谱 + 189+ 反应机理库）': 'Open Atlas (567k compounds + 50 curved-arrow atlases + 189+ mechanisms)',
  '绘图参数：2D 原子显示、孤对电子、手性 R/S、氢键、电子热图、粗细倍率': 'Display options: 2D atoms, lone pairs, R/S stereo, H-bonds, charge map, stroke width',
  '画布快捷键与鼠标操作说明文档（快捷键 ?）': 'Keyboard shortcuts & mouse controls (?)',
  '选择模式 (V)：左键框选 · 右键拖动画布': 'Select mode (V): Left-drag box select · Right-drag pan',
  '拖动模式 (H)：左键抓手拖动画布 · 右键框选（按住 Space 亦可临时拖动）': 'Hand mode (H): Left-drag pan · Right-drag select (or hold Space)',
  '移动模式 (M)：八象限按住左键持续漫游 · 右键短按瞬移居中 · 右键长按鸟瞰着陆 · 键盘 ↑↓←→': 'Move mode (M): Hold left-click roam · Right-click center · Arrows ↑↓←→',
  '刷新并重载全部物质卡片（清除旧缓存，重新解析结构与反应连线）': 'Refresh & reload all cards (clear cache, re-parse structures & edges)',
  '添加物质：打开物质添加页面': 'Add substance: open Quick Add dialog',
  '复制选中卡片（Ctrl+D，溶剂/临时催化剂卡片复制后自动转为常规反应物）': 'Duplicate selected cards (Ctrl+D)',
  '全选画布全部物质卡片（Ctrl+A）': 'Select all molecule cards (Ctrl+A)',
  '删除选中的物质卡片（Delete，可 Ctrl+Z 撤销）': 'Delete selected cards (Delete, undo with Ctrl+Z)',
  '一键配平：对画布中所有已绘制的反应自动配平计量数（未反应物质保持不变）': 'Auto-balance all reactions on the canvas',
  '恢复足量：一键将画布中所有物质恢复为默认反应计量数（足量 / 自动配平）': 'Reset stoichiometry to Excess / Auto',
  '自动排版画布并居中显示': 'Auto-layout and center canvas',
  '聚焦选中卡片到视口居中（快捷键 Shift+F）': 'Focus selected cards (Shift+F)',
  '适应全部卡片到视口居中（快捷键 F）': 'Fit all cards to view (F)',
  '隐藏背景网格（快捷键 G）': 'Hide background grid (G)',
  '显示背景网格（快捷键 G）': 'Show background grid (G)',
  '缩小（快捷键 -）': 'Zoom out (-)',
  '放大（快捷键 +）': 'Zoom in (+)',
  '单击直接输入缩放比例（35–220%）；双击或按 0 重置为 100%': 'Click to set zoom (35–220%); double-click or press 0 to reset 100%',
  '左右拖动调整侧栏宽度 · 双击恢复默认宽度': 'Drag to resize dock · double-click to reset width',
  '上下拖动调整底栏高度 · 双击恢复默认高度': 'Drag to resize bottom dock · double-click to reset height',
  '打开纯 Rust 全价电子 EHT 分子轨道能级阶梯与 3D 体积等值面': 'Open pure-Rust EHT MO energy ladder & 3D isosurface',
  '显示 3D 真实键长 (Å)': 'Show 3D bond lengths (Å)',
  '调用计算引擎优化当前分子': 'Optimize current molecule geometry',
  '播放分子振动动画': 'Play vibrational mode animation',
  '导入或导出量化文件': 'Import / export quantum chemistry file',
  '界面与卡片主标题优先中文常用名，副标题优先中文系统/标准名；缺失时回退英文': 'Prefer Chinese common names; fallback to English when missing',
  '导出当前主题配色为独立 .carbene-theme.json 文件': 'Export current theme palette to .carbene-theme.json',
  '导入 .carbene-theme.json 主题文件（不影响其他系统配置）': 'Import .carbene-theme.json theme file only',
  '催化剂/原位活化卡片边框、催化激活/再生箭头及箭头头部的统一颜色': 'Unified color for catalyst cards & catalytic arrows',
  '高危不相容预警卡片边框及对应反应箭头的统一颜色': 'Unified color for incompatibility warning cards & arrows',
  '反应中间体虚线卡片边框、连接符与中间体标注的统一颜色': 'Unified color for dashed intermediate cards & labels',
  'TS‡ 过渡态卡片边框与 TS1‡/TS2‡ 标注的统一颜色': 'Unified color for TS‡ transition-state cards & labels',
  '光化学激发光源卡片边框与 hν 标记的统一颜色': 'Unified color for photochemical source cards & hν markers',
  '未选中常规物质卡片边框与常规反应箭头必须完全相同的统一色': 'Shared border color for unselected cards and default arrows',
  '所有被选中的物质卡片（含催化剂/中间体/TS/核素等）与反应箭头统一高亮色': 'Unified highlight for all selected cards and arrows',
  '核反应双线箭头、支线及参与核反应卡片边框的统一红色': 'Unified red for nuclear double-line arrows and cards',
  'Optimized、放能 ΔG 与通过徽标': 'Optimized, exergonic ΔG, and pass badges',
  '已优化、放能 ΔG 与通过徽标': 'Optimized, exergonic ΔG, and pass badges',
  '吸能接近平衡、待注意提示': 'Endergonic near-equilibrium and review notices',
  '高危警报与违背守恒拦截': 'Critical hazards and conservation blocks',
  'ΔG‡ 活化能垒与曲线标注': 'ΔG‡ activation barrier and curve annotations',
  '浏览器在线版（WASM + 10k 精选库 + Lite 16 模型体系）': 'Browser Edition (WASM + 10k Curated KB + Lite 16-Model Suite)',
  '启发式蒸馏初筛与排序参考（以确定性引擎、xTB 与 ReactionT5v2 为准）': 'Heuristic distilled screening (deferred to deterministic kernel, xTB & ReactionT5v2)',
  '正向反应 BE 矩阵图编辑（100% 原子守恒，Web 首屏内置）': 'Forward BE-matrix graph edit (100% atom-conserving, bundled in Web)',
  '基于经典有机反应族/波谱规则语料训练的轻量化图神经网络，严格遵循原子/价键约束': 'Lightweight GNN trained on organic reaction-family & spectral rules',
  '逆合成策略断键位点与 12 类反应模板预测': 'Retrosynthetic disconnection sites & 12 reaction templates',
  '多任务理化与热力学性质（LogP/LogS/pKa/Mp/Bp/ΔHf）': 'Multi-task physchem & thermo (LogP/LogS/pKa/Mp/Bp/ΔHf)',
  '融合 50 条精编 + 172 条离线库实测熔沸点数据联合训练（Bp MAE 13.5°C / Mp MAE 20.4°C）': 'Trained on 50 curated + 172 offline exp. mp/bp records (Bp MAE 13.5°C / Mp MAE 20.4°C)',
  '表观活化能垒 ΔG‡、适宜温度 T_opt 与溶剂推荐': 'Apparent barrier ΔG‡, optimal T_opt & solvent hints',
  '逐原子 13C/1H NMR 化学位移与诊断红外吸收带预测': 'Per-atom 13C/1H NMR shifts & diagnostic IR bands',
  '反应温度/pH/光照/催化需求与触发条件预测': 'Reaction T/pH/light/catalyst condition prediction',
  '轻量启发式蒸馏模型，仅用于候选初筛与排序参考；核心反应与热力学结论以确定性化学引擎、GFN2-xTB 与 ReactionT5v2 为准': 'Lightweight screening model; primary conclusions rely on deterministic kernel, GFN2-xTB & ReactionT5v2',
  '标准生成焓 ΔHf°、吉布斯自由能 ΔGf° 与熵变 S°': 'Standard ΔHf°, ΔGf° & entropy S°',
  '主副产物产率、区域选择性与 E/Z 立体精排': 'Yield, regioselectivity & E/Z stereoselectivity ranking',
  '多官能团微/宏观 pKa/pKb 与两性离子优势形态': 'Multi-site micro/macro pKa/pKb & zwitterion speciation',
  '标准氧化还原电势 E° 与半反应氧化还原强度': 'Standard redox potential E° & half-reaction strength',
  '多溶剂溶解度、沉淀析出与气体相态预测': 'Multi-solvent solubility, precipitation & phase state',
  '分子偶极矩、原子偏电荷极值与极化率': 'Dipole moment, extreme partial charges & polarizability',
  '可见光吸收峰 λmax、溶液/固体颜色与荧光倾向': 'Visible λmax, color & fluorescence tendency',
  'GHS 易燃/剧毒/腐蚀/爆炸/强氧化/剧烈放热预警': 'GHS flammable/toxic/corrosive/explosive/oxidizer alerts',
  '复杂氧化还原电子转移数与水/气/盐副产物补全': 'Redox electron balance & H₂O/gas/salt byproduct completion',
  'HOMO/LUMO 前线轨道能级、带隙与化学硬度': 'HOMO/LUMO energies, gap & chemical hardness',
  '环张力能、空间位阻指数与构象异构能差': 'Ring strain, steric index & conformer ΔE',
  'SN2/SN1/E2/E1/AdE/AdN/SEAr/自由基 8 类基元机理': '8 elementary mechanisms (SN2/SN1/E2/E1/AdE/AdN/SEAr/radical)',
  '过渡金属配位数、稳定常数 logK 与螯合效应': 'TM coordination number, logK & chelation',
  '酸碱/金属/路易斯酸催化剂与质子/非质子溶剂推荐': 'Acid/base/metal/Lewis catalyst & solvent suggestions',
  '12 大经典有机命名反应家族自动识别': 'Auto-classification of 12 named organic reaction families',
  '轻量化正向多步与重排候选产物精排': 'Lightweight multi-step forward & rearrangement re-ranker',
  '轻量化逆合成多步路线可行性与成本评分': 'Lightweight retrosynthetic route feasibility & cost scorer',
  '全尺寸预训练 Seq2Seq 有机反应大模型（约 192 MB，仅桌面端本地运行）': 'Full pretrained Seq2Seq organic reaction model (~192 MB, Desktop local only)',
  '基于真实 USPTO 反应数据集预训练的 Seq2Seq 模型（桌面端 INT8 原生推理）': 'Pretrained on real USPTO reactions (native INT8 ONNX on Desktop)',
  '高级路径见下方': 'See advanced paths below',
  '该 192 MB 大模型仅在桌面端本地运行': 'This 192 MB model runs locally on Desktop only',
  '过渡态键长偏移与鞍点初猜（辅助 GFN2-xTB 收敛）': 'TS bond-length shifts & saddle initial guess (aids GFN2-xTB)',
  '阿伦尼乌斯指前因子 A、速率常数 k(T) 与半衰期': 'Arrhenius A-factor, rate constant k(T) & half-life',
  '激发态 S1/T1 能级、系间窜越与光化学量子产率': 'Excited S1/T1 levels, ISC & photochemical quantum yield',
  '催化循环 TOF/TON 与硫/卤素中毒失活风险': 'Catalytic TOF/TON & sulfur/halide poisoning risk',
  '自由基/缩聚/开环聚合倾向与玻璃化转变温度 Tg': 'Polymerization propensity & glass transition Tg',
  '无机晶格能、热分解温度与高温固相反应倾向': 'Lattice energy, decomposition T & solid-state reactivity',
  '多模型共识仲裁评分与 GFN2-xTB 复核触发决策': 'Consensus arbitration score & GFN2-xTB review trigger',
  'Web 端默认静默启用全部 31 个轻量化 ONNX 模型（Cloudflare Edge 加速分发 + 浏览器 Cache Storage 后台自动缓存）。': 'Web Demo silently enables 31 lightweight ONNX models via Cloudflare Edge & browser Cache Storage.',
  '弯箭头推演、投料收率计算、电荷分析、Hückel 芳香性判定、Mol/SDF 解析与 Smart-PNG 导出。': 'Curved arrows, stoichiometry, charges, Hückel aromaticity, Mol/SDF & Smart-PNG export.',
  'Web 轻量近似模式：已启用 Web-UFF/EEQ 构象优化与 NEB 路径松弛（桌面端支持完整 GFN2-xTB）': 'Web light mode: Web-UFF/EEQ conformers & NEB relaxation (full GFN2-xTB on Desktop)',
  '可选：手动指定本机 xtb.exe 路径（留空优先搜索 <程序目录>/sidecar 与 data/binaries）': 'Optional: custom xtb.exe path (auto-detects sidecar & data/binaries)',
  'ReactionT5v2-forward 离线反应预测（Rust 原生 ONNX）': 'ReactionT5v2-forward Offline Prediction (Rust Native ONNX)',
  '离线反应预测需在桌面端（Tauri）运行本地 Python Sidecar': 'Offline ReactionT5v2 runs natively on Desktop (Tauri)',
  '可选：自定义 ReactionT5v2 ONNX 模型目录（留空自动探测 sidecar 与 data/models）': 'Optional: custom ReactionT5v2 ONNX directory (auto-detects sidecar/data)',
  'GraphEdit-BE ONNX 模型已随 Web 端预置（首次推理时按需加载 WASM 运行时）': 'GraphEdit-BE ONNX is bundled for Web (lazy-loads WASM runtime)',
  '浏览器预览模式：常规 .mol/.sdf/.xyz 已原生支持': 'Browser mode: .mol/.sdf/.xyz supported natively',
  '可选：手动指定 obabel.exe 路径以支持 .cdx / .cif / .mol2': 'Optional: custom obabel.exe path for .cdx / .cif / .mol2',
  'AME2020 + Bethe–Weizsäcker SEMF · 独立核子/电荷守恒': 'AME2020 + Bethe–Weizsäcker SEMF · nucleon & charge conservation',
  '巴特曼方程解析解 · Nᵢ(t) / N₀（时间窗口 0 →': 'Bateman analytical solution · Nᵢ(t) / N₀ (window 0 →',
  'SCC-EHT Fukui 活性位 · 不饱和重键 · 极性杂原子/反应中心': 'SCC-EHT Fukui sites · unsaturated bonds · polar heteroatoms',
  'SCC-EHT Fukui 活性位 · 不饱和重键': 'SCC-EHT Fukui sites · unsaturated bonds',
  '极性杂原子/反应中心': 'Polar heteroatom / reactive center',
  'SCC-EHT Fukui 活性位': 'SCC-EHT Fukui site',
  '活性质子': 'Acidic H', '骨架碳位点': 'Backbone C site',
  '起始反应物复合物': 'Initial reactant complex', '物种 #1 (产物)': 'Species #1 (product)',
  '复制高 DPI PNG（贴入 Word/PPT）': 'Copy High-DPI PNG (Word/PPT)',
  '复制 CDXML（贴入 ChemDraw）': 'Copy CDXML (ChemDraw)',
  '导出 Smart-PNG（可拖回还原）': 'Export Smart-PNG (re-importable)',
  'LaTeX \\chemfig 代码（纯离线生成）': 'LaTeX \\chemfig Code (Offline)',
  '请先在画布中放置或框选至少 1 个反应物，再打开宏观实验仿真。': 'Place or select at least 1 reactant on the canvas before opening Macro Lab.',
  '当前分子：': 'Current Molecule:', '立体异构 (': 'Stereoisomers (', '互变异构 (': 'Tautomers (', '共振极限式 (': 'Resonance Forms (',
  '请先在画布选中或添加一个有机分子，再展开其立体异构体、互变异构体或共振极限式。': 'Select or add an organic molecule to enumerate isomers or resonance forms.',
  '作为单质原子卡片直接加入画布': 'Insert element atom card onto canvas',
  '在核化学实验室查看该元素的核素、衰变链与 Q 值': 'Open in Nuclear Lab (nuclides, decay & Q-value)',
  '电子层排布（K–Q 层）': 'Shells (K–Q)', '价层轨道电子排布（泡利原理 + 洪特规则）': 'Valence Orbitals (Pauli + Hund)',
  '按中英文名、缩写、CAS 号、分子式或用途搜索（如 DMSO、67-68-5、mCPBA）': 'Search name, alias, CAS, formula, or use (e.g. DMSO, 67-68-5, mCPBA)',
  '搜索中文/英文名、CAS、SMILES，回车可联网检索候选': 'Search name, CAS, or SMILES (Enter for online lookup)',
  '联网检索 PubChem / OPSIN 或按 SMILES 解析，先在候选栏展示再手动加入画布': 'Resolve via PubChem / OPSIN / SMILES into candidate bar',
  '神经毒性': 'Neurotoxic', '经皮吸收危险': 'Dermal Hazard', '易燃固体': 'Flammable Solid', '强腐蚀性': 'Strongly Corrosive',
  '自燃风险': 'Pyrophoric Risk', '吸入有害': 'Harmful if Inhaled', '强致敏性': 'Strong Sensitizer', '吸入剧毒': 'Fatal if Inhaled',
  '遇水放毒气': 'Toxic Gas w/ Water', '遇水/酸放氢气': 'H₂ w/ Water/Acid', '遇水自燃/爆炸': 'Pyrophoric w/ Water',
  '自燃性液体': 'Pyrophoric Liquid', '有机过氧化物': 'Organic Peroxide', '氧化性': 'Oxidizer',
  '受热/撞击分解': 'Heat/Shock Sensitive', '六价铬致癌': 'Cr(VI) Carcinogen', '遇水释放易燃 H2': 'Flammable H₂ w/ Water',
  '致敏性': 'Sensitizer', '严重眼损伤': 'Severe Eye Damage', '极度自燃': 'Highly Pyrophoric',
  '遇水剧烈燃烧': 'Ignites w/ Water', '遇水剧烈放热': 'Violent Exotherm w/ Water', '自反应物质': 'Self-Reactive',
  '易燃': 'Flammable', '高度易燃': 'Highly Flammable', '极度易燃': 'Extremely Flammable',
  '生殖毒性': 'Reproductive Toxicity', '腐蚀性': 'Corrosive', '剧毒': 'Toxic', '急性毒性': 'Acute Toxicity',
  '强氧化性': 'Strong Oxidizer', '强氧化剂': 'Oxidizer', '刺激性': 'Irritant', '眼刺激': 'Eye Irritant',
  '健康危害': 'Health Hazard', '致癌': 'Carcinogenic', '致癌疑虑': 'Suspected Carcinogen',
  '爆炸性': 'Explosive', '过氧化物风险': 'Peroxide Hazard', '遇水剧烈反应': 'Water-Reactive',
  '有毒': 'Toxic', '有害': 'Harmful', '危险': 'Danger', '环境危害': 'Env. Hazard',

  // === Periodic Table Chrome + All 118 Elements ===
  '分类': 'Category', 's/p/d/f区': 's/p/d/f Block', '电负性': 'Electronegativity',
  '第一电离能': 'Ionization Energy (I₁)', '第一电子亲和能': 'Electron Affinity (EA₁)',
  '原子半径': 'Atomic Radius', '熔点': 'Melting Pt', '沸点': 'Boiling Pt',
  '搜索符号/中英文/序数/分类': 'Search symbol, name, Z, or category',
  '关闭元素周期表': 'Close Periodic Table', '区': 'Block', '活性非金属': 'Reactive Nonmetal',
  '第': 'Period ', '周期 ·': ' ·', '相对原子质量': 'Atomic Weight', '电子排布': 'Electron Config',
  '常见氧化态': 'Oxidation States', '收起详细档案': 'Collapse Details', '放入画布': 'Add to Canvas',
  '核素/核化学': 'Nuclear Lab', '当前已选用该元素': 'Currently selected element',
  '原子结构与量子力学排布': 'Atomic Structure & Quantum Config', '未成对电子': 'Unpaired e⁻',
  '顺磁性': 'Paramagnetic', '抗磁性': 'Diamagnetic', '完整电子排布': 'Full Configuration',
  '最高能级电子量子数': 'Highest-Energy Quantum Numbers', '元素周期律定量参数': 'Periodic Properties',
  'Pauling 电负性 (χ)': 'Pauling χ', '第一电离能 (I₁)': '1st Ionization E (I₁)',
  '第一电子亲和能 (EA₁)': '1st Electron Affinity (EA₁)', '得电子放热': 'Exothermic gain',
  '共价 / 范德华半径': 'Covalent / vdW Radius', '多标度电负性对照': 'Electronegativity Scales',
  '宏观热力学与无机化学要点': 'Thermo & Inorganic Notes', '标准熔点': 'Melting Pt',
  '标准沸点': 'Boiling Pt', '标准密度': 'Density', '常见晶体结构': 'Crystal Structure',
  '金刚石/石墨/富勒烯': 'Diamond / Graphite / Fullerene', '发现年份': 'Discovered', '史前': 'Prehistoric',
  '化学要点：': 'Key Chemistry:', '化学要点:': 'Key Chemistry:', '镧系': 'Lanthanides', '锕系': 'Actinides',
  '镧系 (La–Lu · 4f) →': 'Lanthanides (La–Lu · 4f) →', '锕系 (Ac–Lr · 5f) →': 'Actinides (Ac–Lr · 5f) →',
  '关闭设置（Esc）': 'Close Settings (Esc)', '567,468 条': '567,468 items', '完成': 'Done', '布局': 'Layout',
  '新建分子、搜索导入结构，或加载教学示范画布': 'Create a molecule, search to import, or load a tutorial canvas',
  '溶解性与 SMILES': 'Solubility & SMILES', '与水及多数有机溶剂混溶': 'Miscible with water & most organics',
  'GHS 危害与实验安全要点': 'GHS Hazards & Safety Notes',
  '急性毒性(经口)': 'Acute Tox. (Oral)', '过量肝毒性': 'Hepatotoxic (OD)', '生殖毒性疑虑': 'Suspected Repro. Tox.',
  '无显著 GHS 危害': 'No Major GHS Hazard', '极强腐蚀性': 'Extremely Corrosive', '强脱水性': 'Strong Dehydrant',
  '眼损伤': 'Eye Damage', '刺激性酸雾': 'Irritant Acid Mist', '弱酸（低危）': 'Weak Acid (Low Hazard)',
  '遇水放热冒 HCl 烟': 'Exothermic w/ Water (HCl)', '一级致癌物': 'Group 1 Carcinogen',
  '急性毒性 (吸入/经口)': 'Acute Tox. (Inhal./Oral)', '皮肤腐蚀': 'Skin Corrosion',
  '急性毒性 (经口/吸入)': 'Acute Tox. (Oral/Inhal.)', '皮肤刺激': 'Skin Irritation',
  '皮肤/眼刺激': 'Skin/Eye Irritant', '急性毒性 (经口)': 'Acute Tox. (Oral)',
  '遇水放出剧毒气体 (HCN)': 'Toxic HCN Gas w/ Water', '皮肤致敏': 'Skin Sensitizer',
  '疑致癌': 'Suspected Carcinogen', '致癌物': 'Carcinogen', '水生环境危害': 'Aquatic Hazard',
  '遇湿易燃/放气': 'Flammable Gas w/ Moisture', '遇湿释放有毒气体': 'Toxic Gas w/ Moisture',
  '粉尘易燃': 'Combustible Dust', '刺激性气味': 'Pungent Odor', '剧毒蒸汽': 'Toxic Vapor',
  'Cu²⁺/酒石酸盐(aq)': 'Cu²⁺/Tartrate (aq)', 'C₅–C₇ 烷烃混合物': 'C₅–C₇ Alkanes', 'Ni-Al (水/醇润湿)': 'Ni-Al (wet)',
  '列×': 'cols ×', '行（每页': 'rows (per page', '每次 +100 条）': '+100 per click)',
  '气味：': 'Odor:', '空气/水行为：': 'Air/Water:', '储存规范：': 'Storage:', '补充物性：': 'Notes:',
  '空间构型：': 'Geometry:', '轨道杂化：': 'Hybridization:', '极性特征：': 'Polarity:',
  '电子结构：': 'Electronic:', '反应位点：': 'Reactive Site:',
  '氢':'Hydrogen','氦':'Helium','锂':'Lithium','铍':'Beryllium','硼':'Boron','碳':'Carbon','氮':'Nitrogen','氧':'Oxygen','氟':'Fluorine','氖':'Neon',
  '钠':'Sodium','镁':'Magnesium','铝':'Aluminum','硅':'Silicon','磷':'Phosphorus','硫':'Sulfur','氯':'Chlorine','氩':'Argon','钾':'Potassium','钙':'Calcium',
  '钪':'Scandium','钛':'Titanium','钒':'Vanadium','铬':'Chromium','锰':'Manganese','铁':'Iron','钴':'Cobalt','镍':'Nickel','铜':'Copper','锌':'Zinc',
  '镓':'Gallium','锗':'Germanium','砷':'Arsenic','硒':'Selenium','溴':'Bromine','氪':'Krypton','铷':'Rubidium','锶':'Strontium','钇':'Yttrium','锆':'Zirconium',
  '铌':'Niobium','钼':'Molybdenum','锝':'Technetium','钌':'Ruthenium','铑':'Rhodium','钯':'Palladium','银':'Silver','镉':'Cadmium','铟':'Indium','锡':'Tin',
  '锑':'Antimony','碲':'Tellurium','碘':'Iodine','氙':'Xenon','铯':'Cesium','钡':'Barium','镧':'Lanthanum','铈':'Cerium','镨':'Praseodymium','钕':'Neodymium',
  '钷':'Promethium','钐':'Samarium','铕':'Europium','钆':'Gadolinium','铽':'Terbium','镝':'Dysprosium','钬':'Holmium','铒':'Erbium','铥':'Thulium',
  '镱':'Ytterbium','镥':'Lutetium','铪':'Hafnium','钽':'Tantalum','钨':'Tungsten','铼':'Rhenium','锇':'Osmium','铱':'Iridium','铂':'Platinum',
  '金':'Gold','汞':'Mercury','铊':'Thallium','铅':'Lead','铋':'Bismuth','钋':'Polonium','砹':'Astatine','氡':'Radon','钫':'Francium','镭':'Radium',
  '锕':'Actinium','钍':'Thorium','镤':'Protactinium','铀':'Uranium','镎':'Neptunium','钚':'Plutonium','镅':'Americium','锔':'Curium','锫':'Berkelium','锎':'Californium',
  '锿':'Einsteinium','镄':'Fermium','钔':'Mendelevium','锘':'Nobelium','铹':'Lawrencium','𬬻':'Rutherfordium','𬭊':'Dubnium','𬭳':'Seaborgium','𬭛':'Bohrium','𬭶':'Hassium',
  '鿏':'Meitnerium','𫟼':'Darmstadtium','𬬭':'Roentgenium','𫔭':'Copernicium','鿔':'Copernicium','鿭':'Nihonium','𫓧':'Flerovium','镆':'Moscovium','𫟷':'Livermorium','鿬':'Tennessine','鿫':'Oganesson','气':'Oganesson',
};

/** Punctuation-tolerant phrase rules (matches both fullwidth Chinese and ASCII punctuation). */
const EN_TERM_RULES: Array<[RegExp, string | ((sub: string, ...args: string[]) => string)]> = [
  [/Web Demo\s*·\s*浏览器纯前端在线模式[\s\S]*/g, 'Web Demo · Client-side mode (10k curated KB + online OPSIN/PubChem + GraphEdit-BE ONNX). Download Desktop for full 567k offline KB & xTB/ReactionT5v2.'],
  [/Web Demo 已接入 Cloudflare D1[\s\S]*/g, 'Web Demo connects to Cloudflare D1 (567,468 compounds, FTS5) and 31 lightweight ONNX models (browser Cache Storage + WASM). Download Desktop for offline SQLite, xTB & ReactionT5v2.'],
  [/已直连 Cloudflare D1\s*\+\s*FTS5 全量云端物质库[\s\S]*/g, 'Connected to Cloudflare D1 + FTS5 full cloud KB (567,468 items, instant search).'],
  [/工作台就绪\s*[（(]点击查看最近\s*(\d+)\s*[条项]任务状态[）)]/g, 'Workbench Ready (click to view last $1 tasks)'],
  [/^当前项目[:：]\s*(.+?)\s*[（(](.+?)[，,]\s*含\s*(\d+)\s*个?画布[）)]/g, 'Project: $1 ($2, $3 canvas)'],
  [/[（(]拖拽排序\s*·\s*拖出页签栏拆为独立浮窗\s*·\s*双击拆为浮窗[）)]/g, ' (drag to reorder · drag out or double-click to float)'],
  [/加载更多[（(]已显示\s*([\d,]+)\s*\/\s*([\d,]+)\s*条/g, 'Load more (showing $1 / $2'],
  [/条[）)]\s*·\s*沙盒推荐[:：][\s\S]*/g, 'items) · Try: CHCl₃ + OH⁻, BF₃ + NH₃, Na + H₂O'],
  [/^ADCR \(MD\/CD\) 探索完成[:：]\s*基于 (\d+) 个活性原子发现 (\d+) 个物种节点[、,，]\s*(\d+) 条反应通道[（(]最低近似能垒 ([^）)]+)[）)]\.?$/g, 'ADCR (MD/CD) done: $1 active atoms, $2 species, $3 pathways (lowest barrier $4).'],
  [/^ADCR \(MD\/CD\) 探索完成[:：]\s*基于 (\d+) 个活性原子发现 (\d+) 个物种节点[、,，]\s*(\d+) 条反应通道[（(]最低近似能垒 ([^）:：]+)[:：]\s*(.+?)[）)][。.]?$/g, 'ADCR (MD/CD) done: $1 active atoms, $2 species, $3 pathways (lowest barrier $4: $5).'],
  [/^试剂瓶中无色澄明液体[\s\S]*/g, 'Clear colorless liquid'],
  [/当前为浏览器在线试玩版[；;,]?\s*下载桌面端可获得本地 SQLite 与 xTB\/OpenBabel 支持/g, 'Browser Web Demo; download Desktop for local SQLite and xTB/OpenBabel support'],
  [/新建节点\s*[（(]2D \/ 3D[）)][、,，]\s*画布或项目/g, 'New node (2D / 3D), canvas, or project'],
  [/常用物质收藏夹\s*[（(]随配置文件保存[）)]/g, 'Favorite substances (saved locally)'],
  [/外观[、,，]\s*画布[、,，]\s*导出[、,，]\s*计算[、,，]\s*网络与系统设置/g, 'Appearance, canvas, export, compute, network & system settings'],
  [/化学工具箱\s*[（(]周期表\s*·\s*百科\s*·\s*批量筛选\s*·\s*实验模拟\s*·\s*量子计算\s*·\s*识图[）)]/g, 'Chemistry Toolbox (Periodic Table · Atlas · SDF · Lab · Quantum · OCSR)'],
  [/打开控制台\s*[（(]Ctrl\/Cmd \+ K[）)]/g, 'Open Console (Ctrl/Cmd + K)'],
  [/工作台就绪\s*[（(]点击查看最近\s*(\d+)\s*[条项]任务状态[）)]/g, 'Workbench Ready (click to view last $1 tasks)'],
  [/当前项目[:：]\s*(.+?)\s*[（(](.+?)[，,]\s*含\s*(\d+)\s*个?画布[）)]/g, 'Project: $1 ($2, $3 canvas)'],
  [/Untitled Canvas\s*\(double-click rename\s*·\s*右键更多\s*·\s*中键关闭\)/g, 'Untitled Canvas (double-click rename · right-click menu · middle-click close)'],
  [/可直接新建分子进入 2D 编辑器[，,]\s*在顶部查库栏输入分子名\s*\/\s*SMILES\s*\/\s*多肽序列[，,]\s*或拖入本地/g, 'Create a molecule in the 2D editor, search name / SMILES / peptide in the top bar, or drop local'],
  [/:CCl₂ 协同 2e 环丙烷化 vs :CH₂\s*[（(]133\.7°[）)]\s*1e 自由基 Skell 对照实验/g, ':CCl₂ concerted 2e cyclopropanation vs :CH₂ (133.7°) 1e radical Skell control'],
  [/添加无机[、,，]\s*配合物[、,，]\s*卡宾\/自由基[、,，]\s*有机或空白分子/g, 'Add inorganic, complex, carbene/radical, organic, or blank molecule'],
  [/打开百科图谱\s*[（(]56\.7 万物质百科 \+ 50 套弯箭头图谱 \+ 189\+ 反应机理库[）)]/g, 'Open Atlas (567k compounds + 50 curved-arrow atlases + 189+ mechanisms)'],
  [/绘图参数[:：]\s*2D 原子显示[、,，]\s*孤对电子[、,，]\s*手性 R\/S[、,，]\s*氢键[、,，]\s*电子热图[、,，]\s*粗细倍率/g, 'Display options: 2D atoms, lone pairs, R/S stereo, H-bonds, charge map, stroke width'],
  [/画布快捷键与鼠标操作说明文档\s*[（(]快捷键 \?[）)]/g, 'Keyboard shortcuts & mouse controls (?)'],
  [/拖动模式\s*\(H\)[:：]\s*左键抓手拖动画布\s*·\s*右键框选\s*[（(]按住 Space 亦可临时拖动[）)]/g, 'Hand mode (H): Left-drag pan · Right-drag select (or hold Space)'],
  [/选择模式\s*\(V\)[:：]\s*左键框选\s*·\s*右键拖动画布/g, 'Select mode (V): Left-drag box select · Right-drag pan'],
  [/移动模式\s*\(M\)[:：]\s*八象限按住左键持续漫游\s*·\s*右键短按瞬移居中\s*·\s*右键长按鸟瞰着陆\s*·\s*键盘 ↑↓←→/g, 'Move mode (M): Hold left-click roam · Right-click center · Arrows ↑↓←→'],
  [/刷新并重载全部物质卡片\s*[（(]清除旧缓存[，,]\s*重新解析结构与反应连线[）)]/g, 'Refresh & reload all cards (clear cache, re-parse structures & edges)'],
  [/添加物质[:：]\s*打开物质添加页面/g, 'Add substance: open Quick Add dialog'],
  [/复制选中卡片\s*[（(]Ctrl\+D[，,]\s*溶剂\/临时催化剂卡片复制后自动转为常规反应物[）)]/g, 'Duplicate selected cards (Ctrl+D)'],
  [/全选画布全部物质卡片\s*[（(]Ctrl\+A[）)]/g, 'Select all molecule cards (Ctrl+A)'],
  [/删除选中的物质卡片\s*[（(]Delete[，,]\s*可 Ctrl\+Z 撤销[）)]/g, 'Delete selected cards (Delete, undo with Ctrl+Z)'],
  [/一键配平[:：]\s*对画布中所有已绘制的反应自动配平计量数\s*[（(]未参与?反应物质保持不变[）)]/g, 'Auto-balance all reactions on the canvas'],
  [/Close "扩展信息" panel/g, 'Close "Inspector" panel'],
  [/Close "([^"]+)" panel/g, (_, p) => `Close "${EN_EXACT_MAP[p] ?? p}" panel`],
  [/Float "([^"]+)" panel/g, (_, p) => `Float "${EN_EXACT_MAP[p] ?? p}" panel`],
  [/将「([^」]+)」整栏切换为浮窗/g, (_, p) => `Float "${EN_EXACT_MAP[p] ?? p}" panel`],
  [/关闭「([^」]+)」整栏/g, (_, p) => `Close "${EN_EXACT_MAP[p] ?? p}" panel`],
  [/机理图谱\s*\((\d+)\s*\+\s*(\d+)\)/g, 'Mechanisms ($1 + $2)'],
  [/结构模板\s*\((\d+)\)/g, 'Templates ($1)'],
  [/核心精选\s*([\d,+]+)/g, 'Curated $1'],
  [/精选\s*([\d,+]+)\s*·\s*PubChem/g, 'Curated $1 · PubChem'],
  [/离线全库\s*([\d,+]+)/g, 'Offline KB $1'],
  [/Class:\s*(单质|无机物|有机物|混合物)/g, (_, c) => `Class: ${EN_EXACT_MAP[c] ?? c}`],
  [/Role:\s*(溶剂|酸碱|氧化还原剂|催化剂|合成剂|基础原料|生物学)/g, (_, c) => `Role: ${EN_EXACT_MAP[c] ?? c}`],
  [/(气态|液态|固态)\s*\(298 K,\s*1 bar\)/g, (_, p) => `${EN_EXACT_MAP[p] ?? p} (298 K, 1 bar)`],
  [/水溶液\s*\(aqueous\)/g, 'Aqueous (aq)'],
  [/ADCR \(MD\/CD\) 探索完成[:：]\s*基于 (\d+) 个活性原子发现 (\d+) 个物种节点[，,]\s*(\d+) 条反应通道[（(]最低近似能垒 ([^）)]+)[）)]\.?/g, 'ADCR (MD/CD) done: $1 active atoms, $2 species, $3 pathways (lowest barrier $4).'],
  [/第\s*(\d+)\s*族/g, 'Group $1'],
  [/第\s*(\d+)\s*周期/g, 'Period $1'],
  [/(\d+)\s+[^\s()]+\s+\(([^)]+)\)\s*·\s*点击展开大学化学详细档案\s*·\s*双击设为绘图元素/g, '$1 $2 · Click for details · Double-click to select'],
  [/绝对值 ([\d.]+) eV[，,]\s*Pauling 等效 ([\d.]+)/g, 'Absolute $1 eV, Pauling eq. $2'],
  [/CD 成键驱动\s*/g, 'CD bond-driving '],
  [/^物种\s*#(\d+)\s*[（(]产物[）)]$/g, 'Species #$1 (product)'],
  [/[（(]可多选[，,]\s*再次点击取消[）)]/g, ' (multi-select, click again to clear)'],
  [/[（(]多选同时满足[，,]\s*再次点击取消[）)]/g, ' (AND filter, click again to clear)'],
  [/^化学本体[:：]\s*(单质|无机物|有机物|混合物)/g, (_, c) => `Class: ${EN_EXACT_MAP[c] ?? c}`],
  [/^实验角色[:：]\s*(溶剂|酸碱|氧化还原剂|催化剂|合成剂|基础原料|生物学)/g, (_, c) => `Role: ${EN_EXACT_MAP[c] ?? c}`],
  [/已直连 Cloudflare D1\s*\+\s*FTS5 全量云端物质库[\s\S]*/g, 'Connected to Cloudflare D1 + FTS5 full cloud KB (567,468 items, instant search).'],
  [/工作台就绪\s*[（(]点击查看最近\s*(\d+)\s*[条项]任务状态[）)]/g, 'Workbench Ready (click to view last $1 tasks)'],
  [/^当前项目[:：]\s*(.+?)\s*[（(](.+?)[，,]\s*含\s*(\d+)\s*个?画布[）)]/g, 'Project: $1 ($2, $3 canvas)'],
  [/[（(]拖拽排序\s*·\s*拖出页签栏拆为独立浮窗\s*·\s*双击拆为浮窗[）)]/g, ' (drag to reorder · drag out or double-click to float)'],
  [/加载更多[（(]已显示\s*([\d,]+)\s*\/\s*([\d,]+)\s*条/g, 'Load more (showing $1 / $2'],
  [/条[）)]\s*·\s*沙盒推荐[:：][\s\S]*/g, 'items) · Try: CHCl₃ + OH⁻, BF₃ + NH₃, Na + H₂O'],
  [/^ADCR \(MD\/CD\) 探索完成[:：]\s*基于 (\d+) 个活性原子发现 (\d+) 个物种节点[、,，]\s*(\d+) 条反应通道[（(]最低近似能垒 ([^）)]+)[）)]\.?$/g, 'ADCR (MD/CD) done: $1 active atoms, $2 species, $3 pathways (lowest barrier $4).'],
  [/^ADCR \(MD\/CD\) 探索完成[:：]\s*基于 (\d+) 个活性原子发现 (\d+) 个物种节点[、,，]\s*(\d+) 条反应通道[（(]最低近似能垒 ([^）:：]+)[:：]\s*(.+?)[）)][。.]?$/g, 'ADCR (MD/CD) done: $1 active atoms, $2 species, $3 pathways (lowest barrier $4: $5).'],
  [/^试剂瓶中无色澄明液体[\s\S]*/g, 'Clear colorless liquid'],
  [/工作台就绪\s*[（(]点击查看最近\s*(\d+)\s*[条项]任务状态[）)]/g, 'Workbench Ready (click to view last $1 tasks)'],
  [/^当前项目[:：]\s*(.+?)\s*[（(](.+?)[，,]\s*含\s*(\d+)\s*个?画布[）)]/g, 'Project: $1 ($2, $3 canvas)'],
  [/未命名项目/g, 'Untitled Project'],
  [/未命名化学画布/g, 'Untitled Canvas'],
  [/双击重命名/g, 'double-click rename'],
  [/点击补齐\s*[（(]([^）)]+)[）)]/g, 'Add $1'],
  [/已选(?:中)?\s*(\d+)\s*项/g, '$1 selected'],
  [/共\s*([\d,]+)\s*条(?:记录|物质|结果)?/g, '$1 items'],
  [/前\s*(\d+)\s*种/g, 'Top $1'],
  [/第\s*(\d+)\s*\/\s*(\d+)\s*页/g, 'Page $1/$2'],
  [/离线\s*GEM\s*自由能最小化/g, 'Offline GEM'],
  [/酸碱质子转移成盐/g, 'Acid-Base Salt Formation'],
  [/酸碱质子转移/g, 'Proton Transfer'],
  [/氢氧化物强酸中和/g, 'Hydroxide-Acid Neutralization'],
  [/过渡金属配位显色/g, 'TM-Ligand Complexation'],
  [/氧化还原反应/g, 'Redox Reaction'],
  [/反应结论与机理说明/g, 'Summary & Mechanism'],
  [/热力学与动力学/g, 'Thermodynamics & Kinetics'],
  [/多引擎求解审计明细/g, 'Multi-Engine Audit Log'],
  [/多模型排序候选/g, 'Ranked Model Candidates'],
  [/高确定度/g, 'High confidence'],
  [/低确定度/g, 'Low confidence'],
  [/多路径竞争/g, 'Competing pathways'],
  [/方法分歧/g, 'Method divergence'],
  [/谨慎参考/g, 'Review advised'],
  [/建议复核/g, 'Needs review'],
  [/表面钝化/g, 'Surface passivation'],
  [/经皮剧毒/g, 'Severe transdermal toxicity'],
  [/反应物不全/g, 'Missing reactant'],
  [/已优化/g, 'Optimized'],
  [/未优化/g, 'Unoptimized'],
  [/优化中/g, 'Optimizing'],
  [/估算值/g, 'Est.'],
  [/实测值/g, 'Exp.'],
  [/预测值/g, 'Pred.'],
];

const CJK_RE = /[\u4e00-\u9fff]/;

export function hasCjk(s: string): boolean {
  return CJK_RE.test(s);
}

/** Fast, idempotent phrase translator for English UI mode. */
export function translateZhUiToEn(raw: string): string {
  if (!raw || !CJK_RE.test(raw)) return raw;
  const trimmed = raw.trim();
  const exact = EN_EXACT_MAP[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }
  let out = raw;
  for (const [re, rep] of EN_TERM_RULES) {
    if (!CJK_RE.test(out)) break;
    out = typeof rep === 'string' ? out.replace(re, rep) : out.replace(re, rep as (...args: string[]) => string);
  }
  // Only normalize fullwidth punctuation once ALL CJK characters are translated so pass 2 never breaks regexes.
  if (!CJK_RE.test(out)) {
    out = out.replace(/（/g, ' (').replace(/）/g, ')').replace(/：/g, ': ').replace(/，/g, ', ').replace(/。/g, '. ').replace(/；/g, '; ').replace(/、/g, ', ');
  }
  return out;
}

const origTextMap = new WeakMap<Node, string>();
const origAttrMap = new WeakMap<Element, Record<string, string>>();
const TRANSLATED_ATTRS = ['title', 'placeholder', 'aria-label'] as const;

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (el.closest('[data-i18n-skip="true"]')) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'PRE') return true;
  return false;
}

function isLanguageSwitchLabel(text: string): boolean {
  const t = text.trim();
  return t === '中文' || t === '简体中文' || t === '中文 (简体)' || t === '中/EN' || t === '中';
}

export function applyEnglishDomPass(root: ParentNode = document.body): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement;
      if (!shouldSkipElement(parent)) {
        const cur = node.nodeValue ?? '';
        if (cur && CJK_RE.test(cur) && !isLanguageSwitchLabel(cur)) {
          if (!origTextMap.has(node)) origTextMap.set(node, cur);
          const next = translateZhUiToEn(cur);
          if (next !== cur) node.nodeValue = next;
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (!shouldSkipElement(el)) {
        let saved = origAttrMap.get(el);
        for (const attr of TRANSLATED_ATTRS) {
          const val = el.getAttribute(attr);
          if (val && CJK_RE.test(val) && !isLanguageSwitchLabel(val)) {
            if (!saved) {
              saved = {};
              origAttrMap.set(el, saved);
            }
            if (!(attr in saved)) saved[attr] = val;
            const next = translateZhUiToEn(val);
            if (next !== val) el.setAttribute(attr, next);
          }
        }
      }
    }
    node = walker.nextNode();
  }
}

export function restoreChineseDomPass(root: ParentNode = document.body): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const orig = origTextMap.get(node);
      if (orig !== undefined && node.nodeValue !== orig) {
        node.nodeValue = orig;
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const saved = origAttrMap.get(el);
      if (saved) {
        for (const attr of TRANSLATED_ATTRS) {
          if (attr in saved && el.getAttribute(attr) !== saved[attr]) {
            el.setAttribute(attr, saved[attr]);
          }
        }
      }
    }
    node = walker.nextNode();
  }
}
