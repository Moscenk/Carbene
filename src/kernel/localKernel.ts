import { materializeSuperatomsForCompute } from '../editor2d/superatoms';
import { analyzeGraphWasmSync } from './chemCoreWasm';
import { getNuclideMassU } from './nuclearChemEngine';
import type {
  AnalyzeGraphResponse,
  AtomNode,
  BondEdge,
  ChemGraph,
  CurvedArrowOp,
  ElementMeta,
  GraphSummary,
  MechanismResult,
  ValenceDiag,
} from './types';

export const ELEMENTS: ElementMeta[] = [
  { atomic_num: 1, symbol: 'H', valence_electrons: 1, default_valence: 1, max_octet_electrons: 2, period: 1, is_transition_metal: false, atomic_weight: 1.008, exact_mass: 1.007825, gasteiger_a: 7.17, gasteiger_b: 6.24, gasteiger_c: -0.56, color: '#cbd5e1' },
  { atomic_num: 2, symbol: 'He', valence_electrons: 2, default_valence: 0, max_octet_electrons: 2, period: 1, is_transition_metal: false, atomic_weight: 4.003, exact_mass: 4.002603, gasteiger_a: 12.0, gasteiger_b: 10.0, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 3, symbol: 'Li', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 6.94, exact_mass: 7.016004, gasteiger_a: 3.01, gasteiger_b: 4.77, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 4, symbol: 'Be', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 9.012, exact_mass: 9.012182, gasteiger_a: 4.9, gasteiger_b: 5.8, gasteiger_c: 1.1, color: '#fb923c' },
  { atomic_num: 5, symbol: 'B', valence_electrons: 3, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 10.81, exact_mass: 11.009305, gasteiger_a: 5.98, gasteiger_b: 6.82, gasteiger_c: 1.6, color: '#f472b6' },
  { atomic_num: 6, symbol: 'C', valence_electrons: 4, default_valence: 4, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 12.011, exact_mass: 12.0, gasteiger_a: 7.98, gasteiger_b: 9.18, gasteiger_c: 1.88, color: '#e2e8f0' },
  { atomic_num: 7, symbol: 'N', valence_electrons: 5, default_valence: 3, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 14.007, exact_mass: 14.003074, gasteiger_a: 11.54, gasteiger_b: 10.82, gasteiger_c: 1.36, color: '#60a5fa' },
  { atomic_num: 8, symbol: 'O', valence_electrons: 6, default_valence: 2, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 15.999, exact_mass: 15.994915, gasteiger_a: 14.18, gasteiger_b: 12.92, gasteiger_c: 1.39, color: '#f87171' },
  { atomic_num: 9, symbol: 'F', valence_electrons: 7, default_valence: 1, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 18.998, exact_mass: 18.998403, gasteiger_a: 14.66, gasteiger_b: 13.85, gasteiger_c: 2.31, color: '#4ade80' },
  { atomic_num: 10, symbol: 'Ne', valence_electrons: 8, default_valence: 0, max_octet_electrons: 8, period: 2, is_transition_metal: false, atomic_weight: 20.18, exact_mass: 19.99244, gasteiger_a: 12.0, gasteiger_b: 10.0, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 11, symbol: 'Na', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 22.99, exact_mass: 22.989769, gasteiger_a: 2.8, gasteiger_b: 4.5, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 12, symbol: 'Mg', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 3, is_transition_metal: false, atomic_weight: 24.305, exact_mass: 23.985042, gasteiger_a: 3.75, gasteiger_b: 5.0, gasteiger_c: 1.0, color: '#fb923c' },
  { atomic_num: 13, symbol: 'Al', valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 26.982, exact_mass: 26.981538, gasteiger_a: 5.32, gasteiger_b: 5.88, gasteiger_c: 1.0, color: '#94a3b8' },
  { atomic_num: 14, symbol: 'Si', valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 28.085, exact_mass: 27.976927, gasteiger_a: 7.3, gasteiger_b: 6.57, gasteiger_c: 0.66, color: '#facc15' },
  { atomic_num: 15, symbol: 'P', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 30.974, exact_mass: 30.973762, gasteiger_a: 8.9, gasteiger_b: 8.24, gasteiger_c: 0.96, color: '#fb923c' },
  { atomic_num: 16, symbol: 'S', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 32.06, exact_mass: 31.972071, gasteiger_a: 10.14, gasteiger_b: 9.13, gasteiger_c: 1.38, color: '#fde047' },
  { atomic_num: 17, symbol: 'Cl', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 35.45, exact_mass: 34.968853, gasteiger_a: 11.0, gasteiger_b: 9.69, gasteiger_c: 1.35, color: '#34d399' },
  { atomic_num: 18, symbol: 'Ar', valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 3, is_transition_metal: false, atomic_weight: 39.948, exact_mass: 39.962383, gasteiger_a: 11.0, gasteiger_b: 9.5, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 19, symbol: 'K', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 4, is_transition_metal: false, atomic_weight: 39.098, exact_mass: 38.963707, gasteiger_a: 2.42, gasteiger_b: 4.0, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 20, symbol: 'Ca', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 4, is_transition_metal: false, atomic_weight: 40.078, exact_mass: 39.962591, gasteiger_a: 3.12, gasteiger_b: 4.6, gasteiger_c: 1.0, color: '#fb923c' },
  { atomic_num: 21, symbol: 'Sc', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 44.956, exact_mass: 44.955912, gasteiger_a: 3.34, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#fbbf24' },
  { atomic_num: 22, symbol: 'Ti', valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 47.867, exact_mass: 47.947946, gasteiger_a: 3.45, gasteiger_b: 5.1, gasteiger_c: 1.15, color: '#94a3b8' },
  { atomic_num: 23, symbol: 'V', valence_electrons: 5, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 50.942, exact_mass: 50.94396, gasteiger_a: 3.6, gasteiger_b: 5.2, gasteiger_c: 1.15, color: '#a78bfa' },
  { atomic_num: 24, symbol: 'Cr', valence_electrons: 6, default_valence: 3, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 51.996, exact_mass: 51.940508, gasteiger_a: 3.72, gasteiger_b: 5.3, gasteiger_c: 1.2, color: '#38bdf8' },
  { atomic_num: 25, symbol: 'Mn', valence_electrons: 7, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 54.938, exact_mass: 54.938045, gasteiger_a: 3.72, gasteiger_b: 5.4, gasteiger_c: 1.2, color: '#c084fc' },
  { atomic_num: 26, symbol: 'Fe', valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 55.845, exact_mass: 55.934937, gasteiger_a: 4.06, gasteiger_b: 5.5, gasteiger_c: 1.2, color: '#f97316' },
  { atomic_num: 27, symbol: 'Co', valence_electrons: 9, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.933, exact_mass: 58.933195, gasteiger_a: 4.3, gasteiger_b: 5.6, gasteiger_c: 1.2, color: '#ec4899' },
  { atomic_num: 28, symbol: 'Ni', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 58.693, exact_mass: 57.935343, gasteiger_a: 4.4, gasteiger_b: 5.7, gasteiger_c: 1.2, color: '#22c55e' },
  { atomic_num: 29, symbol: 'Cu', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 63.546, exact_mass: 62.929597, gasteiger_a: 4.48, gasteiger_b: 5.7, gasteiger_c: 1.2, color: '#fb923c' },
  { atomic_num: 30, symbol: 'Zn', valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 4, is_transition_metal: true, atomic_weight: 65.38, exact_mass: 63.929142, gasteiger_a: 4.45, gasteiger_b: 5.6, gasteiger_c: 1.2, color: '#60a5fa' },
  { atomic_num: 31, symbol: 'Ga', valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 69.723, exact_mass: 68.925574, gasteiger_a: 5.6, gasteiger_b: 6.1, gasteiger_c: 1.0, color: '#94a3b8' },
  { atomic_num: 32, symbol: 'Ge', valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 72.63, exact_mass: 73.921178, gasteiger_a: 7.2, gasteiger_b: 6.5, gasteiger_c: 0.8, color: '#2dd4bf' },
  { atomic_num: 33, symbol: 'As', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 74.922, exact_mass: 74.921596, gasteiger_a: 8.3, gasteiger_b: 7.6, gasteiger_c: 0.9, color: '#2dd4bf' },
  { atomic_num: 34, symbol: 'Se', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 78.971, exact_mass: 79.916521, gasteiger_a: 9.6, gasteiger_b: 8.5, gasteiger_c: 1.1, color: '#facc15' },
  { atomic_num: 35, symbol: 'Br', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 79.904, exact_mass: 78.918337, gasteiger_a: 10.08, gasteiger_b: 8.47, gasteiger_c: 1.16, color: '#b45309' },
  { atomic_num: 36, symbol: 'Kr', valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 4, is_transition_metal: false, atomic_weight: 83.798, exact_mass: 83.911507, gasteiger_a: 10.2, gasteiger_b: 8.8, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 37, symbol: 'Rb', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 5, is_transition_metal: false, atomic_weight: 85.468, exact_mass: 84.911789, gasteiger_a: 2.34, gasteiger_b: 3.9, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 38, symbol: 'Sr', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 5, is_transition_metal: false, atomic_weight: 87.62, exact_mass: 87.905612, gasteiger_a: 3.0, gasteiger_b: 4.5, gasteiger_c: 1.0, color: '#fb923c' },
  { atomic_num: 39, symbol: 'Y', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 88.906, exact_mass: 88.905848, gasteiger_a: 3.19, gasteiger_b: 4.8, gasteiger_c: 1.1, color: '#fbbf24' },
  { atomic_num: 40, symbol: 'Zr', valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 91.224, exact_mass: 89.904704, gasteiger_a: 3.64, gasteiger_b: 5.1, gasteiger_c: 1.15, color: '#94a3b8' },
  { atomic_num: 41, symbol: 'Nb', valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 92.906, exact_mass: 92.906378, gasteiger_a: 4.0, gasteiger_b: 5.3, gasteiger_c: 1.15, color: '#a78bfa' },
  { atomic_num: 42, symbol: 'Mo', valence_electrons: 6, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 95.95, exact_mass: 97.905408, gasteiger_a: 4.1, gasteiger_b: 5.5, gasteiger_c: 1.2, color: '#38bdf8' },
  { atomic_num: 43, symbol: 'Tc', valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 98.0, exact_mass: 97.907216, gasteiger_a: 4.2, gasteiger_b: 5.6, gasteiger_c: 1.2, color: '#c084fc' },
  { atomic_num: 44, symbol: 'Ru', valence_electrons: 8, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 101.07, exact_mass: 101.904349, gasteiger_a: 4.5, gasteiger_b: 5.8, gasteiger_c: 1.2, color: '#22d3ee' },
  { atomic_num: 45, symbol: 'Rh', valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 102.91, exact_mass: 102.905504, gasteiger_a: 4.3, gasteiger_b: 5.8, gasteiger_c: 1.2, color: '#34d399' },
  { atomic_num: 46, symbol: 'Pd', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 106.42, exact_mass: 105.903486, gasteiger_a: 4.45, gasteiger_b: 5.8, gasteiger_c: 1.2, color: '#38bdf8' },
  { atomic_num: 47, symbol: 'Ag', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 107.87, exact_mass: 106.905097, gasteiger_a: 4.44, gasteiger_b: 5.7, gasteiger_c: 1.2, color: '#cbd5e1' },
  { atomic_num: 48, symbol: 'Cd', valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 5, is_transition_metal: true, atomic_weight: 112.41, exact_mass: 113.903358, gasteiger_a: 4.33, gasteiger_b: 5.6, gasteiger_c: 1.2, color: '#fde047' },
  { atomic_num: 49, symbol: 'In', valence_electrons: 3, default_valence: 3, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 114.82, exact_mass: 114.903878, gasteiger_a: 5.2, gasteiger_b: 5.9, gasteiger_c: 1.0, color: '#94a3b8' },
  { atomic_num: 50, symbol: 'Sn', valence_electrons: 4, default_valence: 4, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 118.71, exact_mass: 119.902195, gasteiger_a: 6.4, gasteiger_b: 6.2, gasteiger_c: 0.9, color: '#94a3b8' },
  { atomic_num: 51, symbol: 'Sb', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 121.76, exact_mass: 120.903816, gasteiger_a: 7.4, gasteiger_b: 7.0, gasteiger_c: 0.9, color: '#2dd4bf' },
  { atomic_num: 52, symbol: 'Te', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 127.6, exact_mass: 129.906224, gasteiger_a: 8.6, gasteiger_b: 7.8, gasteiger_c: 1.0, color: '#2dd4bf' },
  { atomic_num: 53, symbol: 'I', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 126.904, exact_mass: 126.904473, gasteiger_a: 9.9, gasteiger_b: 7.96, gasteiger_c: 0.96, color: '#c084fc' },
  { atomic_num: 54, symbol: 'Xe', valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 5, is_transition_metal: false, atomic_weight: 131.29, exact_mass: 131.904154, gasteiger_a: 9.5, gasteiger_b: 8.2, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 55, symbol: 'Cs', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 6, is_transition_metal: false, atomic_weight: 132.91, exact_mass: 132.905452, gasteiger_a: 2.18, gasteiger_b: 3.7, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 56, symbol: 'Ba', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 6, is_transition_metal: false, atomic_weight: 137.33, exact_mass: 137.905247, gasteiger_a: 2.8, gasteiger_b: 4.3, gasteiger_c: 1.0, color: '#fb923c' },
  { atomic_num: 57, symbol: 'La', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 138.91, exact_mass: 138.906353, gasteiger_a: 3.1, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 58, symbol: 'Ce', valence_electrons: 4, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 140.12, exact_mass: 139.905439, gasteiger_a: 3.15, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 59, symbol: 'Pr', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 140.91, exact_mass: 140.907653, gasteiger_a: 3.15, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 60, symbol: 'Nd', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 144.24, exact_mass: 141.907723, gasteiger_a: 3.15, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 61, symbol: 'Pm', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 145.0, exact_mass: 144.912749, gasteiger_a: 3.15, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 62, symbol: 'Sm', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 150.36, exact_mass: 151.919732, gasteiger_a: 3.2, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 63, symbol: 'Eu', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 151.96, exact_mass: 152.92123, gasteiger_a: 3.2, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 64, symbol: 'Gd', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 157.25, exact_mass: 157.924104, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 65, symbol: 'Tb', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 158.93, exact_mass: 158.925347, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 66, symbol: 'Dy', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 162.5, exact_mass: 163.929175, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 67, symbol: 'Ho', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 164.93, exact_mass: 164.930322, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 68, symbol: 'Er', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 167.26, exact_mass: 165.930293, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 69, symbol: 'Tm', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 168.93, exact_mass: 168.934213, gasteiger_a: 3.25, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 70, symbol: 'Yb', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 173.05, exact_mass: 173.938862, gasteiger_a: 3.2, gasteiger_b: 4.7, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 71, symbol: 'Lu', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 174.97, exact_mass: 174.940772, gasteiger_a: 3.3, gasteiger_b: 4.8, gasteiger_c: 1.1, color: '#818cf8' },
  { atomic_num: 72, symbol: 'Hf', valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 178.49, exact_mass: 179.94655, gasteiger_a: 3.8, gasteiger_b: 5.2, gasteiger_c: 1.15, color: '#94a3b8' },
  { atomic_num: 73, symbol: 'Ta', valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 180.95, exact_mass: 180.947996, gasteiger_a: 4.1, gasteiger_b: 5.4, gasteiger_c: 1.15, color: '#a78bfa' },
  { atomic_num: 74, symbol: 'W', valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 183.84, exact_mass: 183.950931, gasteiger_a: 4.4, gasteiger_b: 5.7, gasteiger_c: 1.2, color: '#38bdf8' },
  { atomic_num: 75, symbol: 'Re', valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 186.21, exact_mass: 186.955753, gasteiger_a: 4.6, gasteiger_b: 5.8, gasteiger_c: 1.2, color: '#c084fc' },
  { atomic_num: 76, symbol: 'Os', valence_electrons: 8, default_valence: 4, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 190.23, exact_mass: 191.961481, gasteiger_a: 4.9, gasteiger_b: 5.9, gasteiger_c: 1.2, color: '#60a5fa' },
  { atomic_num: 77, symbol: 'Ir', valence_electrons: 9, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 192.22, exact_mass: 192.962926, gasteiger_a: 5.4, gasteiger_b: 6.0, gasteiger_c: 1.2, color: '#38bdf8' },
  { atomic_num: 78, symbol: 'Pt', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 195.084, exact_mass: 194.964791, gasteiger_a: 5.6, gasteiger_b: 6.0, gasteiger_c: 1.2, color: '#94a3b8' },
  { atomic_num: 79, symbol: 'Au', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 196.967, exact_mass: 196.966569, gasteiger_a: 5.77, gasteiger_b: 6.1, gasteiger_c: 1.2, color: '#fbbf24' },
  { atomic_num: 80, symbol: 'Hg', valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 6, is_transition_metal: true, atomic_weight: 200.59, exact_mass: 201.970643, gasteiger_a: 4.91, gasteiger_b: 5.8, gasteiger_c: 1.2, color: '#cbd5e1' },
  { atomic_num: 81, symbol: 'Tl', valence_electrons: 3, default_valence: 1, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 204.38, exact_mass: 204.974428, gasteiger_a: 5.4, gasteiger_b: 5.9, gasteiger_c: 1.0, color: '#94a3b8' },
  { atomic_num: 82, symbol: 'Pb', valence_electrons: 4, default_valence: 2, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 207.2, exact_mass: 207.976652, gasteiger_a: 6.3, gasteiger_b: 6.2, gasteiger_c: 0.9, color: '#94a3b8' },
  { atomic_num: 83, symbol: 'Bi', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 208.98, exact_mass: 208.980399, gasteiger_a: 7.2, gasteiger_b: 6.8, gasteiger_c: 0.9, color: '#c084fc' },
  { atomic_num: 84, symbol: 'Po', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 209.0, exact_mass: 208.98243, gasteiger_a: 8.1, gasteiger_b: 7.5, gasteiger_c: 1.0, color: '#2dd4bf' },
  { atomic_num: 85, symbol: 'At', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 210.0, exact_mass: 209.987148, gasteiger_a: 9.1, gasteiger_b: 8.1, gasteiger_c: 1.0, color: '#34d399' },
  { atomic_num: 86, symbol: 'Rn', valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 6, is_transition_metal: false, atomic_weight: 222.0, exact_mass: 222.017578, gasteiger_a: 9.0, gasteiger_b: 8.0, gasteiger_c: 1.0, color: '#a78bfa' },
  { atomic_num: 87, symbol: 'Fr', valence_electrons: 1, default_valence: 1, max_octet_electrons: 8, period: 7, is_transition_metal: false, atomic_weight: 223.0, exact_mass: 223.019736, gasteiger_a: 2.1, gasteiger_b: 3.6, gasteiger_c: 1.0, color: '#fb7185' },
  { atomic_num: 88, symbol: 'Ra', valence_electrons: 2, default_valence: 2, max_octet_electrons: 8, period: 7, is_transition_metal: false, atomic_weight: 226.0, exact_mass: 226.02541, gasteiger_a: 2.75, gasteiger_b: 4.2, gasteiger_c: 1.0, color: '#fb923c' },
  { atomic_num: 89, symbol: 'Ac', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 227.0, exact_mass: 227.027752, gasteiger_a: 3.05, gasteiger_b: 4.6, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 90, symbol: 'Th', valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 232.04, exact_mass: 232.038055, gasteiger_a: 3.25, gasteiger_b: 4.8, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 91, symbol: 'Pa', valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 231.04, exact_mass: 231.035884, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 92, symbol: 'U', valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 238.03, exact_mass: 238.050788, gasteiger_a: 3.45, gasteiger_b: 5.0, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 93, symbol: 'Np', valence_electrons: 7, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 237.0, exact_mass: 237.048173, gasteiger_a: 3.45, gasteiger_b: 5.0, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 94, symbol: 'Pu', valence_electrons: 6, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 244.0, exact_mass: 244.064204, gasteiger_a: 3.4, gasteiger_b: 5.0, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 95, symbol: 'Am', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 243.0, exact_mass: 243.061381, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 96, symbol: 'Cm', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 247.0, exact_mass: 247.070354, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 97, symbol: 'Bk', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 247.0, exact_mass: 247.070307, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 98, symbol: 'Cf', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 251.0, exact_mass: 251.079587, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 99, symbol: 'Es', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 252.0, exact_mass: 252.08298, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 100, symbol: 'Fm', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 257.0, exact_mass: 257.095105, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 101, symbol: 'Md', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 258.0, exact_mass: 258.098431, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 102, symbol: 'No', valence_electrons: 2, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 259.0, exact_mass: 259.10103, gasteiger_a: 3.3, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 103, symbol: 'Lr', valence_electrons: 3, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 266.0, exact_mass: 262.10963, gasteiger_a: 3.35, gasteiger_b: 4.9, gasteiger_c: 1.1, color: '#e879f9' },
  { atomic_num: 104, symbol: 'Rf', valence_electrons: 4, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 267.0, exact_mass: 267.12179, gasteiger_a: 3.9, gasteiger_b: 5.2, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 105, symbol: 'Db', valence_electrons: 5, default_valence: 5, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 268.0, exact_mass: 268.12567, gasteiger_a: 4.0, gasteiger_b: 5.3, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 106, symbol: 'Sg', valence_electrons: 6, default_valence: 6, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 269.0, exact_mass: 269.12863, gasteiger_a: 4.1, gasteiger_b: 5.4, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 107, symbol: 'Bh', valence_electrons: 7, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 270.0, exact_mass: 270.13336, gasteiger_a: 4.2, gasteiger_b: 5.5, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 108, symbol: 'Hs', valence_electrons: 8, default_valence: 4, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 277.0, exact_mass: 277.1519, gasteiger_a: 4.3, gasteiger_b: 5.6, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 109, symbol: 'Mt', valence_electrons: 9, default_valence: 3, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 278.0, exact_mass: 278.15631, gasteiger_a: 4.4, gasteiger_b: 5.6, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 110, symbol: 'Ds', valence_electrons: 10, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 281.0, exact_mass: 281.16451, gasteiger_a: 4.5, gasteiger_b: 5.7, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 111, symbol: 'Rg', valence_electrons: 11, default_valence: 1, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 282.0, exact_mass: 282.16912, gasteiger_a: 4.6, gasteiger_b: 5.7, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 112, symbol: 'Cn', valence_electrons: 12, default_valence: 2, max_octet_electrons: 18, period: 7, is_transition_metal: true, atomic_weight: 285.0, exact_mass: 285.17712, gasteiger_a: 4.5, gasteiger_b: 5.7, gasteiger_c: 1.15, color: '#fbbf24' },
  { atomic_num: 113, symbol: 'Nh', valence_electrons: 3, default_valence: 1, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 286.0, exact_mass: 286.18221, gasteiger_a: 5.3, gasteiger_b: 5.9, gasteiger_c: 1.0, color: '#94a3b8' },
  { atomic_num: 114, symbol: 'Fl', valence_electrons: 4, default_valence: 2, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 289.0, exact_mass: 289.19042, gasteiger_a: 6.0, gasteiger_b: 6.1, gasteiger_c: 0.95, color: '#94a3b8' },
  { atomic_num: 115, symbol: 'Mc', valence_electrons: 5, default_valence: 3, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 290.0, exact_mass: 290.19598, gasteiger_a: 6.8, gasteiger_b: 6.5, gasteiger_c: 0.95, color: '#94a3b8' },
  { atomic_num: 116, symbol: 'Lv', valence_electrons: 6, default_valence: 2, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 293.0, exact_mass: 293.20449, gasteiger_a: 7.6, gasteiger_b: 7.1, gasteiger_c: 0.95, color: '#94a3b8' },
  { atomic_num: 117, symbol: 'Ts', valence_electrons: 7, default_valence: 1, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 294.0, exact_mass: 294.21046, gasteiger_a: 8.5, gasteiger_b: 7.7, gasteiger_c: 1.0, color: '#34d399' },
  { atomic_num: 118, symbol: 'Og', valence_electrons: 8, default_valence: 0, max_octet_electrons: 12, period: 7, is_transition_metal: false, atomic_weight: 294.0, exact_mass: 294.21392, gasteiger_a: 8.6, gasteiger_b: 7.8, gasteiger_c: 1.0, color: '#a78bfa' },
];

const ZERO_PARTICLE_ELEMENT: ElementMeta = {
  atomic_num: 0,
  symbol: '',
  valence_electrons: 0,
  default_valence: 0,
  max_octet_electrons: 0,
  period: 0,
  is_transition_metal: false,
  atomic_weight: 0,
  exact_mass: 0,
  gasteiger_a: 0,
  gasteiger_b: 0,
  gasteiger_c: 0,
  color: '#64748b',
};

export function elementByNum(atomicNum: number): ElementMeta {
  if (atomicNum <= 0) return ZERO_PARTICLE_ELEMENT;
  return ELEMENTS.find((e) => e.atomic_num === atomicNum) ?? ELEMENTS.find((e) => e.atomic_num === 6)!;
}

export function elementBySymbol(symbol: string): ElementMeta | undefined {
  const s = symbol.toLowerCase();
  return ELEMENTS.find((e) => e.symbol.toLowerCase() === s);
}

function gasteigerParams(atomicNum: number, maxBondOrder: number): [number, number, number] {
  if (atomicNum === 6 && maxBondOrder === 2) return [8.79, 9.32, 1.51];
  if (atomicNum === 6 && maxBondOrder === 3) return [10.39, 9.45, 0.73];
  if (atomicNum === 7 && maxBondOrder === 2) return [12.87, 11.15, 0.85];
  if (atomicNum === 7 && maxBondOrder === 3) return [15.68, 11.7, -0.27];
  if (atomicNum === 8 && maxBondOrder === 2) return [17.07, 13.79, 0.47];
  const e = elementByNum(atomicNum);
  return [e.gasteiger_a, e.gasteiger_b, e.gasteiger_c];
}

/** 判断化学键是否为常规共价骨架键（排除虚线氢键/离子键/过渡态、配位键与断键查询键，避免干扰化合价与隐式氢推断） */
export function isCovalentStructuralBond(b: BondEdge): boolean {
  if (b.bond_style === 'Dashed' || b.bond_style === 'Dative') return false;
  if (b.query_type === 'Break') return false;
  return true;
}

/**
 * 统一立体键方向归一化：
 * 1. 实心楔形键 (Wedge)、虚线楔形键 (Dash/Hash) 与空心楔形键 (HollowWedge) 仅允许出现在单键上（双键 E/Z 仅由几何决定）；
 * 2. 确保细端 (from) 始终指向手性中心（sp3 四面体中心或高连接度骨架原子），而非端基或氢原子；
 * 3. DoubleEither 仅允许出现在双键上。
 */
export function normalizeStereoDirection(graph: ChemGraph): void {
  if (!graph.bonds.length) return;
  const atomMap = new Map<number, AtomNode>();
  for (const a of graph.atoms) atomMap.set(a.id, a);

  const degMap = new Map<number, number>();
  const maxOrderMap = new Map<number, number>();
  for (const b of graph.bonds) {
    if (!isCovalentStructuralBond(b)) continue;
    degMap.set(b.from, (degMap.get(b.from) ?? 0) + 1);
    degMap.set(b.to, (degMap.get(b.to) ?? 0) + 1);
    maxOrderMap.set(b.from, Math.max(maxOrderMap.get(b.from) ?? 0, b.order));
    maxOrderMap.set(b.to, Math.max(maxOrderMap.get(b.to) ?? 0, b.order));
  }

  const centerScore = (atomId: number): number => {
    const a = atomMap.get(atomId);
    if (!a || a.atomic_num === 1) return 0; // H 永远不能作为楔形键细端
    const deg = degMap.get(atomId) ?? 0;
    const maxOrd = maxOrderMap.get(atomId) ?? 1;
    const totalCoord = deg + Math.max(0, a.implicit_h || 0);
    let score = 0;
    if (maxOrd === 1 && totalCoord === 4 && deg >= 3) score += 6; // 典型 sp3 四面体手性中心
    else if (maxOrd === 1 && deg >= 3) score += 5; // 桥头原子 / 锥形 P/N/S
    else if (deg >= 2) score += 3;
    else if (deg === 1) score += 1; // 端基取代基（-CH3 / -OH / -Cl 等）
    // 碳/磷/硫/氮优先于卤素/氧作为手性中心
    if (a.atomic_num === 6 || a.atomic_num === 15 || a.atomic_num === 16 || a.atomic_num === 7) {
      score += 0.5;
    }
    return score;
  };

  for (const b of graph.bonds) {
    const isWedged = b.stereo === 'Wedge' || b.stereo === 'Dash' || b.stereo === 'HollowWedge';
    if (isWedged) {
      if (b.order !== 1 || !isCovalentStructuralBond(b)) {
        b.stereo = 'None';
        continue;
      }
      const sFrom = centerScore(b.from);
      const sTo = centerScore(b.to);
      if (sTo > sFrom) {
        const tmp = b.from;
        b.from = b.to;
        b.to = tmp;
      }
    } else if (b.stereo === 'DoubleEither' && b.order !== 2 && b.order !== 1.5) {
      b.stereo = 'None';
    }
  }
}

function explicitBondOrderSum(graph: ChemGraph, atomId: number): number {
  let sum = 0;
  for (const b of graph.bonds) {
    if (!isCovalentStructuralBond(b)) continue;
    if (b.from === atomId || b.to === atomId) sum += b.order;
  }
  return sum;
}

function getNeighbors(graph: ChemGraph, atomId: number): Array<[number, number]> {
  const res: Array<[number, number]> = [];
  for (const b of graph.bonds) {
    if (!isCovalentStructuralBond(b)) continue;
    if (b.from === atomId) res.push([b.to, b.order]);
    else if (b.to === atomId) res.push([b.from, b.order]);
  }
  return res;
}

export function cloneGraph(graph: ChemGraph): ChemGraph {
  return {
    id: graph.id,
    revision: graph.revision,
    atoms: graph.atoms.map((a) => ({
      ...a,
      pos_2d: [a.pos_2d[0], a.pos_2d[1]],
      pos_3d: a.pos_3d ? [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]] : null,
    })),
    bonds: graph.bonds.map((b) => ({ ...b })),
    overlays: {
      // 对缺省 overlays 宽容：部分来源（如 benchmark 的极简图）不填 overlays
      partial_charges: [...(graph.overlays?.partial_charges ?? [])],
      charge_source: graph.overlays?.charge_source ?? 'GasteigerL1',
      fukui_nucleophilic: graph.overlays?.fukui_nucleophilic
        ? [...graph.overlays.fukui_nucleophilic]
        : null,
      fukui_electrophilic: graph.overlays?.fukui_electrophilic
        ? [...graph.overlays.fukui_electrophilic]
        : null,
      hbd_atoms: [...(graph.overlays?.hbd_atoms ?? [])],
      hba_atoms: [...(graph.overlays?.hba_atoms ?? [])],
      diagnostics: (graph.overlays?.diagnostics ?? []).map((d) => ({ ...d })),
    },
    ...(graph.stereo ? { stereo: structuredClone(graph.stereo) } : {}),
    ...(graph.coordination ? { coordination: structuredClone(graph.coordination) } : {}),
    ...(graph.custom_pi_systems ? { custom_pi_systems: structuredClone(graph.custom_pi_systems) } : {}),
    ...(graph.sgroups ? { sgroups: structuredClone(graph.sgroups) } : {}),
    ...(graph.sdf_3d !== undefined ? { sdf_3d: graph.sdf_3d } : {}),
  };
}

