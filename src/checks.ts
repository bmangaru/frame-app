import { carMiddle, mid } from './sizes';
import type { Marks, PhotoRec, Settings } from './types';

/** One thing Frame measured on a photo. */
export type Flag = {
  kind: 'boatOff' | 'boatFar' | 'carTurn';
  /** The measurement, in %. */
  value: number;
  /** The cutoff it was compared with (corner shots get a little extra for the car angle). */
  limit: number;
  bad: boolean;
  /** "Boat off center · 6.8% right, limit 5%" */
  text: string;
  /** For the proof copy: "BOAT OFF CENTER · 6.8% RIGHT · LIMIT 5%" */
  stamp: string;
};

export type Zone = 'close' | 'middle' | 'far';

const pct = (v: number) => (v >= 10 ? Math.round(v).toString() : (Math.round(v * 10) / 10).toString());

/** How wide the boat is, % of the photo's width. */
export function boatWidth(m: Marks | null): number | null {
  if (!m?.boat || m.boat.length < 2) return null;
  return Math.abs(m.boat[1][0] - m.boat[0][0]) * 100;
}

/** Close (best detail), Middle, or Too far, from how wide the boat is. */
export function boatZone(width: number, limit: number): Zone {
  if (width < limit) return 'far';
  return width >= limit * 1.6 ? 'close' : 'middle';
}

/** Where the boat's width sits on the Close / Middle / Too far bar, 0 (close) … 1 (far). */
export function zoneBar(width: number, limit: number): number {
  const close = limit * 2.2;
  return Math.max(0, Math.min(1, (close - width) / close));
}

/**
 * Car angle on a front view: how far the badge is from the middle of the two headlights,
 * as % of the gap between them. 0 = straight on.
 */
export function carTurn(m: Marks | null): { value: number; standing: 'left' | 'right' | null } | null {
  if (m?.view !== 'front' || !m.car || m.car.length < 3) return null;
  const [l, r, badge] = m.car;
  const gap = Math.abs(r[0] - l[0]);
  if (gap < 0.005) return null;
  const off = badge[0] - (l[0] + r[0]) / 2;
  // Standing to the right of the car pulls the badge toward the far (left) headlight, and the other way round.
  return { value: (Math.abs(off) / gap) * 100, standing: Math.abs(off) / gap < 0.005 ? null : off < 0 ? 'right' : 'left' };
}

/** A car near the side of a wide photo looks slightly turned even when it's straight, so it gets more room. */
export function turnLimit(m: Marks, base: number): number {
  const c = carMiddle(m);
  if (!c) return base;
  return Math.abs(c[0] - 0.5) > 0.25 ? base + 2 : base;
}

/** Everything Frame can measure on this photo, with the ones over the line marked bad. */
export function assess(m: Marks | null, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>): Flag[] {
  if (!m) return [];
  const flags: Flag[] = [];
  const car = carMiddle(m);
  if (m.view === 'side' && car && m.boat && m.boat.length >= 2) {
    const b = mid(m.boat[0], m.boat[1]);
    const d = (b[0] - car[0]) * 100;
    const v = Math.abs(d);
    const side = d < 0 ? 'left' : 'right';
    flags.push({
      kind: 'boatOff',
      value: v,
      limit: s.boatOff,
      bad: v > s.boatOff,
      text: v < 0.5 ? 'Boat lined up with the car' : `Boat off center · ${pct(v)}% ${side}, limit ${pct(s.boatOff)}%`,
      stamp: `BOAT OFF CENTER · ${pct(v)}% ${side.toUpperCase()} · LIMIT ${pct(s.boatOff)}%`,
    });
  }
  if (m.view === 'front') {
    const w = boatWidth(m);
    if (w != null) {
      const zone = boatZone(w, s.boatFar);
      flags.push({
        kind: 'boatFar',
        value: w,
        limit: s.boatFar,
        bad: zone === 'far',
        text: zone === 'far' ? `Boat too far · ${pct(w)}% wide, limit ${pct(s.boatFar)}%` : zone === 'close' ? `Boat close · ${pct(w)}% wide, best detail` : `Boat in the middle · ${pct(w)}% wide`,
        stamp: `BOAT TOO FAR · ${pct(w)}% WIDE · LIMIT ${pct(s.boatFar)}%`,
      });
    }
    const t = carTurn(m);
    if (t) {
      const limit = turnLimit(m, s.carTurn);
      const bad = t.value > limit;
      flags.push({
        kind: 'carTurn',
        value: t.value,
        limit,
        bad,
        text: bad ? `Car turned · ${pct(t.value)}%, limit ${pct(limit)}%${t.standing ? ` · you were a bit to the ${t.standing}` : ''}` : `Straight on · badge ${pct(t.value)}% off the middle`,
        stamp: `CAR TURNED · ${pct(t.value)}% · LIMIT ${pct(limit)}%`,
      });
    }
  }
  return flags;
}

export const badFlags = (m: Marks | null, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>) => assess(m, s).filter((f) => f.bad);

/** The reason saved with a reject, from what was over the line. */
export function rejectReason(m: Marks | null, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>): string {
  const bad = badFlags(m, s);
  return bad.length ? bad.map((f) => f.text).join(' · ') : 'Rejected by hand';
}

/** The short tag a photo gets in the session grid. */
export type Tag = 'best' | 'close' | 'middle' | 'far' | 'lined' | 'off' | 'turned' | null;

export function tagOf(m: Marks | null, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>): Tag {
  const flags = assess(m, s);
  const turn = flags.find((f) => f.kind === 'carTurn');
  const far = flags.find((f) => f.kind === 'boatFar');
  if (far) return boatZone(far.value, s.boatFar) === 'far' ? 'far' : turn?.bad ? 'turned' : boatZone(far.value, s.boatFar);
  if (turn?.bad) return 'turned';
  const off = flags.find((f) => f.kind === 'boatOff');
  if (off) return off.bad ? 'off' : 'lined';
  return null;
}

/**
 * The best photo of a session: on front views the one where the boat is biggest (and the car isn't
 * turned), on side views the one where the boat lines up best. Null when nothing is marked.
 */
export function bestOf(keys: string[], recs: Record<string, PhotoRec | undefined>, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>): string | null {
  let best: string | null = null;
  let score = -Infinity;
  for (const k of keys) {
    const m = recs[k]?.marks ?? null;
    if (!m || recs[k]?.verdict === 'reject') continue;
    const flags = assess(m, s);
    if (flags.some((f) => f.bad)) continue;
    const far = flags.find((f) => f.kind === 'boatFar');
    const off = flags.find((f) => f.kind === 'boatOff');
    const v = far ? far.value : off ? 100 - off.value : null;
    if (v != null && v > score) {
      score = v;
      best = k;
    }
  }
  return best;
}
