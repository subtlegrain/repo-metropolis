/** Typed-array buffers for InstancedMesh + DOM-free picking / filtering helpers. */
import { hexToRgb } from './languages';
import type { Building, CityLayout, District } from './treemap';

export interface InstanceBuffers {
  count: number;
  /** column-major 4x4 per instance (Matrix4.elements layout) */
  matrices: Float32Array;
  /** linear-ish rgb per instance (0..1) */
  colors: Float32Array;
  /** rise-animation start time in seconds */
  delays: Float32Array;
}

export interface CityBuffers {
  buildings: InstanceBuffers;
  districts: InstanceBuffers;
}

function writeBox(m: Float32Array, i: number, x: number, y0: number, z: number, w: number, h: number, d: number) {
  const o = i * 16;
  m[o] = w; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
  m[o + 4] = 0; m[o + 5] = h; m[o + 6] = 0; m[o + 7] = 0;
  m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = d; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y0; m[o + 14] = z; m[o + 15] = 1;
}

/** Deterministic hash → [0,1) so the rise animation looks organic but is reproducible. */
export function hash01(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const colorCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = colorCache.get(hex);
  if (!c) {
    c = hexToRgb(hex);
    colorCache.set(hex, c);
  }
  return c;
}

/** Unit box geometry is expected to span x,z ∈ [-0.5,0.5], y ∈ [0,1]. */
export function buildInstanceBuffers(layout: CityLayout): CityBuffers {
  const half = layout.size / 2;
  const maxR = Math.SQRT2 * half;

  const nb = layout.buildings.length;
  const bm = new Float32Array(nb * 16);
  const bc = new Float32Array(nb * 3);
  const bd = new Float32Array(nb);
  for (let i = 0; i < nb; i++) {
    const b = layout.buildings[i];
    if (!(b.w > 0 && b.d > 0 && b.h > 0)) throw new Error(`Degenerate building at ${b.file.path}`);
    writeBox(bm, i, b.x, b.y0, b.z, b.w, b.h, b.d);
    const [r, g, bl] = rgb(b.file.lang.color);
    const jitter = 0.88 + hash01(i * 7 + 3) * 0.2;
    bc[i * 3] = r * jitter;
    bc[i * 3 + 1] = g * jitter;
    bc[i * 3 + 2] = bl * jitter;
    const dist = Math.hypot(b.x, b.z) / maxR;
    bd[i] = 0.35 + dist * 1.5 + hash01(i) * 0.45;
  }

  const nd = layout.districts.length;
  const dm = new Float32Array(nd * 16);
  const dc = new Float32Array(nd * 3);
  const dd = new Float32Array(nd);
  for (let i = 0; i < nd; i++) {
    const d = layout.districts[i];
    writeBox(dm, i, d.x, d.y0, d.z, d.w, d.h, d.d);
    const t = Math.min(1, d.depth / 8);
    // deep navy → cool slate with depth
    dc[i * 3] = 0.05 + t * 0.09;
    dc[i * 3 + 1] = 0.07 + t * 0.11;
    dc[i * 3 + 2] = 0.12 + t * 0.15;
    const dist = Math.hypot(d.x, d.z) / maxR;
    dd[i] = d.depth * 0.04 + dist * 0.6;
  }

  return {
    buildings: { count: nb, matrices: bm, colors: bc, delays: bd },
    districts: { count: nd, matrices: dm, colors: dc, delays: dd },
  };
}

// ---------------------------------------------------------------- display modes

export const MODE_NORMAL = 0;
export const MODE_HIGHLIGHT = 1;
export const MODE_DIM = 2;
export const MODE_HIDDEN = 3;

/**
 * Per-building display mode from the search query and hidden languages.
 * Query is case-insensitive; whitespace-separated terms must all match the path.
 */
export function computeModes(buildings: Building[], query: string, hiddenLangs: ReadonlySet<string>, out?: Float32Array): Float32Array {
  const modes = out && out.length === buildings.length ? out : new Float32Array(buildings.length);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  for (let i = 0; i < buildings.length; i++) {
    const f = buildings[i].file;
    if (hiddenLangs.has(f.lang.name)) {
      modes[i] = MODE_HIDDEN;
      continue;
    }
    if (!terms.length) {
      modes[i] = MODE_NORMAL;
      continue;
    }
    const p = f.path.toLowerCase();
    let ok = true;
    for (const t of terms) if (!p.includes(t)) { ok = false; break; }
    modes[i] = ok ? MODE_HIGHLIGHT : MODE_DIM;
  }
  return modes;
}

// ---------------------------------------------------------------- picking

type Box = { x: number; z: number; w: number; d: number; y0: number; h: number };

/** Ray/AABB slab test; returns entry distance or Infinity. */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box): number {
  const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
  const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
  const minY = b.y0, maxY = b.y0 + b.h;
  let t0 = -Infinity, t1 = Infinity;
  const axis = (o: number, d: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-12) return o >= lo && o <= hi;
    let a = (lo - o) / d, c = (hi - o) / d;
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    return t0 <= t1;
  };
  if (!axis(ox, dx, minX, maxX) || !axis(oy, dy, minY, maxY) || !axis(oz, dz, minZ, maxZ)) return Infinity;
  if (t1 < 0) return Infinity;
  return t0 >= 0 ? t0 : t1;
}

/** Closest building hit by the ray (skipping hidden ones); -1 when none. */
export function pickBuilding(
  origin: [number, number, number], dir: [number, number, number],
  buildings: Building[], modes?: Float32Array, heightScale = 1,
): number {
  let best = Infinity;
  let hit = -1;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  const tmp: Box = { x: 0, z: 0, w: 0, d: 0, y0: 0, h: 0 };
  for (let i = 0; i < buildings.length; i++) {
    if (modes && modes[i] === MODE_HIDDEN) continue;
    const b = buildings[i];
    tmp.x = b.x; tmp.z = b.z; tmp.w = b.w; tmp.d = b.d; tmp.y0 = b.y0; tmp.h = b.h * heightScale;
    const t = rayBox(ox, oy, oz, dx, dy, dz, tmp);
    if (t < best) {
      best = t;
      hit = i;
    }
  }
  return hit;
}

/** Deepest district hit by the ray (top face), -1 when none. */
export function pickDistrict(origin: [number, number, number], dir: [number, number, number], districts: District[]): number {
  let best = -1;
  let bestDepth = -1;
  let bestT = Infinity;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  for (let i = 0; i < districts.length; i++) {
    const t = rayBox(ox, oy, oz, dx, dy, dz, districts[i]);
    if (t === Infinity) continue;
    const dpt = districts[i].depth;
    if (dpt > bestDepth || (dpt === bestDepth && t < bestT)) {
      best = i;
      bestDepth = dpt;
      bestT = t;
    }
  }
  return best;
}