export function isPolymerAnchorAtom(atom: AtomNode | undefined | null): boolean {
  if (!atom) return false;
  return atom.atomic_num <= 0 && Boolean(atom.r_group_label?.trimStart().startsWith('*'));
}

export function isSubatomicParticleAtom(atom: AtomNode | undefined | null): boolean {
  if (!atom) return false;
  return atom.atomic_num <= 0 && !isPolymerAnchorAtom(atom);
}

export function isPolymerGraph(graph: ChemGraph | undefined | null): boolean {
  if (!graph || !Array.isArray(graph.atoms)) return false;
  let anchors = 0;
  for (const a of graph.atoms) {
    if (isPolymerAnchorAtom(a)) {
      anchors++;
      if (anchors >= 2) return true;
    }
  }
  return false;
}

export function perceiveImplicitHAndLonePairs(graph: ChemGraph): void {
  for (const atom of graph.atoms) {
    // 核粒子/占位伪原子（atomic_num <= 0）不参与化学隐式氢与孤对电子推算
    if (atom.atomic_num <= 0) {
      atom.implicit_h = 0;
      atom.lone_pairs = 0;
      continue;
    }
    const explicitSum = explicitBondOrderSum(graph, atom.id);
    const elem = elementByNum(atom.atomic_num);

    // 显式零氢原子（如 V2000 valence=15 / 单质 [S]、[C]、[P]、[Si]、[B]、[Se]、[Te]、[As]）：
    // 严格保留 implicit_h = 0，绝不误补为 H₂S / CH₄ / PH₃
    if (atom.explicit_zero_h && explicitSum === 0) {
      atom.implicit_h = 0;
      const nb = elem.valence_electrons - atom.formal_charge - atom.radical_electrons;
      atom.lone_pairs = nb >= 2 ? Math.floor(nb / 2) : 0;
      continue;
    }

    const isMainGroupMetal = [3, 4, 11, 12, 13, 19, 20, 31, 37, 38, 49, 50, 55, 56, 81, 82, 83].includes(atom.atomic_num);
    // 复合铝氢负离子（如 [AlH4-]）保留 4 价隐式氢，不可被主族金属零氢规则清零
    if (
      elem.is_transition_metal ||
      (isMainGroupMetal && (atom.formal_charge > 0 || (explicitSum === 0 && !(atom.atomic_num === 13 && atom.formal_charge < 0))))
    ) {
      atom.implicit_h = 0;
      const nb = elem.valence_electrons - atom.formal_charge - explicitSum;
      atom.lone_pairs = nb > 0 ? Math.floor(nb / 2) : 0;
      continue;
    }

    let targetValence = elem.default_valence;
    switch (atom.atomic_num) {
      case 1:
        targetValence = 1 - Math.abs(atom.formal_charge);
        break;
      case 5:
      case 13:
        targetValence = 3 - atom.formal_charge;
        break;
      case 6:
        targetValence = 4 - Math.abs(atom.formal_charge) - atom.radical_electrons;
        break;
      case 7:
        targetValence = 3 + atom.formal_charge - atom.radical_electrons;
        break;
      case 8:
        targetValence = 2 + atom.formal_charge - atom.radical_electrons;
        break;
      case 9:
      case 17:
      case 35:
      case 53:
        targetValence = 1 + atom.formal_charge - atom.radical_electrons;
        break;
      case 15:
      case 33: {
        const base =
          atom.formal_charge > 0
            ? 4
            : atom.formal_charge < 0
              ? explicitSum > 4 ? 6 : explicitSum > 2 ? 4 : 2
              : explicitSum > 3 ? 5 : 3;
        targetValence = base - atom.radical_electrons;
        break;
      }
      case 16:
      case 34: {
        const base =
          atom.formal_charge > 0
            ? explicitSum > 3 ? 5 : 3
            : atom.formal_charge < 0
              ? explicitSum > 3 ? 5 : explicitSum > 1 ? 3 : 1
              : explicitSum > 4 ? 6 : explicitSum > 2 ? 4 : 2;
        targetValence = base - atom.radical_electrons;
        break;
      }
      case 50: {
        // Sn(II) 低价态卤化物/氧化物（如 SnCl2, SnO, SnCl3-）具有立体化学活性 5s² 孤对，不补 H；
        // 有机锡（如 Me3Sn-）仍保留四价补 H（Me3SnH）。
        if (atom.formal_charge < 0) {
          targetValence = Math.max(0, 4 + atom.formal_charge);
        } else if (explicitSum === 2) {
          const nbAtoms = getNeighbors(graph, atom.id)
            .map(([nid]) => graph.atoms.find((a) => a.id === nid))
            .filter((a): a is AtomNode => Boolean(a));
          const allElectronegative =
            nbAtoms.length > 0 &&
            nbAtoms.every((a) => [8, 9, 16, 17, 35, 53].includes(a.atomic_num));
          targetValence = allElectronegative ? 2 : 4;
        } else {
          targetValence = 4;
        }
        break;
      }
      case 82:
        targetValence = atom.formal_charge < 0 ? Math.max(0, 4 + atom.formal_charge) : explicitSum > 2 ? 4 : 2;
        break;
      case 83:
        targetValence = explicitSum > 3 ? 5 : 3 + atom.formal_charge;
        break;
      default:
        targetValence = elem.default_valence;
    }

    const impH = Math.max(0, targetValence - explicitSum);
    atom.implicit_h = impH;
    const totalBonds = explicitSum + impH;
    const nonBonding =
      elem.valence_electrons - atom.formal_charge - totalBonds - atom.radical_electrons;
    atom.lone_pairs = nonBonding >= 2 ? Math.floor(nonBonding / 2) : 0;
  }
}

