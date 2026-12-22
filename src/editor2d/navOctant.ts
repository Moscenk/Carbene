export type OctantDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

const OCT_DIRS: Array<{ dir: OctantDir; ux: number; uy: number }> = [
  { dir: 'e', ux: 1, uy: 0 },
  { dir: 'se', ux: Math.SQRT1_2, uy: Math.SQRT1_2 },
  { dir: 's', ux: 0, uy: 1 },
  { dir: 'sw', ux: -Math.SQRT1_2, uy: Math.SQRT1_2 },
  { dir: 'w', ux: -1, uy: 0 },
  { dir: 'nw', ux: -Math.SQRT1_2, uy: -Math.SQRT1_2 },
  { dir: 'n', ux: 0, uy: -1 },
  { dir: 'ne', ux: Math.SQRT1_2, uy: -Math.SQRT1_2 },
];

export function computeOctant(
  clientX: number,
  clientY: number,
  rect: DOMRect
): { dir: OctantDir; ux: number; uy: number; intensity: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
  const dist = Math.hypot(nx, ny);
  if (dist < 0.08) return null;
  const angle = Math.atan2(ny, nx); // -PI..PI, 0 = E, PI/2 = S
  const oct = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return {
    ...OCT_DIRS[oct],
    intensity: Math.min(1, Math.max(0.15, (dist - 0.08) / 0.85)),
  };
}

export function octantCursorClass(dir: OctantDir | null): string {
  switch (dir) {
    case 'n':
      return 'cursor-n-resize';
    case 'ne':
      return 'cursor-ne-resize';
    case 'e':
      return 'cursor-e-resize';
    case 'se':
      return 'cursor-se-resize';
    case 's':
      return 'cursor-s-resize';
    case 'sw':
      return 'cursor-sw-resize';
    case 'w':
      return 'cursor-w-resize';
    case 'nw':
      return 'cursor-nw-resize';
    default:
      return 'cursor-move';
  }
}
