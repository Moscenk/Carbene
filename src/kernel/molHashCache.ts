/**
 * Deterministic 1-hop Weisfeiler–Lehman topology hash & bounded LRU cache.
 * Eliminates redundant L1/π/physchem recomputations across multi-card canvases
 * without colliding on constitutional isomers.
 */
import type { ChemGraph } from './types';

export function computeMolWlHash(graph: ChemGraph): string {
  const n = graph.atoms.length;
  if (n === 0) return 'empty';
  const idToIdx = new Map<number, number>();
  for (let i = 0; i < n; i++) idToIdx.set(graph.atoms[i].id, i);
  const adj: Array<Array<{ to: number; ord: number }>> = Array.from({ length: n }, () => []);
  for (const b of graph.bonds) {
    const u = idToIdx.get(b.from);
    const v = idToIdx.get(b.to);
    if (u === undefined || v === undefined) continue;
    adj[u].push({ to: v, ord: b.order });
    adj[v].push({ to: u, ord: b.order });
  }
  let labels = graph.atoms.map((a, i) => {
    const rg = a.r_group_label ? `:${a.r_group_label}` : '';
    const iso = a.isotope ? `@${a.isotope}` : '';
    return `${a.atomic_num}${a.formal_charge >= 0 ? `+${a.formal_charge}` : a.formal_charge}h${a.implicit_h}r${a.radical_electrons}d${adj[i].length}${rg}${iso}`;
  });
  for (let round = 0; round < 2; round++) {
    const next = new Array<string>(n);
    for (let i = 0; i < n; i++) {
      const nbrs = adj[i].map((e) => `${e.ord}-${labels[e.to]}`).sort();
      next[i] = fnv1a(`${labels[i]}|${nbrs.join(',')}`);
    }
    labels = next;
  }
  labels.sort();
  return `${n}:${graph.bonds.length}:${fnv1a(labels.join(';'))}`;
}

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export class BoundedLruCache<V> {
  private readonly maxEntries: number;
  private readonly map = new Map<string, V>();

  constructor(maxEntries = 256) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}
