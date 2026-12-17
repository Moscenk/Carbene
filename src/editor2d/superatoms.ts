import type { ChemGraph } from '../kernel/types';

export interface SuperatomFragSpec {
  label: string;
  aliases: string[];
  nameZh: string;
  /** 相对连接点 (0, 0) 的局部坐标（单位：像素，键长 ~46px），atoms[0] 为连接点 */
  atoms: Array<{ z: number; dx: number; dy: number; formal_charge?: number; implicit_h?: number }>;
  bonds: Array<{ fromIdx: number; toIdx: number; order: number }>;
}

const L = 46;

export const SUPERATOM_LIBRARY: SuperatomFragSpec[] = [
  {
    label: 'Me',
    aliases: ['me', 'ch3'],
    nameZh: '甲基',
    atoms: [{ z: 6, dx: 0, dy: 0, implicit_h: 3 }],
    bonds: [],
  },
  {
    label: 'Et',
    aliases: ['et', 'ch2ch3', 'c2h5'],
    nameZh: '乙基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 2 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
    ],
    bonds: [{ fromIdx: 0, toIdx: 1, order: 1 }],
  },
  {
    label: 'iPr',
    aliases: ['ipr', 'i-pr', 'ch(ch3)2'],
    nameZh: '异丙基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 0.86, dy: -L * 0.5, implicit_h: 3 },
      { z: 6, dx: L * 0.86, dy: L * 0.5, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'tBu',
    aliases: ['tbu', 't-bu', 'c(ch3)3'],
    nameZh: '叔丁基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
      { z: 6, dx: 0, dy: -L, implicit_h: 3 },
      { z: 6, dx: 0, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 0, toIdx: 3, order: 1 },
    ],
  },
  {
    label: 'Ph',
    aliases: ['ph', 'c6h5', 'phenyl', '苯'],
    nameZh: '苯基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 0.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 1.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 1.732, dy: L, implicit_h: 1 },
      { z: 6, dx: L * 0.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: 0, dy: L, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 1, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 2 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 4, toIdx: 5, order: 2 },
      { fromIdx: 5, toIdx: 0, order: 1 },
    ],
  },
  {
    label: 'Bn',
    aliases: ['bn', 'ch2ph', 'benzyl'],
    nameZh: '苄基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 2 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: L, implicit_h: 1 },
      { z: 6, dx: L * 1.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: L, dy: L, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 2 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 2 },
      { fromIdx: 4, toIdx: 5, order: 1 },
      { fromIdx: 5, toIdx: 6, order: 2 },
      { fromIdx: 6, toIdx: 1, order: 1 },
    ],
  },
  {
    label: 'Ac',
    aliases: ['ac', 'coch3', 'acetyl'],
    nameZh: '乙酰基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.5, dy: -L * 0.866, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'Boc',
    aliases: ['boc', 't-boc', 'co2tbu'],
    nameZh: '叔丁氧羰基 (Boc)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 3, dy: 0, implicit_h: 3 },
      { z: 6, dx: L * 2, dy: -L, implicit_h: 3 },
      { z: 6, dx: L * 2, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 3, toIdx: 5, order: 1 },
      { fromIdx: 3, toIdx: 6, order: 1 },
    ],
  },
  {
    label: 'COOH',
    aliases: ['cooh', 'co2h'],
    nameZh: '羧基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.5, dy: -L * 0.866, implicit_h: 0 },
      { z: 8, dx: L, dy: 0, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'CO2Me',
    aliases: ['co2me', 'coome'],
    nameZh: '甲氧羰基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.5, dy: -L * 0.866, implicit_h: 0 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
    ],
  },
  {
    label: 'CO2Et',
    aliases: ['co2et', 'cooet'],
    nameZh: '乙氧羰基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.5, dy: -L * 0.866, implicit_h: 0 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 2 },
      { z: 6, dx: L * 2.86, dy: -L * 0.5, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
    ],
  },
  {
    label: 'CHO',
    aliases: ['cho', 'formyl'],
    nameZh: '醛基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 1 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
    ],
    bonds: [{ fromIdx: 0, toIdx: 1, order: 2 }],
  },
  {
    label: 'CN',
    aliases: ['cn', 'cyano'],
    nameZh: '氰基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 7, dx: L, dy: 0, implicit_h: 0 },
    ],
    bonds: [{ fromIdx: 0, toIdx: 1, order: 3 }],
  },
  {
    label: 'NO2',
    aliases: ['no2', 'nitro'],
    nameZh: '硝基',
    atoms: [
      { z: 7, dx: 0, dy: 0, formal_charge: 1, implicit_h: 0 },
      { z: 8, dx: L * 0.866, dy: -L * 0.5, formal_charge: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.866, dy: L * 0.5, formal_charge: -1, implicit_h: 0 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'CF3',
    aliases: ['cf3'],
    nameZh: '三氟甲基',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 9, dx: L, dy: 0, implicit_h: 0 },
      { z: 9, dx: 0, dy: -L, implicit_h: 0 },
      { z: 9, dx: 0, dy: L, implicit_h: 0 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 0, toIdx: 3, order: 1 },
    ],
  },
  {
    label: 'OMe',
    aliases: ['ome', 'och3', 'meo'],
    nameZh: '甲氧基',
    atoms: [
      { z: 8, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
    ],
    bonds: [{ fromIdx: 0, toIdx: 1, order: 1 }],
  },
  {
    label: 'OTf',
    aliases: ['otf', 'oso2cf3'],
    nameZh: '三氟甲磺酰氧基 (OTf)',
    atoms: [
      { z: 8, dx: 0, dy: 0, implicit_h: 0 },
      { z: 16, dx: L, dy: 0, implicit_h: 0 },
      { z: 8, dx: L, dy: -L, implicit_h: 0 },
      { z: 8, dx: L, dy: L, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 0 },
      { z: 9, dx: L * 3, dy: 0, implicit_h: 0 },
      { z: 9, dx: L * 2, dy: -L, implicit_h: 0 },
      { z: 9, dx: L * 2, dy: L, implicit_h: 0 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 2 },
      { fromIdx: 1, toIdx: 3, order: 2 },
      { fromIdx: 1, toIdx: 4, order: 1 },
      { fromIdx: 4, toIdx: 5, order: 1 },
      { fromIdx: 4, toIdx: 6, order: 1 },
      { fromIdx: 4, toIdx: 7, order: 1 },
    ],
  },
  {
    label: 'Ts',
    aliases: ['ts', 'tosyl'],
    nameZh: '对甲苯磺酰基 (Ts)',
    atoms: [
      { z: 16, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 8, dx: 0, dy: L, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: L, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: L, dy: L, implicit_h: 1 },
      { z: 6, dx: L * 3.6, dy: L * 1.5, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 2 },
      { fromIdx: 0, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 2 },
      { fromIdx: 4, toIdx: 5, order: 1 },
      { fromIdx: 5, toIdx: 6, order: 2 },
      { fromIdx: 6, toIdx: 7, order: 1 },
      { fromIdx: 7, toIdx: 8, order: 2 },
      { fromIdx: 8, toIdx: 3, order: 1 },
      { fromIdx: 6, toIdx: 9, order: 1 },
    ],
  },
  {
    label: 'TMS',
    aliases: ['tms', 'sime3'],
    nameZh: '三甲基硅基 (TMS)',
    atoms: [
      { z: 14, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
      { z: 6, dx: 0, dy: -L, implicit_h: 3 },
      { z: 6, dx: 0, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 0, toIdx: 3, order: 1 },
    ],
  },
  {
    label: 'B(OH)2',
    aliases: ['b(oh)2', 'boh2'],
    nameZh: '硼酸基',
    atoms: [
      { z: 5, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 8, dx: L * 0.866, dy: L * 0.5, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'NH2',
    aliases: ['nh2'],
    nameZh: '氨基',
    atoms: [{ z: 7, dx: 0, dy: 0, implicit_h: 2 }],
    bonds: [],
  },
  {
    label: 'NMe2',
    aliases: ['nme2', 'n(ch3)2'],
    nameZh: '二甲氨基',
    atoms: [
      { z: 7, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 0.866, dy: -L * 0.5, implicit_h: 3 },
      { z: 6, dx: L * 0.866, dy: L * 0.5, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'Cbz',
    aliases: ['cbz', 'z', 'co2bn', 'benzyloxycarbonyl'],
    nameZh: '苄氧羰基 (Cbz)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 2 },
      { z: 6, dx: L * 3, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 3.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 4.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 4.732, dy: L, implicit_h: 1 },
      { z: 6, dx: L * 3.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: L * 3, dy: L, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 4, toIdx: 5, order: 2 },
      { fromIdx: 5, toIdx: 6, order: 1 },
      { fromIdx: 6, toIdx: 7, order: 2 },
      { fromIdx: 7, toIdx: 8, order: 1 },
      { fromIdx: 8, toIdx: 9, order: 2 },
      { fromIdx: 9, toIdx: 4, order: 1 },
    ],
  },
  {
    label: 'Bz',
    aliases: ['bz', 'coph', 'benzoyl'],
    nameZh: '苯甲酰基 (Bz)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: L, implicit_h: 1 },
      { z: 6, dx: L * 1.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: L, dy: L, implicit_h: 1 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 2 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 4, toIdx: 5, order: 2 },
      { fromIdx: 5, toIdx: 6, order: 1 },
      { fromIdx: 6, toIdx: 7, order: 2 },
      { fromIdx: 7, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'Piv',
    aliases: ['piv', 'cotbu', 'pivaloyl'],
    nameZh: '新戊酰基 (Piv)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 3 },
      { z: 6, dx: L, dy: -L, implicit_h: 3 },
      { z: 6, dx: L, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 2, toIdx: 4, order: 1 },
      { fromIdx: 2, toIdx: 5, order: 1 },
    ],
  },
  {
    label: 'PMB',
    aliases: ['pmb', 'mpm', 'ch2c6h4ome'],
    nameZh: '对甲氧基苄基 (PMB)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 2 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: -L * 0.5, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: 0, implicit_h: 1 },
      { z: 6, dx: L * 2.732, dy: L, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: L * 1.5, implicit_h: 1 },
      { z: 6, dx: L, dy: L, implicit_h: 1 },
      { z: 8, dx: L * 3.6, dy: L * 1.5, implicit_h: 0 },
      { z: 6, dx: L * 4.46, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 2 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 2 },
      { fromIdx: 4, toIdx: 5, order: 1 },
      { fromIdx: 5, toIdx: 6, order: 2 },
      { fromIdx: 6, toIdx: 1, order: 1 },
      { fromIdx: 4, toIdx: 7, order: 1 },
      { fromIdx: 7, toIdx: 8, order: 1 },
    ],
  },
  {
    label: 'MOM',
    aliases: ['mom', 'ch2ome'],
    nameZh: '甲氧基甲基 (MOM)',
    atoms: [
      { z: 6, dx: 0, dy: 0, implicit_h: 2 },
      { z: 8, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 1 },
    ],
  },
  {
    label: 'TBS',
    aliases: ['tbs', 'tbdms', 'sime2tbu'],
    nameZh: '叔丁基二甲基硅基 (TBS)',
    atoms: [
      { z: 14, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: 0, dy: -L, implicit_h: 3 },
      { z: 6, dx: 0, dy: L, implicit_h: 3 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 3 },
      { z: 6, dx: L, dy: -L, implicit_h: 3 },
      { z: 6, dx: L, dy: L, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 0, toIdx: 2, order: 1 },
      { fromIdx: 0, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 3, toIdx: 5, order: 1 },
      { fromIdx: 3, toIdx: 6, order: 1 },
    ],
  },
  {
    label: 'Ms',
    aliases: ['ms', 'mesyl', 'so2me'],
    nameZh: '甲磺酰基 (Ms)',
    atoms: [
      { z: 16, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 8, dx: 0, dy: L, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 2 },
      { fromIdx: 0, toIdx: 3, order: 1 },
    ],
  },
  {
    label: 'Tf',
    aliases: ['tf', 'triflyl', 'so2cf3'],
    nameZh: '三氟甲磺酰基 (Tf)',
    atoms: [
      { z: 16, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: 0, dy: -L, implicit_h: 0 },
      { z: 8, dx: 0, dy: L, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 9, dx: L * 2, dy: 0, implicit_h: 0 },
      { z: 9, dx: L, dy: -L, implicit_h: 0 },
      { z: 9, dx: L, dy: L, implicit_h: 0 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 2 },
      { fromIdx: 0, toIdx: 2, order: 2 },
      { fromIdx: 0, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 3, toIdx: 5, order: 1 },
      { fromIdx: 3, toIdx: 6, order: 1 },
    ],
  },
  {
    label: 'Bpin',
    aliases: ['bpin', 'pinb'],
    nameZh: '频哪醇硼酸酯基 (Bpin)',
    atoms: [
      { z: 5, dx: 0, dy: 0, implicit_h: 0 },
      { z: 8, dx: L * 0.866, dy: -L * 0.5, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: -L * 0.5, implicit_h: 0 },
      { z: 6, dx: L * 1.866, dy: L * 0.5, implicit_h: 0 },
      { z: 8, dx: L * 0.866, dy: L * 0.5, implicit_h: 0 },
      { z: 6, dx: L * 2.5, dy: -L * 1.2, implicit_h: 3 },
      { z: 6, dx: L * 2.7, dy: -L * 0.2, implicit_h: 3 },
      { z: 6, dx: L * 2.5, dy: L * 1.2, implicit_h: 3 },
      { z: 6, dx: L * 2.7, dy: L * 0.2, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 1 },
      { fromIdx: 2, toIdx: 3, order: 1 },
      { fromIdx: 3, toIdx: 4, order: 1 },
      { fromIdx: 4, toIdx: 0, order: 1 },
      { fromIdx: 2, toIdx: 5, order: 1 },
      { fromIdx: 2, toIdx: 6, order: 1 },
      { fromIdx: 3, toIdx: 7, order: 1 },
      { fromIdx: 3, toIdx: 8, order: 1 },
    ],
  },
  {
    label: 'OAc',
    aliases: ['oac', 'ococh3'],
    nameZh: '乙酰氧基 (OAc)',
    atoms: [
      { z: 8, dx: 0, dy: 0, implicit_h: 0 },
      { z: 6, dx: L, dy: 0, implicit_h: 0 },
      { z: 8, dx: L, dy: -L, implicit_h: 0 },
      { z: 6, dx: L * 2, dy: 0, implicit_h: 3 },
    ],
    bonds: [
      { fromIdx: 0, toIdx: 1, order: 1 },
      { fromIdx: 1, toIdx: 2, order: 2 },
      { fromIdx: 1, toIdx: 3, order: 1 },
    ],
  },
];

export function findSuperatomSpec(input: string): SuperatomFragSpec | null {
  const norm = input.trim().toLowerCase();
  if (!norm) return null;
  return (
    SUPERATOM_LIBRARY.find(
      (s) => s.label.toLowerCase() === norm || s.aliases.includes(norm)
    ) ?? null
  );
}

/**
 * 在指定原子上原位展开化学超原子缩写（如把悬停端基原子替换为 Boc / Ph / OTf / CO2Me 完整原子图），
 * 自动沿远离现有邻接键的方向旋转展开，避免重叠。
 */
export function expandSuperatomOnGraph(
  draft: ChemGraph,
  targetAtomId: number,
  abbrevOrSpec: string | SuperatomFragSpec
): boolean {
  const spec = typeof abbrevOrSpec === 'string' ? findSuperatomSpec(abbrevOrSpec) : abbrevOrSpec;
  if (!spec) return false;

  const anchor = draft.atoms.find((a) => a.id === targetAtomId);
  if (!anchor) return false;

  // 计算向外延伸角度（远离现有邻居）
  const neighborIds = draft.bonds
    .filter((b) => b.from === targetAtomId || b.to === targetAtomId)
    .map((b) => (b.from === targetAtomId ? b.to : b.from));
  let angle = 0;
  if (neighborIds.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const nid of neighborIds) {
      const nb = draft.atoms.find((a) => a.id === nid);
      if (nb) {
        sx += nb.pos_2d[0] - anchor.pos_2d[0];
        sy += nb.pos_2d[1] - anchor.pos_2d[1];
      }
    }
    angle = Math.atan2(-sy, -sx);
  }
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  // 更新锚点原子为 spec.atoms[0]
  const rootSpec = spec.atoms[0];
  anchor.atomic_num = rootSpec.z;
  anchor.formal_charge = rootSpec.formal_charge ?? 0;
  anchor.implicit_h = rootSpec.implicit_h ?? 0;
  anchor.superatom_label = undefined;
  anchor.r_group_label = undefined;

  let nextAtomId = draft.atoms.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  let nextBondId = draft.bonds.reduce((m, b) => Math.max(m, b.id), 0) + 1;

  const idxToAtomId: number[] = [anchor.id];
  for (let i = 1; i < spec.atoms.length; i++) {
    const sp = spec.atoms[i];
    const rx = sp.dx * cosA - sp.dy * sinA;
    const ry = sp.dx * sinA + sp.dy * cosA;
    const id = nextAtomId++;
    idxToAtomId.push(id);
    draft.atoms.push({
      id,
      atomic_num: sp.z,
      formal_charge: sp.formal_charge ?? 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: sp.implicit_h ?? 0,
      pos_2d: [
        Math.round((anchor.pos_2d[0] + rx) * 10) / 10,
        Math.round((anchor.pos_2d[1] + ry) * 10) / 10,
      ],
      pos_3d: null,
    });
  }

  for (const b of spec.bonds) {
    draft.bonds.push({
      id: nextBondId++,
      from: idxToAtomId[b.fromIdx],
      to: idxToAtomId[b.toIdx],
      order: b.order,
      stereo: 'None',
    });
  }

  draft.revision += 1;
  return true;
}

/**
 * 将原子标记为折叠态化学超原子缩写（或 R-group，如 R1/R2）
 */
export function setAtomFoldedSuperatom(
  draft: ChemGraph,
  targetAtomId: number,
  label: string
): boolean {
  const atom = draft.atoms.find((a) => a.id === targetAtomId);
  if (!atom) return false;
  const trimmed = label.trim();
  if (!trimmed) {
    atom.superatom_label = undefined;
    atom.r_group_label = undefined;
    return true;
  }
  if (/^R\d*$/i.test(trimmed)) {
    atom.r_group_label = trimmed.toUpperCase();
    atom.superatom_label = undefined;
    atom.atomic_num = 6;
    atom.implicit_h = 0;
  } else {
    const spec = findSuperatomSpec(trimmed);
    atom.superatom_label = spec ? spec.label : trimmed;
    atom.r_group_label = undefined;
    if (spec) {
      atom.atomic_num = spec.atoms[0].z;
      atom.formal_charge = spec.atoms[0].formal_charge ?? 0;
    }
  }
  draft.revision += 1;
  return true;
}

/**
 * 计算层解耦：将图中所有处于「折叠态」的化学超原子缩写（如 Boc、Ph、OTf、CO2Me 等）
 * 无损物化为完整展开的原子/键拓扑图供分子量、分子式、精确质量、计量比、pKa、逆合成等引擎计算，
 * 而画布与编辑器本身仍保持折叠显示，互不干扰。
 */
export function materializeSuperatomsForCompute(graph: ChemGraph): ChemGraph {
  const foldedTargets = graph.atoms.filter(
    (a) => Boolean(a.superatom_label) && Boolean(findSuperatomSpec(a.superatom_label!))
  );
  if (foldedTargets.length === 0) return graph;

  const cloned: ChemGraph = {
    id: graph.id,
    revision: graph.revision,
    atoms: graph.atoms.map((a) => ({
      ...a,
      pos_2d: [a.pos_2d[0], a.pos_2d[1]],
      pos_3d: a.pos_3d ? [a.pos_3d[0], a.pos_3d[1], a.pos_3d[2]] : null,
      enhanced_stereo: a.enhanced_stereo ? { ...a.enhanced_stereo } : undefined,
    })),
    bonds: graph.bonds.map((b) => ({ ...b })),
    overlays: {
      partial_charges: [...graph.overlays.partial_charges],
      charge_source: graph.overlays.charge_source,
      fukui_nucleophilic: graph.overlays.fukui_nucleophilic
        ? [...graph.overlays.fukui_nucleophilic]
        : null,
      fukui_electrophilic: graph.overlays.fukui_electrophilic
        ? [...graph.overlays.fukui_electrophilic]
        : null,
      hbd_atoms: [...graph.overlays.hbd_atoms],
      hba_atoms: [...graph.overlays.hba_atoms],
      diagnostics: graph.overlays.diagnostics.map((d) => ({ ...d })),
    },
  };

  for (const target of foldedTargets) {
    if (target.superatom_label) {
      expandSuperatomOnGraph(cloned, target.id, target.superatom_label);
    }
  }
  return cloned;
}