export function runValenceDiagnostics(graph: ChemGraph): ValenceDiag[] {
  const diags: ValenceDiag[] = [];

  for (const atom of graph.atoms) {
    // 核粒子/占位伪原子（atomic_num <= 0）不参与化学价态/八隅体诊断
    if (atom.atomic_num <= 0) continue;
    const elem = elementByNum(atom.atomic_num);
    const explicitSum = explicitBondOrderSum(graph, atom.id);
    const totalBonds = explicitSum + atom.implicit_h;
    const valenceShellE = totalBonds * 2 + atom.lone_pairs * 2 + atom.radical_electrons;

    if (elem.is_transition_metal) {
      const coordNum = getNeighbors(graph, atom.id).length;
      const dElectrons = elem.valence_electrons - atom.formal_charge;
      // 中性原子法/共价计电子：共价键配体贡献 = 键级之和，配位键 (Dative) 配体贡献 2e，杜绝高价氧合配合物(MnO4-/CrO4^2-)与[Fe(CN)6]4-双倍计电子误报
      let ligandE = 0;
      for (const b of graph.bonds) {
        if (b.from === atom.id || b.to === atom.id) {
          ligandE += b.bond_style === 'Dative' ? 2 : b.order;
        }
      }
      const total18e = dElectrons + ligandE;
      if (total18e > 18) {
        diags.push({
          atom_id: atom.id,
          severity: 'Warning',
          message: `${elem.symbol} 配合物参考价电子 ${total18e}e（配位数 ${coordNum}，超过 18 电子规则）`,
        });
      }
      continue;
    }

    if (elem.period <= 2 && valenceShellE > elem.max_octet_electrons) {
      diags.push({
        atom_id: atom.id,
        severity: 'Error',
        message: `${elem.symbol}#${atom.id} 超出八隅体限制（当前价层 ${valenceShellE} 电子，上限 ${elem.max_octet_electrons}）`,
      });
    } else if (elem.period >= 3) {
      // 按主族最大合理扩壳价层电子判定超价告警（卤素 Cl/Br/I 支持七价如 IF₇/IO₄⁻；稀有气体支持 XeF₆/[XeF₈]²⁻）
      const maxHyperValenceE =
        atom.atomic_num === 17 || atom.atomic_num === 35 || atom.atomic_num === 53
          ? 14
          : atom.atomic_num === 36 || atom.atomic_num === 54 || atom.atomic_num === 86
            ? atom.formal_charge <= -2
              ? 18
              : 16
            : 12;
      if (valenceShellE > maxHyperValenceE) {
        diags.push({
          atom_id: atom.id,
          severity: 'Warning',
          message: `${elem.symbol}#${atom.id} 超价态提示（当前价层 ${valenceShellE} 电子）`,
        });
      }
    }
  }

  return diags;
}

