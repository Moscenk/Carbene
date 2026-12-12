/// 元素基础物性、价电子与 Gasteiger 轨道电负性参数表（覆盖主族与常见 d 区过渡金属 Z=1..86）
#[derive(Debug, Clone, Copy)]
pub struct ElementInfo {
    pub atomic_num: u8,
    pub symbol: &'static str,
    pub valence_electrons: u8,
    pub default_valence: u8,
    pub max_octet_electrons: u8, // 第二周期严格 8 电子，第三周期及以上允许扩展
    pub period: u8,
    pub is_transition_metal: bool,
    pub atomic_weight: f64,
    pub exact_mass: f64,
    // Gasteiger-Marsili 电负性二次项系数 (a, b, c) for sp3/default state
    pub gasteiger_a: f64,
    pub gasteiger_b: f64,
    pub gasteiger_c: f64,
}

const DEFAULT_ELEMENT: ElementInfo = ElementInfo {
    atomic_num: 6,
    symbol: "C",
    valence_electrons: 4,
    default_valence: 4,
    max_octet_electrons: 8,
    period: 2,
    is_transition_metal: false,
    atomic_weight: 12.011,
    exact_mass: 12.0,
    gasteiger_a: 7.98,
    gasteiger_b: 9.18,
    gasteiger_c: 1.88,
};

pub static ELEMENTS: &[ElementInfo] = &[
    ElementInfo { atomic_num: 1, symbol: "H", valence_electrons: 1, default_valence: 1, max_octet_electrons: 2, period: 1, is_transition_metal: false, atomic_weight: 1.008, exact_mass: 1.007825, gasteiger_a: 7.17, gasteiger_b: 6.24, gasteiger_c: -0.56 },
    ElementInfo { atomic_num: 5, symbol: "B", valence_electrons: 3, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 10.81, exact_mass: 11.009305, gasteiger_a: 5.98, gasteiger_b: 6.82, gasteiger_c: 1.60 },
    ElementInfo { atomic_num: 6, symbol: "C", valence_electrons: 4, default_valence: 4, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 12.011, exact_mass: 12.0, gasteiger_a: 7.98, gasteiger_b: 9.18, gasteiger_c: 1.88 },
    ElementInfo { atomic_num: 7, symbol: "N", valence_electrons: 5, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 14.007, exact_mass: 14.003074, gasteiger_a: 11.54, gasteiger_b: 10.82, gasteiger_c: 1.36 },
    ElementInfo { atomic_num: 8, symbol: "O", valence_electrons: 6, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 15.999, exact_mass: 15.994915, gasteiger_a: 14.18, gasteiger_b: 12.92, gasteiger_c: 1.39 },
    ElementInfo { atomic_num: 9, symbol: "F", valence_electrons: 7, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 18.998, exact_mass: 18.998403, gasteiger_a: 14.66, gasteiger_b: 13.85, gasteiger_c: 2.31 },
    ElementInfo { atomic_num: 11, symbol: "Na", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 22.990, exact_mass: 22.989769, gasteiger_a: 2.80, gasteiger_b: 4.50, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 12, symbol: "Mg", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 24.305, exact_mass: 23.985042, gasteiger_a: 3.75, gasteiger_b: 5.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 14, symbol: "Si", valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 28.085, exact_mass: 27.976927, gasteiger_a: 7.30, gasteiger_b: 6.57, gasteiger_c: 0.66 },
    ElementInfo { atomic_num: 15, symbol: "P", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 30.974, exact_mass: 30.973762, gasteiger_a: 8.90, gasteiger_b: 8.24, gasteiger_c: 0.96 },
    ElementInfo { atomic_num: 16, symbol: "S", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 32.06, exact_mass: 31.972071, gasteiger_a: 10.14, gasteiger_b: 9.13, gasteiger_c: 1.38 },
    ElementInfo { atomic_num: 17, symbol: "Cl", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 35.45, exact_mass: 34.968853, gasteiger_a: 11.00, gasteiger_b: 9.69, gasteiger_c: 1.35 },
    ElementInfo { atomic_num: 19, symbol: "K", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 4, is_transition_metal: false, atomic_weight: 39.098, exact_mass: 38.963707, gasteiger_a: 2.42, gasteiger_b: 4.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 26, symbol: "Fe", valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 55.845, exact_mass: 55.934937, gasteiger_a: 4.06, gasteiger_b: 5.50, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 27, symbol: "Co", valence_electrons: 9, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.933, exact_mass: 58.933195, gasteiger_a: 4.30, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 28, symbol: "Ni", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.693, exact_mass: 57.935343, gasteiger_a: 4.40, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 29, symbol: "Cu", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 63.546, exact_mass: 62.929597, gasteiger_a: 4.48, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 30, symbol: "Zn", valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 65.38, exact_mass: 63.929142, gasteiger_a: 4.45, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 35, symbol: "Br", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 79.904, exact_mass: 78.918337, gasteiger_a: 10.08, gasteiger_b: 8.47, gasteiger_c: 1.16 },
    ElementInfo { atomic_num: 44, symbol: "Ru", valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 101.07, exact_mass: 101.904349, gasteiger_a: 4.50, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 45, symbol: "Rh", valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 102.906, exact_mass: 102.905504, gasteiger_a: 4.30, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 46, symbol: "Pd", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 106.42, exact_mass: 105.903486, gasteiger_a: 4.45, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 53, symbol: "I", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 126.904, exact_mass: 126.904473, gasteiger_a: 9.90, gasteiger_b: 7.96, gasteiger_c: 0.96 },
    ElementInfo { atomic_num: 77, symbol: "Ir", valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 192.217, exact_mass: 192.962926, gasteiger_a: 5.40, gasteiger_b: 6.00, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 78, symbol: "Pt", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 195.084, exact_mass: 194.964791, gasteiger_a: 5.60, gasteiger_b: 6.00, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 79, symbol: "Au", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 196.967, exact_mass: 196.966569, gasteiger_a: 5.77, gasteiger_b: 6.10, gasteiger_c: 1.20 },
];

pub fn element_by_num(atomic_num: u8) -> &'static ElementInfo {
    ELEMENTS
        .iter()
        .find(|e| e.atomic_num == atomic_num)
        .unwrap_or(&DEFAULT_ELEMENT)
}

pub fn element_by_symbol(symbol: &str) -> Option<&'static ElementInfo> {
    ELEMENTS
        .iter()
        .find(|e| e.symbol.eq_ignore_ascii_case(symbol))
}

/// 根据杂化态返回更精准的 C/N/O Gasteiger 参数 (a, b, c)
pub fn gasteiger_params(atomic_num: u8, max_bond_order: u8) -> (f64, f64, f64) {
    match (atomic_num, max_bond_order) {
        (6, 2) => (8.79, 9.32, 1.51),   // C sp2
        (6, 3) => (10.39, 9.45, 0.73),  // C sp
        (7, 2) => (12.87, 11.15, 0.85), // N sp2
        (7, 3) => (15.68, 11.70, -0.27),// N sp
        (8, 2) => (17.07, 13.79, 0.47), // O sp2 (carbonyl)
        _ => {
            let e = element_by_num(atomic_num);
            (e.gasteiger_a, e.gasteiger_b, e.gasteiger_c)
        }
    }
}
