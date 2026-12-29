import type { Marks, PhotoInfo, Place, Pt, Rect, Size, StampSpot } from './types';

/**
 * Crop sizes. The five built-in ones match the desktop prototype. They can be hidden but not
 * deleted, so Desktop (made from the iPad crop) always works. Your own sizes are added in Setup.
 */
export const BUILT_IN: Size[] = [
  { id: 'vertical', name: 'Vertical', w: 1320, h: 2868, ratio: 1320 / 2868, builtIn: true, hidden: false, guide: 'vertical', from: null, stamp: 'bm' },
  { id: 'ipad', name: 'iPad', w: 2360, h: 1640, ratio: 2360 / 1640, builtIn: true, hidden: false, guide: 'ipad', from: null, stamp: 'br' },
  { id: 'desktop', name: 'Desktop', w: 1920, h: 1080, ratio: 16 / 9, builtIn: true, hidden: false, guide: null, from: 'ipad', stamp: 'br' },
  // Just under 2:1: wider than that and Photos treats it as a panorama, which the Photos widget skips.
  { id: 'widget', name: 'Widget', w: 2280, h: 1154, ratio: 2280 / 1154, builtIn: true, hidden: false, guide: 'widget', from: null, stamp: 'off' },
  { id: 'square', name: 'Square', w: 2160, h: 2160, ratio: 1, builtIn: true, hidden: false, guide: null, from: null, stamp: 'off' },
];

/** Album names Frame uses for other things. */
export const RESERVED = ['memories', 'rejected', 'frame', 'old crops', 'raw photos'];

/** The sizes you can crop for (Desktop is saved with iPad, so it isn't one you pick). */
export const pickable = (sizes: Size[]) => sizes.filter((s) => !s.hidden && !s.from);
/** Sizes made from this one when it's saved. */
export const madeFrom = (sizes: Size[], id: string) => sizes.filter((s) => !s.hidden && s.from === id);

/**
 * Reads what you type for a new size: "4:3", "16x9", "2048 x 1536" or "2048×1536".
 * Small numbers are a ratio (largest the photo allows); big ones are exact pixels.
 */
export function parseSize(text: string): { w: number | null; h: number | null; ratio: number } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:x×X/]\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (!(a > 0 && b > 0)) return null;
  const ratio = a / b;
  if (ratio < 0.2 || ratio > 5) return null;
  const exact = a >= 300 && b >= 300 && Number.isInteger(a) && Number.isInteger(b);
  if (exact && (a > 8000 || b > 8000)) return null;
  return exact ? { w: a, h: b, ratio } : { w: null, h: null, ratio };
}