export function detectHbdHba(graph: ChemGraph): { hbd: number[]; hba: number[] } {
  const hbd: number[] = [];
  const hba: number[] = [];
  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  for (const atom of graph.atoms) {
    if (atom.atomic_num !== 7 && atom.atomic_num !== 8 && atom.atomic_num !== 9) continue;
    const nbs = getNeighbors(graph, atom.id);
    const isNeutralRadicalN = (atom.radical_electrons ?? 0) > 0 && atom.atomic_num === 7 && atom.formal_charge === 0;
    const hasExpH = nbs.some(([nid]) => atomById.get(nid)?.atomic_num === 1);
    const nhCount = (atom.implicit_h ?? 0) + (hasExpH ? 1 : 0);
    // 排除孤对参与共轭的吡咯型 NH 与酰胺/磺酰胺 N（仅作 HBD，不作 HBA）
    const isConjN = atom.atomic_num === 7 && (
      (nhCount > 0 && nbs.filter(([nid]) => { const nb = atomById.get(nid); return nb && nb.atomic_num === 6 && (Boolean(nb.is_aromatic) || getNeighbors(graph, nb.id).some(([, bo]) => bo >= 1.5)); }).length >= 2) ||
      nbs.some(([nid, bo]) => { const nb = atomById.get(nid); return bo === 1 && nb && (nb.atomic_num === 6 || nb.atomic_num === 16) && getNeighbors(graph, nb.id).some(([on, obo]) => obo >= 2 && atomById.get(on)?.atomic_num === 8); })
    );
    if (atom.lone_pairs > 0 && atom.formal_charge <= 0 && !isNeutralRadicalN && !isConjN) hba.push(atom.id);
    if ((atom.atomic_num === 7 || atom.atomic_num === 8) && nhCount > 0) hbd.push(atom.id);
  }
  return { hbd, hba };
}

