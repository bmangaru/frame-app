import type { PhotoInfo, PhotoRec, Size } from './types';

/**
 * A photo shared from Photos may be one of Frame's crops (it keeps the original's date).
 * Given the shared picture's pixel size, finds which of this photo's saved crops it is, by shape.
 * A size made from another (Desktop from iPad) opens on the one it's made from. Null: not a crop.
 */
export function cropSizeOf(rec: PhotoRec | undefined, p: PhotoInfo, sizes: Size[], w: number, h: number): string | null {
  if (!rec || !w || !h) return null;
  if ((p.w === w && p.h === h) || (p.w === h && p.h === w)) return null;
  const want = w / h;
  let best: { id: string; off: number } | null = null;
  for (const s of sizes) {
    const c = rec.crops[s.id];
    if (!c) continue;
    const shape = s.w && s.h ? s.w / s.h : (c.rect[2] * p.w) / (c.rect[3] * p.h);
    const off = Math.abs(shape - want) / want;
    if (off < 0.02 && (!best || off < best.off)) best = { id: s.from ?? s.id, off };
  }
  return best?.id ?? null;
}

/** A day's key in your time zone, like 2025-09-25. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
