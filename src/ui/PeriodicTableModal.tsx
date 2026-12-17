import React, { useEffect, useMemo, useState } from 'react';
import { Check, Grid3X3, Search, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useImeSearchQuery } from './useImeSearchQuery';
import { resolveTheme } from '../theme/themes';

interface ElementCell {
  z: number;
  sym: string;
  zh: string;
  mass: number;
  en: number | null;
  group: number; // 1..18
  period: number; // 1..7 (8=La, 9=Ac for layout rows)
  cat: 'nonmetal' | 'noble' | 'alkali' | 'alkaline' | 'metalloid' | 'halogen' | 'transition' | 'post' | 'lanth' | 'act';
  config: string;
}

const ELEMENTS_DATA: ElementCell[] = [
  { z: 1, sym: 'H', zh: '氢', mass: 1.008, en: 2.20, group: 1, period: 1, cat: 'nonmetal', config: '1s¹' },
  { z: 2, sym: 'He', zh: '氦', mass: 4.003, en: null, group: 18, period: 1, cat: 'noble', config: '1s²' },
  { z: 3, sym: 'Li', zh: '锂', mass: 6.94, en: 0.98, group: 1, period: 2, cat: 'alkali', config: '[He] 2s¹' },
  { z: 4, sym: 'Be', zh: '铍', mass: 9.012, en: 1.57, group: 2, period: 2, cat: 'alkaline', config: '[He] 2s²' },
  { z: 5, sym: 'B', zh: '硼', mass: 10.81, en: 2.04, group: 13, period: 2, cat: 'metalloid', config: '[He] 2s²2p¹' },
  { z: 6, sym: 'C', zh: '碳', mass: 12.011, en: 2.55, group: 14, period: 2, cat: 'nonmetal', config: '[He] 2s²2p²' },
  { z: 7, sym: 'N', zh: '氮', mass: 14.007, en: 3.04, group: 15, period: 2, cat: 'nonmetal', config: '[He] 2s²2p³' },
  { z: 8, sym: 'O', zh: '氧', mass: 15.999, en: 3.44, group: 16, period: 2, cat: 'nonmetal', config: '[He] 2s²2p⁴' },
  { z: 9, sym: 'F', zh: '氟', mass: 18.998, en: 3.98, group: 17, period: 2, cat: 'halogen', config: '[He] 2s²2p⁵' },
  { z: 10, sym: 'Ne', zh: '氖', mass: 20.18, en: null, group: 18, period: 2, cat: 'noble', config: '[He] 2s²2p⁶' },
  { z: 11, sym: 'Na', zh: '钠', mass: 22.99, en: 0.93, group: 1, period: 3, cat: 'alkali', config: '[Ne] 3s¹' },
  { z: 12, sym: 'Mg', zh: '镁', mass: 24.305, en: 1.31, group: 2, period: 3, cat: 'alkaline', config: '[Ne] 3s²' },
  { z: 13, sym: 'Al', zh: '铝', mass: 26.982, en: 1.61, group: 13, period: 3, cat: 'post', config: '[Ne] 3s²3p¹' },
  { z: 14, sym: 'Si', zh: '硅', mass: 28.085, en: 1.90, group: 14, period: 3, cat: 'metalloid', config: '[Ne] 3s²3p²' },
  { z: 15, sym: 'P', zh: '磷', mass: 30.974, en: 2.19, group: 15, period: 3, cat: 'nonmetal', config: '[Ne] 3s²3p³' },
  { z: 16, sym: 'S', zh: '硫', mass: 32.06, en: 2.58, group: 16, period: 3, cat: 'nonmetal', config: '[Ne] 3s²3p⁴' },
  { z: 17, sym: 'Cl', zh: '氯', mass: 35.45, en: 3.16, group: 17, period: 3, cat: 'halogen', config: '[Ne] 3s²3p⁵' },
  { z: 18, sym: 'Ar', zh: '氩', mass: 39.948, en: null, group: 18, period: 3, cat: 'noble', config: '[Ne] 3s²3p⁶' },
  { z: 19, sym: 'K', zh: '钾', mass: 39.098, en: 0.82, group: 1, period: 4, cat: 'alkali', config: '[Ar] 4s¹' },
  { z: 20, sym: 'Ca', zh: '钙', mass: 40.078, en: 1.00, group: 2, period: 4, cat: 'alkaline', config: '[Ar] 4s²' },
  { z: 21, sym: 'Sc', zh: '钪', mass: 44.956, en: 1.36, group: 3, period: 4, cat: 'transition', config: '[Ar] 3d¹4s²' },
  { z: 22, sym: 'Ti', zh: '钛', mass: 47.867, en: 1.54, group: 4, period: 4, cat: 'transition', config: '[Ar] 3d²4s²' },
  { z: 23, sym: 'V', zh: '钒', mass: 50.942, en: 1.63, group: 5, period: 4, cat: 'transition', config: '[Ar] 3d³4s²' },
  { z: 24, sym: 'Cr', zh: '铬', mass: 51.996, en: 1.66, group: 6, period: 4, cat: 'transition', config: '[Ar] 3d⁵4s¹' },
  { z: 25, sym: 'Mn', zh: '锰', mass: 54.938, en: 1.55, group: 7, period: 4, cat: 'transition', config: '[Ar] 3d⁵4s²' },
  { z: 26, sym: 'Fe', zh: '铁', mass: 55.845, en: 1.83, group: 8, period: 4, cat: 'transition', config: '[Ar] 3d⁶4s²' },
  { z: 27, sym: 'Co', zh: '钴', mass: 58.933, en: 1.88, group: 9, period: 4, cat: 'transition', config: '[Ar] 3d⁷4s²' },
  { z: 28, sym: 'Ni', zh: '镍', mass: 58.693, en: 1.91, group: 10, period: 4, cat: 'transition', config: '[Ar] 3d⁸4s²' },
  { z: 29, sym: 'Cu', zh: '铜', mass: 63.546, en: 1.90, group: 11, period: 4, cat: 'transition', config: '[Ar] 3d¹⁰4s¹' },
  { z: 30, sym: 'Zn', zh: '锌', mass: 65.38, en: 1.65, group: 12, period: 4, cat: 'transition', config: '[Ar] 3d¹⁰4s²' },
  { z: 31, sym: 'Ga', zh: '镓', mass: 69.723, en: 1.81, group: 13, period: 4, cat: 'post', config: '[Ar] 3d¹⁰4s²4p¹' },
  { z: 32, sym: 'Ge', zh: '锗', mass: 72.63, en: 2.01, group: 14, period: 4, cat: 'metalloid', config: '[Ar] 3d¹⁰4s²4p²' },
  { z: 33, sym: 'As', zh: '砷', mass: 74.922, en: 2.18, group: 15, period: 4, cat: 'metalloid', config: '[Ar] 3d¹⁰4s²4p³' },
  { z: 34, sym: 'Se', zh: '硒', mass: 78.971, en: 2.55, group: 16, period: 4, cat: 'nonmetal', config: '[Ar] 3d¹⁰4s²4p⁴' },
  { z: 35, sym: 'Br', zh: '溴', mass: 79.904, en: 2.96, group: 17, period: 4, cat: 'halogen', config: '[Ar] 3d¹⁰4s²4p⁵' },
  { z: 36, sym: 'Kr', zh: '氪', mass: 83.798, en: 3.00, group: 18, period: 4, cat: 'noble', config: '[Ar] 3d¹⁰4s²4p⁶' },
  { z: 37, sym: 'Rb', zh: '铷', mass: 85.468, en: 0.82, group: 1, period: 5, cat: 'alkali', config: '[Kr] 5s¹' },
  { z: 38, sym: 'Sr', zh: '锶', mass: 87.62, en: 0.95, group: 2, period: 5, cat: 'alkaline', config: '[Kr] 5s²' },
  { z: 39, sym: 'Y', zh: '钇', mass: 88.906, en: 1.22, group: 3, period: 5, cat: 'transition', config: '[Kr] 4d¹5s²' },
  { z: 40, sym: 'Zr', zh: '锆', mass: 91.224, en: 1.33, group: 4, period: 5, cat: 'transition', config: '[Kr] 4d²5s²' },
  { z: 41, sym: 'Nb', zh: '铌', mass: 92.906, en: 1.60, group: 5, period: 5, cat: 'transition', config: '[Kr] 4d⁴5s¹' },
  { z: 42, sym: 'Mo', zh: '钼', mass: 95.95, en: 2.16, group: 6, period: 5, cat: 'transition', config: '[Kr] 4d⁵5s¹' },
  { z: 43, sym: 'Tc', zh: '锝', mass: 98.0, en: 1.90, group: 7, period: 5, cat: 'transition', config: '[Kr] 4d⁵5s²' },
  { z: 44, sym: 'Ru', zh: '钌', mass: 101.07, en: 2.20, group: 8, period: 5, cat: 'transition', config: '[Kr] 4d⁷5s¹' },
  { z: 45, sym: 'Rh', zh: '铑', mass: 102.91, en: 2.28, group: 9, period: 5, cat: 'transition', config: '[Kr] 4d⁸5s¹' },
  { z: 46, sym: 'Pd', zh: '钯', mass: 106.42, en: 2.20, group: 10, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰' },
  { z: 47, sym: 'Ag', zh: '银', mass: 107.87, en: 1.93, group: 11, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰5s¹' },
  { z: 48, sym: 'Cd', zh: '镉', mass: 112.41, en: 1.69, group: 12, period: 5, cat: 'transition', config: '[Kr] 4d¹⁰5s²' },
  { z: 49, sym: 'In', zh: '铟', mass: 114.82, en: 1.78, group: 13, period: 5, cat: 'post', config: '[Kr] 4d¹⁰5s²5p¹' },
  { z: 50, sym: 'Sn', zh: '锡', mass: 118.71, en: 1.96, group: 14, period: 5, cat: 'post', config: '[Kr] 4d¹⁰5s²5p²' },
  { z: 51, sym: 'Sb', zh: '锑', mass: 121.76, en: 2.05, group: 15, period: 5, cat: 'metalloid', config: '[Kr] 4d¹⁰5s²5p³' },
  { z: 52, sym: 'Te', zh: '碲', mass: 127.6, en: 2.10, group: 16, period: 5, cat: 'metalloid', config: '[Kr] 4d¹⁰5s²5p⁴' },
  { z: 53, sym: 'I', zh: '碘', mass: 126.904, en: 2.66, group: 17, period: 5, cat: 'halogen', config: '[Kr] 4d¹⁰5s²5p⁵' },
  { z: 54, sym: 'Xe', zh: '氙', mass: 131.29, en: 2.60, group: 18, period: 5, cat: 'noble', config: '[Kr] 4d¹⁰5s²5p⁶' },
  { z: 55, sym: 'Cs', zh: '铯', mass: 132.91, en: 0.79, group: 1, period: 6, cat: 'alkali', config: '[Xe] 6s¹' },
  { z: 56, sym: 'Ba', zh: '钡', mass: 137.33, en: 0.89, group: 2, period: 6, cat: 'alkaline', config: '[Xe] 6s²' },
  { z: 57, sym: 'La', zh: '镧', mass: 138.91, en: 1.10, group: 4, period: 8, cat: 'lanth', config: '[Xe] 5d¹6s²' },
  { z: 58, sym: 'Ce', zh: '铈', mass: 140.12, en: 1.12, group: 5, period: 8, cat: 'lanth', config: '[Xe] 4f¹5d¹6s²' },
  { z: 59, sym: 'Pr', zh: '镨', mass: 140.91, en: 1.13, group: 6, period: 8, cat: 'lanth', config: '[Xe] 4f³6s²' },
  { z: 60, sym: 'Nd', zh: '钕', mass: 144.24, en: 1.14, group: 7, period: 8, cat: 'lanth', config: '[Xe] 4f⁴6s²' },
  { z: 61, sym: 'Pm', zh: '钷', mass: 145.0, en: 1.13, group: 8, period: 8, cat: 'lanth', config: '[Xe] 4f⁵6s²' },
  { z: 62, sym: 'Sm', zh: '钐', mass: 150.36, en: 1.17, group: 9, period: 8, cat: 'lanth', config: '[Xe] 4f⁶6s²' },
  { z: 63, sym: 'Eu', zh: '铕', mass: 151.96, en: 1.20, group: 10, period: 8, cat: 'lanth', config: '[Xe] 4f⁷6s²' },
  { z: 64, sym: 'Gd', zh: '钆', mass: 157.25, en: 1.20, group: 11, period: 8, cat: 'lanth', config: '[Xe] 4f⁷5d¹6s²' },
  { z: 65, sym: 'Tb', zh: '铽', mass: 158.93, en: 1.20, group: 12, period: 8, cat: 'lanth', config: '[Xe] 4f⁹6s²' },
  { z: 66, sym: 'Dy', zh: '镝', mass: 162.5, en: 1.22, group: 13, period: 8, cat: 'lanth', config: '[Xe] 4f¹⁰6s²' },
  { z: 67, sym: 'Ho', zh: '钬', mass: 164.93, en: 1.23, group: 14, period: 8, cat: 'lanth', config: '[Xe] 4f¹¹6s²' },
  { z: 68, sym: 'Er', zh: '铒', mass: 167.26, en: 1.24, group: 15, period: 8, cat: 'lanth', config: '[Xe] 4f¹²6s²' },
  { z: 69, sym: 'Tm', zh: '铥', mass: 168.93, en: 1.25, group: 16, period: 8, cat: 'lanth', config: '[Xe] 4f¹³6s²' },
  { z: 70, sym: 'Yb', zh: '镱', mass: 173.05, en: 1.10, group: 17, period: 8, cat: 'lanth', config: '[Xe] 4f¹⁴6s²' },
  { z: 71, sym: 'Lu', zh: '镥', mass: 174.97, en: 1.27, group: 18, period: 8, cat: 'lanth', config: '[Xe] 4f¹⁴5d¹6s²' },
  { z: 72, sym: 'Hf', zh: '铪', mass: 178.49, en: 1.30, group: 4, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d²6s²' },
  { z: 73, sym: 'Ta', zh: '钽', mass: 180.95, en: 1.50, group: 5, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d³6s²' },
  { z: 74, sym: 'W', zh: '钨', mass: 183.84, en: 2.36, group: 6, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁴6s²' },
  { z: 75, sym: 'Re', zh: '铼', mass: 186.21, en: 1.90, group: 7, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁵6s²' },
  { z: 76, sym: 'Os', zh: '锇', mass: 190.23, en: 2.20, group: 8, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁶6s²' },
  { z: 77, sym: 'Ir', zh: '铱', mass: 192.22, en: 2.20, group: 9, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁷6s²' },
  { z: 78, sym: 'Pt', zh: '铂', mass: 195.084, en: 2.28, group: 10, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d⁹6s¹' },
  { z: 79, sym: 'Au', zh: '金', mass: 196.967, en: 2.54, group: 11, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d¹⁰6s¹' },
  { z: 80, sym: 'Hg', zh: '汞', mass: 200.59, en: 2.00, group: 12, period: 6, cat: 'transition', config: '[Xe] 4f¹⁴5d¹⁰6s²' },
  { z: 81, sym: 'Tl', zh: '铊', mass: 204.38, en: 1.62, group: 13, period: 6, cat: 'post', config: '[Xe] 4f¹⁴5d¹⁰6s²6p¹' },
  { z: 82, sym: 'Pb', zh: '铅', mass: 207.2, en: 2.33, group: 14, period: 6, cat: 'post', config: '[Xe] 4f¹⁴5d¹⁰6s²6p²' },
  { z: 83, sym: 'Bi', zh: '铋', mass: 208.98, en: 2.02, group: 15, period: 6, cat: 'post', config: '[Xe] 4f¹⁴5d¹⁰6s²6p³' },
  { z: 84, sym: 'Po', zh: '钋', mass: 209.0, en: 2.00, group: 16, period: 6, cat: 'metalloid', config: '[Xe] 4f¹⁴5d¹⁰6s²6p⁴' },
  { z: 85, sym: 'At', zh: '砹', mass: 210.0, en: 2.20, group: 17, period: 6, cat: 'halogen', config: '[Xe] 4f¹⁴5d¹⁰6s²6p⁵' },
  { z: 86, sym: 'Rn', zh: '氡', mass: 222.0, en: null, group: 18, period: 6, cat: 'noble', config: '[Xe] 4f¹⁴5d¹⁰6s²6p⁶' },
  { z: 87, sym: 'Fr', zh: '钫', mass: 223.0, en: 0.70, group: 1, period: 7, cat: 'alkali', config: '[Rn] 7s¹' },
  { z: 88, sym: 'Ra', zh: '镭', mass: 226.0, en: 0.90, group: 2, period: 7, cat: 'alkaline', config: '[Rn] 7s²' },
  { z: 89, sym: 'Ac', zh: '锕', mass: 227.0, en: 1.10, group: 4, period: 9, cat: 'act', config: '[Rn] 6d¹7s²' },
  { z: 90, sym: 'Th', zh: '钍', mass: 232.04, en: 1.30, group: 5, period: 9, cat: 'act', config: '[Rn] 6d²7s²' },
  { z: 91, sym: 'Pa', zh: '镤', mass: 231.04, en: 1.50, group: 6, period: 9, cat: 'act', config: '[Rn] 5f²6d¹7s²' },
  { z: 92, sym: 'U', zh: '铀', mass: 238.03, en: 1.38, group: 7, period: 9, cat: 'act', config: '[Rn] 5f³6d¹7s²' },
  { z: 93, sym: 'Np', zh: '镎', mass: 237.0, en: 1.36, group: 8, period: 9, cat: 'act', config: '[Rn] 5f⁴6d¹7s²' },
  { z: 94, sym: 'Pu', zh: '钚', mass: 244.0, en: 1.28, group: 9, period: 9, cat: 'act', config: '[Rn] 5f⁶7s²' },
  { z: 95, sym: 'Am', zh: '镅', mass: 243.0, en: 1.30, group: 10, period: 9, cat: 'act', config: '[Rn] 5f⁷7s²' },
  { z: 96, sym: 'Cm', zh: '锔', mass: 247.0, en: 1.30, group: 11, period: 9, cat: 'act', config: '[Rn] 5f⁷6d¹7s²' },
  { z: 97, sym: 'Bk', zh: '锫', mass: 247.0, en: 1.30, group: 12, period: 9, cat: 'act', config: '[Rn] 5f⁹7s²' },
  { z: 98, sym: 'Cf', zh: '锎', mass: 251.0, en: 1.30, group: 13, period: 9, cat: 'act', config: '[Rn] 5f¹⁰7s²' },
  { z: 99, sym: 'Es', zh: '锿', mass: 252.0, en: 1.30, group: 14, period: 9, cat: 'act', config: '[Rn] 5f¹¹7s²' },
  { z: 100, sym: 'Fm', zh: '镄', mass: 257.0, en: 1.30, group: 15, period: 9, cat: 'act', config: '[Rn] 5f¹²7s²' },
  { z: 101, sym: 'Md', zh: '钔', mass: 258.0, en: 1.30, group: 16, period: 9, cat: 'act', config: '[Rn] 5f¹³7s²' },
  { z: 102, sym: 'No', zh: '锘', mass: 259.0, en: 1.30, group: 17, period: 9, cat: 'act', config: '[Rn] 5f¹⁴7s²' },
  { z: 103, sym: 'Lr', zh: '铹', mass: 266.0, en: 1.30, group: 18, period: 9, cat: 'act', config: '[Rn] 5f¹⁴7s²7p¹' },
  { z: 104, sym: 'Rf', zh: '𬬻', mass: 267.0, en: null, group: 4, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d²7s²' },
  { z: 105, sym: 'Db', zh: '𬭊', mass: 268.0, en: null, group: 5, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d³7s²' },
  { z: 106, sym: 'Sg', zh: '𬭳', mass: 269.0, en: null, group: 6, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁴7s²' },
  { z: 107, sym: 'Bh', zh: '𬭛', mass: 270.0, en: null, group: 7, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁵7s²' },
  { z: 108, sym: 'Hs', zh: '𬭶', mass: 277.0, en: null, group: 8, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁶7s²' },
  { z: 109, sym: 'Mt', zh: '鿏', mass: 278.0, en: null, group: 9, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁷7s²' },
  { z: 110, sym: 'Ds', zh: '𫟼', mass: 281.0, en: null, group: 10, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁸7s²' },
  { z: 111, sym: 'Rg', zh: '𬬭', mass: 282.0, en: null, group: 11, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d⁹7s²' },
  { z: 112, sym: 'Cn', zh: '鿔', mass: 285.0, en: null, group: 12, period: 7, cat: 'transition', config: '[Rn] 5f¹⁴6d¹⁰7s²' },
  { z: 113, sym: 'Nh', zh: '鿭', mass: 286.0, en: null, group: 13, period: 7, cat: 'post', config: '[Rn] 5f¹⁴6d¹⁰7s²7p¹' },
  { z: 114, sym: 'Fl', zh: '𫓧', mass: 289.0, en: null, group: 14, period: 7, cat: 'post', config: '[Rn] 5f¹⁴6d¹⁰7s²7p²' },
  { z: 115, sym: 'Mc', zh: '镆', mass: 290.0, en: null, group: 15, period: 7, cat: 'post', config: '[Rn] 5f¹⁴6d¹⁰7s²7p³' },
  { z: 116, sym: 'Lv', zh: '𫟷', mass: 293.0, en: null, group: 16, period: 7, cat: 'post', config: '[Rn] 5f¹⁴6d¹⁰7s²7p⁴' },
  { z: 117, sym: 'Ts', zh: '鿬', mass: 294.0, en: null, group: 17, period: 7, cat: 'halogen', config: '[Rn] 5f¹⁴6d¹⁰7s²7p⁵' },
  { z: 118, sym: 'Og', zh: '鿫', mass: 294.0, en: null, group: 18, period: 7, cat: 'noble', config: '[Rn] 5f¹⁴6d¹⁰7s²7p⁶' },
];

interface CatPalette {
  bg: string;
  border: string;
  text: string;
}

// 明确分离浅色电纸书/高对比模式与暗夜模式色板，避免浅色主题下深字压深底（WCAG AAA 高对比）
const CAT_PALETTE_LIGHT: Record<ElementCell['cat'], CatPalette> = {
  nonmetal: { bg: '#e0f2fe', border: '#0284c7', text: '#0c4a6e' },
  noble: { bg: '#ede9fe', border: '#7c3aed', text: '#4c1d95' },
  alkali: { bg: '#ffe4e6', border: '#e11d48', text: '#881337' },
  alkaline: { bg: '#ffedd5', border: '#ea580c', text: '#7c2d12' },
  metalloid: { bg: '#ccfbf1', border: '#0d9488', text: '#134e4a' },
  halogen: { bg: '#d1fae5', border: '#059669', text: '#064e3b' },
  transition: { bg: '#fef3c7', border: '#d97706', text: '#78350f' },
  post: { bg: '#e2e8f0', border: '#475569', text: '#0f172a' },
  lanth: { bg: '#e0e7ff', border: '#4f46e5', text: '#312e81' },
  act: { bg: '#fae8ff', border: '#c026d3', text: '#701a75' },
};

const CAT_PALETTE_DARK: Record<ElementCell['cat'], CatPalette> = {
  nonmetal: { bg: 'rgba(12, 74, 110, 0.72)', border: '#38bdf8', text: '#e0f2fe' },
  noble: { bg: 'rgba(76, 29, 149, 0.72)', border: '#a78bfa', text: '#ede9fe' },
  alkali: { bg: 'rgba(136, 19, 55, 0.72)', border: '#fb7185', text: '#ffe4e6' },
  alkaline: { bg: 'rgba(124, 45, 18, 0.72)', border: '#fb923c', text: '#ffedd5' },
  metalloid: { bg: 'rgba(19, 78, 74, 0.72)', border: '#2dd4bf', text: '#ccfbf1' },
  halogen: { bg: 'rgba(6, 78, 59, 0.72)', border: '#34d399', text: '#d1fae5' },
  transition: { bg: 'rgba(120, 53, 15, 0.72)', border: '#fbbf24', text: '#fef3c7' },
  post: { bg: 'rgba(51, 65, 85, 0.85)', border: '#94a3b8', text: '#f1f5f9' },
  lanth: { bg: 'rgba(49, 46, 129, 0.72)', border: '#818cf8', text: '#e0e7ff' },
  act: { bg: 'rgba(112, 26, 117, 0.72)', border: '#e879f9', text: '#fae8ff' },
};

export const PeriodicTableModal: React.FC = () => {
  const showPeriodicModal = useWorkspaceStore((s) => s.showPeriodicModal);
  const setShowPeriodicModal = useWorkspaceStore((s) => s.setShowPeriodicModal);
  const activeElement = useWorkspaceStore((s) => s.activeElement);
  const setActiveElement = useWorkspaceStore((s) => s.setActiveElement);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const themeId = useWorkspaceStore((s) => s.themeId);
  const customColors = useWorkspaceStore((s) => s.customColors);
  const isDark = resolveTheme(themeId, customColors).isDark;
  const paletteMap = isDark ? CAT_PALETTE_DARK : CAT_PALETTE_LIGHT;

  const { query, inputProps: searchInputProps } = useImeSearchQuery('');
  const [selected, setSelected] = useState<ElementCell>(ELEMENTS_DATA[5]); // Default Carbon

  useEffect(() => {
    if (!showPeriodicModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowPeriodicModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPeriodicModal, setShowPeriodicModal]);

  const matchedSet = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      ELEMENTS_DATA.filter(
        (e) =>
          e.sym.toLowerCase().includes(q) ||
          e.zh.includes(q) ||
          String(e.z) === q
      ).map((e) => e.z)
    );
  }, [query]);

  if (!showPeriodicModal) return null;

  return (
    <div
      data-modal-overlay="true"
      data-layer="modal"
      role="dialog"
      aria-modal="true"
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setShowPeriodicModal(false);
      }}
    >
      <div className="w-full max-w-6xl max-h-[92vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              完整 118 元素交互式周期表（点击选中并一键切换为 2D 绘图原子）
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                {...searchInputProps}
                placeholder="搜索符号/中文/序数"
                className="cb-search-input pl-7 pr-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-slate-100 w-40 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowPeriodicModal(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Selected Element Detail Card */}
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-lg border flex flex-col items-center justify-center"
                style={{
                  backgroundColor: paletteMap[selected.cat].bg,
                  borderColor: paletteMap[selected.cat].border,
                  color: paletteMap[selected.cat].text,
                }}
              >
                <span className="text-[calc(0.5625rem*var(--cb-text-scale))] font-mono leading-none">{selected.z}</span>
                <span className="text-lg font-bold leading-tight">{selected.sym}</span>
              </div>
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-slate-100">
                  {selected.zh} ({selected.sym}) · 原子序数 Z = {selected.z}
                </div>
                <div className="text-slate-400 font-mono text-[calc(0.6875rem*var(--cb-text-scale))]">
                  相对原子质量 {selected.mass} · Pauling 电负性 {selected.en ?? '—'} · 电子排布 {selected.config}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveElement(selected.z);
                if (activeTool === 'erase') setActiveTool('bond');
                setShowPeriodicModal(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cb-btn-primary text-xs font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {activeElement === selected.z ? '当前已选用该元素' : `设为 2D 绘图元素 (${selected.sym})`}
            </button>
          </div>

          {/* 18-Column Standard IUPAC Grid (Periods 1–7 + Lanthanides & Actinides) */}
          <div className="overflow-x-auto pb-2">
            <div
              className="grid gap-1 min-w-[820px]"
              style={{
                gridTemplateColumns: 'repeat(18, minmax(0, 1fr))',
                gridTemplateRows: 'repeat(7, auto) 10px repeat(2, auto)',
              }}
            >
              {/* 57-71 / 89-103 占位提示格 */}
              <div
                style={{
                  gridColumn: 3,
                  gridRow: 6,
                  backgroundColor: paletteMap.lanth.bg,
                  borderColor: paletteMap.lanth.border,
                  color: paletteMap.lanth.text,
                }}
                className="p-1 rounded border border-dashed flex flex-col items-center justify-center text-center select-none"
              >
                <div className="text-[calc(0.5rem*var(--cb-text-scale))] font-mono leading-none">57–71</div>
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold mt-0.5">镧系</div>
              </div>
              <div
                style={{
                  gridColumn: 3,
                  gridRow: 7,
                  backgroundColor: paletteMap.act.bg,
                  borderColor: paletteMap.act.border,
                  color: paletteMap.act.text,
                }}
                className="p-1 rounded border border-dashed flex flex-col items-center justify-center text-center select-none"
              >
                <div className="text-[calc(0.5rem*var(--cb-text-scale))] font-mono leading-none">89–103</div>
                <div className="text-[calc(0.625rem*var(--cb-text-scale))] font-semibold mt-0.5">锕系</div>
              </div>
              <div
                style={{ gridColumn: '1 / span 3', gridRow: 9, color: paletteMap.lanth.text }}
                className="flex items-center justify-end pr-2 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold select-none"
              >
                镧系 (La–Lu) →
              </div>
              <div
                style={{ gridColumn: '1 / span 3', gridRow: 10, color: paletteMap.act.text }}
                className="flex items-center justify-end pr-2 text-[calc(0.625rem*var(--cb-text-scale))] font-semibold select-none"
              >
                锕系 (Ac–Lr) →
              </div>

              {ELEMENTS_DATA.map((el) => {
                const dimmed = matchedSet !== null && !matchedSet.has(el.z);
                const isSel = selected.z === el.z;
                const gridRow = el.period >= 8 ? el.period + 1 : el.period;
                const pal = paletteMap[el.cat];
                return (
                  <button
                    key={el.z}
                    type="button"
                    onClick={() => setSelected(el)}
                    style={{
                      gridColumn: el.group,
                      gridRow,
                      backgroundColor: pal.bg,
                      borderColor: pal.border,
                      color: pal.text,
                    }}
                    className={`p-1 rounded border text-center transition-all ${
                      dimmed ? 'opacity-20' : 'opacity-100'
                    } ${isSel ? (isDark ? 'ring-2 ring-white scale-105 z-10' : 'ring-2 ring-slate-900 scale-105 z-10') : 'hover:scale-105'}`}
                  >
                    <div className="text-[calc(0.5rem*var(--cb-text-scale))] font-mono opacity-85 leading-none">{el.z}</div>
                    <div className="text-xs font-bold leading-tight">{el.sym}</div>
                    <div className="text-[calc(0.5625rem*var(--cb-text-scale))] opacity-90 leading-none">{el.zh}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 分类图例 */}
          <div className="flex flex-wrap items-center gap-2 text-[calc(0.625rem*var(--cb-text-scale))] pt-1 border-t border-slate-800/80">
            {(
              [
                ['alkali', '碱金属'],
                ['alkaline', '碱土金属'],
                ['transition', '过渡金属'],
                ['post', '贫金属'],
                ['metalloid', '类金属'],
                ['nonmetal', '非金属'],
                ['halogen', '卤素'],
                ['noble', '稀有气体'],
                ['lanth', '镧系'],
                ['act', '锕系'],
              ] as const
            ).map(([cat, label]) => (
              <span
                key={cat}
                className="px-2 py-0.5 rounded border font-medium"
                style={{
                  backgroundColor: paletteMap[cat].bg,
                  borderColor: paletteMap[cat].border,
                  color: paletteMap[cat].text,
                }}
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