export function computeGasteigerCharges(graph: ChemGraph): number[] {
  const nExplicit = graph.atoms.length;
  if (nExplicit === 0) return [];

  const atomicNums: number[] = [];
  const maxOrders: number[] = [];
  const charges: number[] = [];
  const adj: number[][] = [];
  const idToIdx = new Map<number, number>();

  graph.atoms.forEach((atom, idx) => {
    idToIdx.set(atom.id, idx);
    const maxOrd = getNeighbors(graph, atom.id).reduce((m, [, o]) => Math.max(m, o), 1);
    atomicNums.push(atom.atomic_num);
    maxOrders.push(maxOrd);
    charges.push(atom.formal_charge);
    adj.push([]);
  });

  for (const bond of graph.bonds) {
    const u = idToIdx.get(bond.from);
    const v = idToIdx.get(bond.to);
    if (u !== undefined && v !== undefined) {
      adj[u].push(v);
      adj[v].push(u);
    }
  }

  graph.atoms.forEach((atom, idx) => {
    for (let k = 0; k < atom.implicit_h; k++) {
      const hIdx = atomicNums.length;
      atomicNums.push(1);
      maxOrders.push(1);
      charges.push(0);
      adj.push([idx]);
      adj[idx].push(hIdx);
    }
  });

  const nTotal = atomicNums.length;
  const params = Array.from({ length: nTotal }, (_, i) =>
    gasteigerParams(atomicNums[i], maxOrders[i])
  );

  let damp = 1.0;
  for (let iter = 0; iter < 6; iter++) {
    damp *= 0.5;
    const chi = params.map(([a, b, c], i) => {
      const q = charges[i];
      return a + b * q + c * q * q;
    });

    const delta = new Array<number>(nTotal).fill(0);
    for (let i = 0; i < nTotal; i++) {
      for (const j of adj[i]) {
        if (j <= i) continue;
        const diff = chi[j] - chi[i];
        const denom =
          diff > 0
            ? atomicNums[i] === 1
              ? 20.02
              : Math.max(1.0, params[i][0] + params[i][1] + params[i][2])
            : atomicNums[j] === 1
              ? 20.02
              : Math.max(1.0, params[j][0] + params[j][1] + params[j][2]);
        const dq = (diff / denom) * damp;
        delta[i] += dq;
        delta[j] -= dq;
      }
    }

    for (let i = 0; i < nTotal; i++) {
      charges[i] += delta[i];
    }
  }

  return charges.slice(0, nExplicit).map((q) => Math.round(q * 1000) / 1000);
}