/** Why a new name won't work, or null when it's fine. */
export function nameProblem(name: string, sizes: Size[], editing: string | null = null): string | null {
  const n = name.trim();
  if (!n) return 'Give it a name';
  if (n.length > 24) return 'Keep the name under 25 letters';
  if (/[\/\\:*?"<>|]/.test(n)) return 'Leave out / \\ : * ? " < > |';
  if (RESERVED.includes(n.toLowerCase())) return `"${n}" is already one of Frame's albums`;
  if (sizes.some((s) => s.id !== editing && s.name.trim().toLowerCase() === n.toLowerCase())) return 'You already have a size with that name';
  return null;
}

export function newSize(name: string, spec: { w: number | null; h: number | null; ratio: number }, id: string): Size {
  const portrait = spec.ratio < 1;
  return { id, name: name.trim(), w: spec.w, h: spec.h, ratio: spec.ratio, builtIn: false, hidden: false, guide: null, from: null, stamp: portrait ? 'bm' : 'br' };
}

/** "1320 × 2868", or "4:3 · largest the photo allows". */
export function describeSize(s: Size): string {
  if (s.w && s.h) return `${s.w} × ${s.h}`;
  return `${ratioText(s.ratio)} · largest the photo allows`;
}

export function ratioText(r: number): string {
  for (let d = 1; d <= 32; d++) {
    const n = r * d;
    if (Math.abs(n - Math.round(n)) < 0.01) return `${Math.round(n)}:${d}`;
  }
  return r.toFixed(2);
}

/** Keeps the built-in sizes in, and in front, whatever an older or newer copy saved. */
export function healSizes(list: unknown): Size[] {
  const saved = Array.isArray(list) ? list.filter((s): s is Size => !!s && typeof s === 'object' && typeof (s as Size).id === 'string' && Number((s as Size).ratio) > 0) : [];
  const out: Size[] = [];
  for (const b of BUILT_IN) {
    const mine = saved.find((s) => s.id === b.id);
    // Your name, hidden switch and stamp spot stay; the pixels and rules are Frame's.
    out.push(mine ? { ...mine, ...b, name: mine.name || b.name, hidden: !!mine.hidden, stamp: (mine.stamp ?? b.stamp) as StampSpot } : b);
  }
  for (const s of saved) if (!BUILT_IN.some((b) => b.id === s.id)) out.push({ ...s, builtIn: false, from: null, guide: null });
  // A custom order you set (built-in ones included) is kept.
  const order = saved.map((s) => s.id);
  return out.sort((a, b) => rank(order, a.id) - rank(order, b.id));
}
const rank = (order: string[], id: string) => {
  const i = order.indexOf(id);
  return i < 0 ? 1e6 + BUILT_IN.findIndex((b) => b.id === id) : i;
};

export function moveSize(sizes: Size[], id: string, by: -1 | 1): Size[] {
  const i = sizes.findIndex((s) => s.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= sizes.length) return sizes;
  const next = sizes.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ---------------- Crop math (everything 0–1 on the photo the right way up) ----------------

/** The crop's shape on this photo, in 0–1 units: width ÷ height of the box. */
const shapeOn = (p: Pick<PhotoInfo, 'w' | 'h'>, ratio: number) => (ratio * p.h) / p.w;

/** The biggest box of this shape that fits the photo, centered. */
export function fullRect(p: Pick<PhotoInfo, 'w' | 'h'>, ratio: number): Rect {
  const k = shapeOn(p, ratio);
  const w = k >= 1 ? 1 : k;
  const h = k >= 1 ? 1 / k : 1;
  return [(1 - w) / 2, (1 - h) / 2, w, h];
}

/** A box of this shape, `zoom` times smaller than the biggest (1 = biggest), around `center`, kept inside the photo. */
export function rectAt(p: Pick<PhotoInfo, 'w' | 'h'>, ratio: number, zoom: number, center: Pt): Rect {
  const [, , fw, fh] = fullRect(p, ratio);
  const z = Math.max(1, zoom);
  const w = fw / z;
  const h = fh / z;
  return clampRect([center[0] - w / 2, center[1] - h / 2, w, h]);
}

export function clampRect([x, y, w, h]: Rect): Rect {
  const cw = Math.min(1, w);
  const ch = Math.min(1, h);
  return [Math.min(Math.max(0, x), 1 - cw), Math.min(Math.max(0, y), 1 - ch), cw, ch];
}

/** The pixel size a crop saves at: exact for sizes like Vertical, otherwise as big as the photo allows. */
export function outputSize(size: Size, p: Pick<PhotoInfo, 'w' | 'h'>, rect: Rect): [number, number] {
  if (size.w && size.h) return [size.w, size.h];
  const w = Math.max(1, Math.round(rect[2] * p.w));
  return [w, Math.max(1, Math.round(w / size.ratio))];
}

/** How much a crop is blown up (1 = none). Over about 1.6 it starts to look soft. */
export function zoomFactor(size: Size, p: Pick<PhotoInfo, 'w' | 'h'>, rect: Rect): number {
  const [ow] = outputSize(size, p, rect);
  return ow / Math.max(1, rect[2] * p.w);
}

/** Where the car's middle is: the middle of its two ends, or the badge on a front view. */
export function carMiddle(m: Marks | null): Pt | null {
  if (!m?.car?.length) return null;
  if (m.view === 'front') {
    if (m.car.length >= 3) return m.car[2];
    if (m.car.length === 2) return mid(m.car[0], m.car[1]);
    return null;
  }
  return m.car.length >= 2 ? mid(m.car[0], m.car[1]) : null;
}
export const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The point that goes on the car's spot: the side mirror on a front shot when you marked one, else the car's middle. */
export function aimOf(m: Marks | null): Pt | null {
  if (m?.view === 'front' && m.mirror?.length) return m.mirror[0];
  return carMiddle(m);
}

/** Where the car's middle should sit in the crop: low center (bridge shots) or a lower corner on the thirds. */
export const TARGET: Record<Place, [number, number | null]> = { center: [0.5, null], right: [2 / 3, 2 / 3], left: [1 / 3, 2 / 3] };

/** Moves a crop so the car's middle lands on its target (keeping the zoom), as far as the photo allows. */
export function placeOnCar(rect: Rect, m: Marks | null): Rect {
  const c = aimOf(m);
  if (!c || !m) return rect;
  const [tx, ty] = TARGET[m.place];
  const [, y, w, h] = rect;
  const x = c[0] - tx * w;
  return clampRect([x, ty == null ? y : c[1] - ty * h, w, h]);
}

/** How far the car is from its target in this crop, 0–1 of the crop (x right, y down). */
export function offTarget(rect: Rect, m: Marks | null): Pt | null {
  const c = aimOf(m);
  if (!c || !m) return null;
  const [tx, ty] = TARGET[m.place];
  const cx = (c[0] - rect[0]) / rect[2];
  const cy = (c[1] - rect[1]) / rect[3];
  return [cx - tx, ty == null ? 0 : cy - ty];
}

/** A first crop for a size: the biggest box, moved onto the car if it's marked. */
export function startRect(p: Pick<PhotoInfo, 'w' | 'h'>, size: Size, m: Marks | null): Rect {
  return placeOnCar(fullRect(p, size.ratio), m);
}

/**
 * Desktop from the iPad crop: the same height and middle, widened to 16:9.
 * Only squeezed when the photo isn't wide enough. Same rule as the desktop prototype.
 */
export function derivedRect(p: Pick<PhotoInfo, 'w' | 'h'>, from: Rect, ratio: number): Rect {
  const [x, y, w, h] = from;
  const cx = x + w / 2;
  const cy = y + h / 2;
  let dh = h;
  let dw = (dh * p.h * ratio) / p.w;
  if (dw > 1) {
    dw = 1;
    dh = (dw * p.w) / (p.h * ratio);
  }
  return clampRect([cx - dw / 2, cy - dh / 2, dw, dh]);
}
