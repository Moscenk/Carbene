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

const ZERO_PARTICLE_ELEMENT: ElementInfo = ElementInfo {
    atomic_num: 0,
    symbol: "",
    valence_electrons: 0,
    default_valence: 0,
    max_octet_electrons: 0,
    period: 0,
    is_transition_metal: false,
    atomic_weight: 0.0,
    exact_mass: 0.0,
    gasteiger_a: 0.0,
    gasteiger_b: 0.0,
    gasteiger_c: 0.0,
};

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
    ElementInfo { atomic_num: 2, symbol: "He", valence_electrons: 2, default_valence: 0, max_octet_electrons: 2, period: 1, is_transition_metal: false, atomic_weight: 4.003, exact_mass: 4.002603, gasteiger_a: 12.00, gasteiger_b: 10.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 3, symbol: "Li", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 6.940, exact_mass: 7.016004, gasteiger_a: 3.01, gasteiger_b: 4.77, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 4, symbol: "Be", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 9.012, exact_mass: 9.012182, gasteiger_a: 4.90, gasteiger_b: 5.80, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 5, symbol: "B", valence_electrons: 3, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 10.810, exact_mass: 11.009305, gasteiger_a: 5.98, gasteiger_b: 6.82, gasteiger_c: 1.60 },
    ElementInfo { atomic_num: 6, symbol: "C", valence_electrons: 4, default_valence: 4, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 12.011, exact_mass: 12.000000, gasteiger_a: 7.98, gasteiger_b: 9.18, gasteiger_c: 1.88 },
    ElementInfo { atomic_num: 7, symbol: "N", valence_electrons: 5, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 14.007, exact_mass: 14.003074, gasteiger_a: 11.54, gasteiger_b: 10.82, gasteiger_c: 1.36 },
    ElementInfo { atomic_num: 8, symbol: "O", valence_electrons: 6, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 15.999, exact_mass: 15.994915, gasteiger_a: 14.18, gasteiger_b: 12.92, gasteiger_c: 1.39 },
    ElementInfo { atomic_num: 9, symbol: "F", valence_electrons: 7, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 18.998, exact_mass: 18.998403, gasteiger_a: 14.66, gasteiger_b: 13.85, gasteiger_c: 2.31 },
    ElementInfo { atomic_num: 10, symbol: "Ne", valence_electrons: 8, default_valence: 0, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 20.180, exact_mass: 19.992440, gasteiger_a: 12.00, gasteiger_b: 10.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 11, symbol: "Na", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 22.990, exact_mass: 22.989769, gasteiger_a: 2.80, gasteiger_b: 4.50, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 12, symbol: "Mg", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 24.305, exact_mass: 23.985042, gasteiger_a: 3.75, gasteiger_b: 5.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 13, symbol: "Al", valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 26.982, exact_mass: 26.981538, gasteiger_a: 5.32, gasteiger_b: 5.88, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 14, symbol: "Si", valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 28.085, exact_mass: 27.976927, gasteiger_a: 7.30, gasteiger_b: 6.57, gasteiger_c: 0.66 },
    ElementInfo { atomic_num: 15, symbol: "P", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 30.974, exact_mass: 30.973762, gasteiger_a: 8.90, gasteiger_b: 8.24, gasteiger_c: 0.96 },
    ElementInfo { atomic_num: 16, symbol: "S", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 32.060, exact_mass: 31.972071, gasteiger_a: 10.14, gasteiger_b: 9.13, gasteiger_c: 1.38 },
    ElementInfo { atomic_num: 17, symbol: "Cl", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 35.450, exact_mass: 34.968853, gasteiger_a: 11.00, gasteiger_b: 9.69, gasteiger_c: 1.35 },
    ElementInfo { atomic_num: 18, symbol: "Ar", valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 39.948, exact_mass: 39.962383, gasteiger_a: 11.00, gasteiger_b: 9.50, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 19, symbol: "K", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 4, is_transition_metal: false, atomic_weight: 39.098, exact_mass: 38.963707, gasteiger_a: 2.42, gasteiger_b: 4.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 20, symbol: "Ca", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 4, is_transition_metal: false, atomic_weight: 40.078, exact_mass: 39.962591, gasteiger_a: 3.12, gasteiger_b: 4.60, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 21, symbol: "Sc", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 44.956, exact_mass: 44.955912, gasteiger_a: 3.34, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 22, symbol: "Ti", valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 47.867, exact_mass: 47.947946, gasteiger_a: 3.45, gasteiger_b: 5.10, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 23, symbol: "V", valence_electrons: 5, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 50.942, exact_mass: 50.943960, gasteiger_a: 3.60, gasteiger_b: 5.20, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 24, symbol: "Cr", valence_electrons: 6, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 51.996, exact_mass: 51.940508, gasteiger_a: 3.72, gasteiger_b: 5.30, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 25, symbol: "Mn", valence_electrons: 7, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 54.938, exact_mass: 54.938045, gasteiger_a: 3.72, gasteiger_b: 5.40, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 26, symbol: "Fe", valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 55.845, exact_mass: 55.934937, gasteiger_a: 4.06, gasteiger_b: 5.50, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 27, symbol: "Co", valence_electrons: 9, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.933, exact_mass: 58.933195, gasteiger_a: 4.30, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 28, symbol: "Ni", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.693, exact_mass: 57.935343, gasteiger_a: 4.40, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 29, symbol: "Cu", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 63.546, exact_mass: 62.929597, gasteiger_a: 4.48, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 30, symbol: "Zn", valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 65.380, exact_mass: 63.929142, gasteiger_a: 4.45, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 31, symbol: "Ga", valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 69.723, exact_mass: 68.925574, gasteiger_a: 5.60, gasteiger_b: 6.10, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 32, symbol: "Ge", valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 72.630, exact_mass: 73.921178, gasteiger_a: 7.20, gasteiger_b: 6.50, gasteiger_c: 0.80 },
    ElementInfo { atomic_num: 33, symbol: "As", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 74.922, exact_mass: 74.921596, gasteiger_a: 8.30, gasteiger_b: 7.60, gasteiger_c: 0.90 },
    ElementInfo { atomic_num: 34, symbol: "Se", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 78.971, exact_mass: 79.916521, gasteiger_a: 9.60, gasteiger_b: 8.50, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 35, symbol: "Br", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 79.904, exact_mass: 78.918337, gasteiger_a: 10.08, gasteiger_b: 8.47, gasteiger_c: 1.16 },
    ElementInfo { atomic_num: 36, symbol: "Kr", valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 83.798, exact_mass: 83.911507, gasteiger_a: 10.20, gasteiger_b: 8.80, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 37, symbol: "Rb", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 5, is_transition_metal: false, atomic_weight: 85.468, exact_mass: 84.911789, gasteiger_a: 2.34, gasteiger_b: 3.90, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 38, symbol: "Sr", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 5, is_transition_metal: false, atomic_weight: 87.620, exact_mass: 87.905612, gasteiger_a: 3.00, gasteiger_b: 4.50, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 39, symbol: "Y", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 88.906, exact_mass: 88.905848, gasteiger_a: 3.19, gasteiger_b: 4.80, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 40, symbol: "Zr", valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 91.224, exact_mass: 89.904704, gasteiger_a: 3.64, gasteiger_b: 5.10, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 41, symbol: "Nb", valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 92.906, exact_mass: 92.906378, gasteiger_a: 4.00, gasteiger_b: 5.30, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 42, symbol: "Mo", valence_electrons: 6, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 95.950, exact_mass: 97.905408, gasteiger_a: 4.10, gasteiger_b: 5.50, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 43, symbol: "Tc", valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 98.000, exact_mass: 97.907216, gasteiger_a: 4.20, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 44, symbol: "Ru", valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 101.070, exact_mass: 101.904349, gasteiger_a: 4.50, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 45, symbol: "Rh", valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 102.910, exact_mass: 102.905504, gasteiger_a: 4.30, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 46, symbol: "Pd", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 106.420, exact_mass: 105.903486, gasteiger_a: 4.45, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 47, symbol: "Ag", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 107.870, exact_mass: 106.905097, gasteiger_a: 4.44, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 48, symbol: "Cd", valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 112.410, exact_mass: 113.903358, gasteiger_a: 4.33, gasteiger_b: 5.60, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 49, symbol: "In", valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 114.820, exact_mass: 114.903878, gasteiger_a: 5.20, gasteiger_b: 5.90, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 50, symbol: "Sn", valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 118.710, exact_mass: 119.902195, gasteiger_a: 6.40, gasteiger_b: 6.20, gasteiger_c: 0.90 },
    ElementInfo { atomic_num: 51, symbol: "Sb", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 121.760, exact_mass: 120.903816, gasteiger_a: 7.40, gasteiger_b: 7.00, gasteiger_c: 0.90 },
    ElementInfo { atomic_num: 52, symbol: "Te", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 127.600, exact_mass: 129.906224, gasteiger_a: 8.60, gasteiger_b: 7.80, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 53, symbol: "I", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 126.904, exact_mass: 126.904473, gasteiger_a: 9.90, gasteiger_b: 7.96, gasteiger_c: 0.96 },
    ElementInfo { atomic_num: 54, symbol: "Xe", valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 131.290, exact_mass: 131.904154, gasteiger_a: 9.50, gasteiger_b: 8.20, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 55, symbol: "Cs", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 6, is_transition_metal: false, atomic_weight: 132.910, exact_mass: 132.905452, gasteiger_a: 2.18, gasteiger_b: 3.70, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 56, symbol: "Ba", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 6, is_transition_metal: false, atomic_weight: 137.330, exact_mass: 137.905247, gasteiger_a: 2.80, gasteiger_b: 4.30, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 57, symbol: "La", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 138.910, exact_mass: 138.906353, gasteiger_a: 3.10, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 58, symbol: "Ce", valence_electrons: 4, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 140.120, exact_mass: 139.905439, gasteiger_a: 3.15, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 59, symbol: "Pr", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 140.910, exact_mass: 140.907653, gasteiger_a: 3.15, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 60, symbol: "Nd", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 144.240, exact_mass: 141.907723, gasteiger_a: 3.15, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 61, symbol: "Pm", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 145.000, exact_mass: 144.912749, gasteiger_a: 3.15, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 62, symbol: "Sm", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 150.360, exact_mass: 151.919732, gasteiger_a: 3.20, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 63, symbol: "Eu", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 151.960, exact_mass: 152.921230, gasteiger_a: 3.20, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 64, symbol: "Gd", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 157.250, exact_mass: 157.924104, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 65, symbol: "Tb", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 158.930, exact_mass: 158.925347, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 66, symbol: "Dy", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 162.500, exact_mass: 163.929175, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 67, symbol: "Ho", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 164.930, exact_mass: 164.930322, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 68, symbol: "Er", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 167.260, exact_mass: 165.930293, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 69, symbol: "Tm", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 168.930, exact_mass: 168.934213, gasteiger_a: 3.25, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 70, symbol: "Yb", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 173.050, exact_mass: 173.938862, gasteiger_a: 3.20, gasteiger_b: 4.70, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 71, symbol: "Lu", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 174.970, exact_mass: 174.940772, gasteiger_a: 3.30, gasteiger_b: 4.80, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 72, symbol: "Hf", valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 178.490, exact_mass: 179.946550, gasteiger_a: 3.80, gasteiger_b: 5.20, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 73, symbol: "Ta", valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 180.950, exact_mass: 180.947996, gasteiger_a: 4.10, gasteiger_b: 5.40, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 74, symbol: "W", valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 183.840, exact_mass: 183.950931, gasteiger_a: 4.40, gasteiger_b: 5.70, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 75, symbol: "Re", valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 186.210, exact_mass: 186.955753, gasteiger_a: 4.60, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 76, symbol: "Os", valence_electrons: 8, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 190.230, exact_mass: 191.961481, gasteiger_a: 4.90, gasteiger_b: 5.90, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 77, symbol: "Ir", valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 192.220, exact_mass: 192.962926, gasteiger_a: 5.40, gasteiger_b: 6.00, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 78, symbol: "Pt", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 195.084, exact_mass: 194.964791, gasteiger_a: 5.60, gasteiger_b: 6.00, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 79, symbol: "Au", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 196.967, exact_mass: 196.966569, gasteiger_a: 5.77, gasteiger_b: 6.10, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 80, symbol: "Hg", valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 200.590, exact_mass: 201.970643, gasteiger_a: 4.91, gasteiger_b: 5.80, gasteiger_c: 1.20 },
    ElementInfo { atomic_num: 81, symbol: "Tl", valence_electrons: 3, default_valence: 1, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 204.380, exact_mass: 204.974428, gasteiger_a: 5.40, gasteiger_b: 5.90, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 82, symbol: "Pb", valence_electrons: 4, default_valence: 2, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 207.200, exact_mass: 207.976652, gasteiger_a: 6.30, gasteiger_b: 6.20, gasteiger_c: 0.90 },
    ElementInfo { atomic_num: 83, symbol: "Bi", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 208.980, exact_mass: 208.980399, gasteiger_a: 7.20, gasteiger_b: 6.80, gasteiger_c: 0.90 },
    ElementInfo { atomic_num: 84, symbol: "Po", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 209.000, exact_mass: 208.982430, gasteiger_a: 8.10, gasteiger_b: 7.50, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 85, symbol: "At", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 210.000, exact_mass: 209.987148, gasteiger_a: 9.10, gasteiger_b: 8.10, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 86, symbol: "Rn", valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 222.000, exact_mass: 222.017578, gasteiger_a: 9.00, gasteiger_b: 8.00, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 87, symbol: "Fr", valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 7, is_transition_metal: false, atomic_weight: 223.000, exact_mass: 223.019736, gasteiger_a: 2.10, gasteiger_b: 3.60, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 88, symbol: "Ra", valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 7, is_transition_metal: false, atomic_weight: 226.000, exact_mass: 226.025410, gasteiger_a: 2.75, gasteiger_b: 4.20, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 89, symbol: "Ac", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 227.000, exact_mass: 227.027752, gasteiger_a: 3.05, gasteiger_b: 4.60, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 90, symbol: "Th", valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 232.040, exact_mass: 232.038055, gasteiger_a: 3.25, gasteiger_b: 4.80, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 91, symbol: "Pa", valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 231.040, exact_mass: 231.035884, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 92, symbol: "U", valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 238.030, exact_mass: 238.050788, gasteiger_a: 3.45, gasteiger_b: 5.00, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 93, symbol: "Np", valence_electrons: 7, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 237.000, exact_mass: 237.048173, gasteiger_a: 3.45, gasteiger_b: 5.00, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 94, symbol: "Pu", valence_electrons: 6, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 244.000, exact_mass: 244.064204, gasteiger_a: 3.40, gasteiger_b: 5.00, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 95, symbol: "Am", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 243.000, exact_mass: 243.061381, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 96, symbol: "Cm", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 247.000, exact_mass: 247.070354, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 97, symbol: "Bk", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 247.000, exact_mass: 247.070307, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 98, symbol: "Cf", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 251.000, exact_mass: 251.079587, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 99, symbol: "Es", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 252.000, exact_mass: 252.082980, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 100, symbol: "Fm", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 257.000, exact_mass: 257.095105, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 101, symbol: "Md", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 258.000, exact_mass: 258.098431, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 102, symbol: "No", valence_electrons: 2, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 259.000, exact_mass: 259.101030, gasteiger_a: 3.30, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 103, symbol: "Lr", valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 266.000, exact_mass: 262.109630, gasteiger_a: 3.35, gasteiger_b: 4.90, gasteiger_c: 1.10 },
    ElementInfo { atomic_num: 104, symbol: "Rf", valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 267.000, exact_mass: 267.121790, gasteiger_a: 3.90, gasteiger_b: 5.20, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 105, symbol: "Db", valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 268.000, exact_mass: 268.125670, gasteiger_a: 4.00, gasteiger_b: 5.30, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 106, symbol: "Sg", valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 269.000, exact_mass: 269.128630, gasteiger_a: 4.10, gasteiger_b: 5.40, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 107, symbol: "Bh", valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 270.000, exact_mass: 270.133360, gasteiger_a: 4.20, gasteiger_b: 5.50, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 108, symbol: "Hs", valence_electrons: 8, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 277.000, exact_mass: 277.151900, gasteiger_a: 4.30, gasteiger_b: 5.60, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 109, symbol: "Mt", valence_electrons: 9, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 278.000, exact_mass: 278.156310, gasteiger_a: 4.40, gasteiger_b: 5.60, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 110, symbol: "Ds", valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 281.000, exact_mass: 281.164510, gasteiger_a: 4.50, gasteiger_b: 5.70, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 111, symbol: "Rg", valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 282.000, exact_mass: 282.169120, gasteiger_a: 4.60, gasteiger_b: 5.70, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 112, symbol: "Cn", valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 285.000, exact_mass: 285.177120, gasteiger_a: 4.50, gasteiger_b: 5.70, gasteiger_c: 1.15 },
    ElementInfo { atomic_num: 113, symbol: "Nh", valence_electrons: 3, default_valence: 1, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 286.000, exact_mass: 286.182210, gasteiger_a: 5.30, gasteiger_b: 5.90, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 114, symbol: "Fl", valence_electrons: 4, default_valence: 2, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 289.000, exact_mass: 289.190420, gasteiger_a: 6.00, gasteiger_b: 6.10, gasteiger_c: 0.95 },
    ElementInfo { atomic_num: 115, symbol: "Mc", valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 290.000, exact_mass: 290.195980, gasteiger_a: 6.80, gasteiger_b: 6.50, gasteiger_c: 0.95 },
    ElementInfo { atomic_num: 116, symbol: "Lv", valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 293.000, exact_mass: 293.204490, gasteiger_a: 7.60, gasteiger_b: 7.10, gasteiger_c: 0.95 },
    ElementInfo { atomic_num: 117, symbol: "Ts", valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 294.000, exact_mass: 294.210460, gasteiger_a: 8.50, gasteiger_b: 7.70, gasteiger_c: 1.00 },
    ElementInfo { atomic_num: 118, symbol: "Og", valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 294.000, exact_mass: 294.213920, gasteiger_a: 8.60, gasteiger_b: 7.80, gasteiger_c: 1.00 },
];

pub fn element_by_num(atomic_num: u8) -> &'static ElementInfo {
    if atomic_num == 0 {
        return &ZERO_PARTICLE_ELEMENT;
    }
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