export function computeSummary(graph: ChemGraph): GraphSummary {
  const materialized = materializeSuperatomsForCompute(graph);
  const counts = new Map<string, number>();
  let exactMass = 0;
  let molWeight = 0;
  let heavyAtoms = 0;
  let netCharge = 0;
  const hInfo = elementByNum(1);

  for (const atom of materialized.atoms) {
    if (isPolymerAnchorAtom(atom)) continue;
    if (atom.atomic_num <= 0) {
      const pLabel =
        (atom.r_group_label || atom.superatom_label || '').trim() ||
        (atom.formal_charge < 0 ? 'e⁻' : atom.formal_charge > 0 ? 'e⁺' : 'n');
      counts.set(pLabel, (counts.get(pLabel) ?? 0) + 1);
      const pMass =
        pLabel === 'n'
          ? 1.008665
          : pLabel === 'p' || pLabel === 'p⁺'
            ? 1.007276
            : pLabel === 'e⁻' || pLabel === 'β⁻' || pLabel === 'e⁺' || pLabel === 'β⁺'
              ? 0.000549
              : 0;
      exactMass += pMass;
      molWeight += pMass;
      netCharge += atom.formal_charge;
      continue;
    }
    const info = elementByNum(atom.atomic_num);
    counts.set(info.symbol, (counts.get(info.symbol) ?? 0) + 1);
    const hasIso = atom.isotope != null && atom.isotope > 0;
    const isoMass = hasIso ? getNuclideMassU(atom.atomic_num, atom.isotope!) : null;
    exactMass += isoMass ?? info.exact_mass;
    molWeight += isoMass ?? info.atomic_weight;
    if (atom.atomic_num !== 1) heavyAtoms++;
    netCharge += atom.formal_charge;

    if (atom.implicit_h > 0) {
      counts.set('H', (counts.get('H') ?? 0) + atom.implicit_h);
      exactMass += hInfo.exact_mass * atom.implicit_h;
      molWeight += hInfo.atomic_weight * atom.implicit_h;
    }
  }

  const parts: string[] = [];
  const pushSym = (sym: string, cnt: number) => {
    parts.push(cnt > 1 ? `${sym}${cnt}` : sym);
  };

  if (counts.has('C')) {
    pushSym('C', counts.get('C')!);
    if (counts.has('H')) pushSym('H', counts.get('H')!);
    [...counts.keys()]
      .filter((k) => k !== 'C' && k !== 'H')
      .sort()
      .forEach((k) => pushSym(k, counts.get(k)!));
  } else {
    [...counts.keys()].sort().forEach((k) => pushSym(k, counts.get(k)!));
  }

  const { hbd, hba } = detectHbdHba(graph);

  return {
    formula: parts.join(''),
    exact_mass: Math.round(exactMass * 10000) / 10000,
    mol_weight: Math.round(molWeight * 100) / 100,
    hbd_count: hbd.length,
    hba_count: hba.length,
    heavy_atoms: heavyAtoms,
    net_charge: netCharge,
  };
}

/**
 * 在严格保留既有 implicit_h、formal_charge 与 radical_electrons 的前提下，
 * 按价电子守恒重新同步全图非过渡金属原子的孤对电子数（消除质子转移/图重写后红圈八隅体误报）。
 */
export function recomputeLonePairsPreservingH(graph: ChemGraph): void {
  for (const atom of graph.atoms) {
    if (atom.atomic_num <= 0) {
      atom.lone_pairs = 0;
      continue;
    }
    const elem = elementByNum(atom.atomic_num);
    if (elem.is_transition_metal) continue;
    const explicitSum = explicitBondOrderSum(graph, atom.id);
    const totalBonds = explicitSum + Math.max(0, atom.implicit_h || 0);
    const nonBonding = elem.valence_electrons - atom.formal_charge - totalBonds - (atom.radical_electrons || 0);
    atom.lone_pairs = nonBonding > 0 ? Math.floor(nonBonding / 2) : 0;
  }
}

export function analyzeGraphLocal(
  input: ChemGraph,
  perceiveH: boolean
): AnalyzeGraphResponse {
  const graph = cloneGraph(input);
  // TS→Rust 单一事实源迁移：对常规化学图优先委托纯 Rust chem-core WASM 同步计算 L1 感知、孤对电子、HBD/HBA 与价态诊断，
  // 并无损回填至原图（保留 TS 专有可视化字段如 is_aromatic/bond_style/sdf_3d）；仅在 WASM 未初始化或含超原子/核粒子时走 TS 兜底。
  const hasTsOnlySpecialAtoms = graph.atoms.some(
    (a) => a.atomic_num <= 0 || Boolean(a.superatom_label) || (a.isotope != null && a.isotope > 0)
  );
  if (!hasTsOnlySpecialAtoms) {
    // 传给 Rust 内核前过滤掉非共价虚线/氢键，确保非共价相互作用不消耗原子共价价态
    const covalentOnlyGraph: ChemGraph =
      graph.bonds.some((b) => !isCovalentStructuralBond(b))
        ? { ...graph, bonds: graph.bonds.filter((b) => isCovalentStructuralBond(b)) }
        : graph;
    const wasmRes = analyzeGraphWasmSync(covalentOnlyGraph, perceiveH);
    if (wasmRes && wasmRes.graph.atoms.length === graph.atoms.length) {
      const fajansConverted = graph.bonds.length === 0 && wasmRes.graph.bonds.length > 0;
      for (let i = 0; i < graph.atoms.length; i++) {
        graph.atoms[i].implicit_h = wasmRes.graph.atoms[i].implicit_h;
        graph.atoms[i].lone_pairs = wasmRes.graph.atoms[i].lone_pairs;
        if (fajansConverted) {
          graph.atoms[i].formal_charge = wasmRes.graph.atoms[i].formal_charge;
          graph.atoms[i].radical_electrons = wasmRes.graph.atoms[i].radical_electrons;
          graph.atoms[i].pos_2d = [...wasmRes.graph.atoms[i].pos_2d];
        }
      }
      if (fajansConverted) {
        graph.bonds = wasmRes.graph.bonds.map((b) => ({ ...b }));
      }
      normalizeStereoDirection(graph);
      graph.overlays = wasmRes.graph.overlays;
      return { graph, summary: wasmRes.summary };
    }
  }

  if (perceiveH) {
    perceiveImplicitHAndLonePairs(graph);
  } else {
    recomputeLonePairsPreservingH(graph);
  }
  normalizeStereoDirection(graph);
  const partial_charges = computeGasteigerCharges(graph);
  const { hbd, hba } = detectHbdHba(graph);
  const diagnostics = runValenceDiagnostics(graph);

  graph.overlays = {
    partial_charges,
    charge_source: 'GasteigerL1',
    fukui_nucleophilic: null,
    fukui_electrophilic: null,
    hbd_atoms: hbd,
    hba_atoms: hba,
    diagnostics,
  };

  const summary = computeSummary(graph);
  return { graph, summary };
}

/**
 * 与 crates/chem-core/src/be_matrix.rs 100% 数学同构的 BE 矩阵弯箭头求解器
 */
export function applyCurvedArrowsLocal(
  reactant: ChemGraph,
  arrows: CurvedArrowOp[]
): MechanismResult {
  if (arrows.length === 0) {
    throw new Error('弯箭头列表为空，无法推演');
  }

  const n = reactant.atoms.length;
  const idToIdx = new Map<number, number>();
  reactant.atoms.forEach((a, idx) => idToIdx.set(a.id, idx));

  const bondMap = new Map<number, [number, number, number]>();
  for (const b of reactant.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) {
      throw new Error(`找不到化学键端点原子`);
    }
    bondMap.set(b.id, [u, v, b.order]);
  }

  const be: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  reactant.atoms.forEach((atom, i) => {
    be[i][i] = atom.lone_pairs * 2 + atom.radical_electrons;
  });
  for (const b of reactant.bonds) {
    const [u, v, order] = bondMap.get(b.id)!;
    const eCnt = order * 2;
    be[u][v] += eCnt;
    be[v][u] += eCnt;
  }

  const deltaBe: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const deltaOwnedHalfE = new Array<number>(n).fill(0);
  let totalElectronsMoved = 0;

  for (const arrow of arrows) {
    if (arrow.electrons !== 1 && arrow.electrons !== 2) {
      throw new Error(`无效的电子数 ${arrow.electrons}`);
    }
    const e = arrow.electrons;
    totalElectronsMoved += e;

    if ('LonePair' in arrow.source) {
      const i = idToIdx.get(arrow.source.LonePair);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.source.LonePair}`);
      deltaBe[i][i] -= e;
      deltaOwnedHalfE[i] -= e * 2;
    } else if ('Radical' in arrow.source) {
      const i = idToIdx.get(arrow.source.Radical);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.source.Radical}`);
      deltaBe[i][i] -= e;
      deltaOwnedHalfE[i] -= e * 2;
    } else {
      const bm = bondMap.get(arrow.source.Bond);
      if (!bm) throw new Error(`找不到化学键 ID: ${arrow.source.Bond}`);
      const [u, v] = bm;
      deltaBe[u][v] -= e;
      deltaBe[v][u] -= e;
      deltaOwnedHalfE[u] -= e;
      deltaOwnedHalfE[v] -= e;
    }

    if ('Atom' in arrow.target) {
      const i = idToIdx.get(arrow.target.Atom);
      if (i === undefined) throw new Error(`找不到原子 ID: ${arrow.target.Atom}`);
      deltaBe[i][i] += e;
      deltaOwnedHalfE[i] += e * 2;
    } else {
      const [aId, bId] = arrow.target.NewBond;
      const u = idToIdx.get(aId);
      const v = idToIdx.get(bId);
      if (u === undefined || v === undefined) throw new Error(`找不到目标成键原子`);
      deltaBe[u][v] += e;
      deltaBe[v][u] += e;
      deltaOwnedHalfE[u] += e;
      deltaOwnedHalfE[v] += e;
    }
  }

  const finalBe: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    const diag = be[i][i] + deltaBe[i][i];
    if (diag < 0) {
      throw new Error(
        `源原子 ${reactant.atoms[i].id} 非成键电子不足（需要 ${-deltaBe[i][i]}e，当前仅有 ${be[i][i]}e）`
      );
    }
    finalBe[i][i] = diag;

    for (let j = i + 1; j < n; j++) {
      const off = be[i][j] + deltaBe[i][j];
      if (off < 0) {
        throw new Error(`源化学键成键电子不足，无法移出 ${-deltaBe[i][j]}e`);
      }
      if (off % 2 !== 0) {
        throw new Error(
          `原子 ${reactant.atoms[i].id} 与 ${reactant.atoms[j].id} 之间残留奇数成键电子（${off}e），鱼钩箭头须成对结算`
        );
      }
      finalBe[i][j] = off;
      finalBe[j][i] = off;
    }
  }

  const product = cloneGraph(reactant);
  product.revision += 1;
  product.bonds = [];

  let nextBondId = reactant.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;
  let bondsBroken = 0;
  let bondsFormed = 0;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const oldE = be[i][j];
      const newE = finalBe[i][j];
      if (oldE > 0 && newE === 0) bondsBroken++;
      else if (oldE === 0 && newE > 0) bondsFormed++;

      if (newE > 0) {
        const aId = reactant.atoms[i].id;
        const bId = reactant.atoms[j].id;
        const existing = reactant.bonds.find(
          (b) => (b.from === aId && b.to === bId) || (b.from === bId && b.to === aId)
        );
        const edge: BondEdge = {
          id: existing ? existing.id : nextBondId++,
          from: aId,
          to: bId,
          order: newE / 2,
          stereo: existing ? existing.stereo : 'None',
        };
        product.bonds.push(edge);
      }
    }
  }

  product.atoms.forEach((atom: AtomNode, i: number) => {
    const nonBonding = finalBe[i][i];
    atom.lone_pairs = Math.floor(nonBonding / 2);
    atom.radical_electrons = nonBonding % 2;

    const deltaFc = -(deltaOwnedHalfE[i] / 2);
    atom.formal_charge = reactant.atoms[i].formal_charge + deltaFc;

    const elem = elementByNum(atom.atomic_num);
    if (!elem.is_transition_metal) {
      const explicitSum = explicitBondOrderSum(product, atom.id);
      const totalBonds = explicitSum + atom.implicit_h;
      atom.formal_charge = elem.valence_electrons - nonBonding - totalBonds;
    }
  });

  const analyzed = analyzeGraphLocal(product, false);
  const octetErr = analyzed.graph.overlays.diagnostics.find((d) => d.severity === 'Error');
  if (octetErr) {
    throw new Error(`电子推演结果违反第二周期八隅体规则：${octetErr.message}`);
  }

  return {
    product: analyzed.graph,
    summary: analyzed.summary,
    total_electrons_moved: totalElectronsMoved,
    bonds_broken: bondsBroken,
    bonds_formed: bondsFormed,
  };
}
