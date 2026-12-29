import type { Marks, PhotoInfo, PhotoRec, Pt, Rect } from './types';

/**
 * Session tracking: you mark the car and boat once, and Apple's object tracking follows them
 * through the rest of the shoot. Tracking follows boxes, so the marks become boxes here and are
 * turned back into marks afterwards.
 */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** A box around marked points. `aspect` is the photo's width ÷ height. */
export function boxOf(kind: 'boat' | 'side' | 'front', pts: Pt[], aspect: number): Rect | null {
  if (pts.length < 2) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs);
  let x1 = Math.max(...xs);
  const span = x1 - x0;
  if (span < 0.004) return null;
  // How tall the box is, as a share of its width (a boat is long and low, a car's front is wider than tall).
  const tall = kind === 'boat' ? 0.35 : kind === 'side' ? 0.4 : 0.9;
  let y0: number;
  let y1: number;
  if (kind === 'front') {
    x0 -= span * 0.25;
    x1 += span * 0.25;
    const top = Math.min(...ys) - span * aspect * 0.55;
    const bottom = Math.max(...ys) + span * aspect * 0.35;
    y0 = top;
    y1 = bottom;
  } else {
    const cy = ys.reduce((a, b) => a + b, 0) / ys.length;
    const h = span * aspect * tall;
    y0 = cy - h / 2;
    y1 = cy + h / 2;
  }
  x0 = clamp01(x0);
  x1 = clamp01(x1);
  y0 = clamp01(y0);
  y1 = clamp01(y1);
  if (x1 - x0 < 0.004 || y1 - y0 < 0.004) return null;
  return [x0, y0, x1 - x0, y1 - y0];
}

/** Moves points that were inside box `a` to the same spots inside box `b`. */
export function movePoints(pts: Pt[], a: Rect, b: Rect): Pt[] {
  return pts.map(([x, y]) => [clamp01(b[0] + ((x - a[0]) / a[2]) * b[2]), clamp01(b[1] + ((y - a[1]) / a[3]) * b[3])]);
}

/** One tracking run for the Swift side: photos in order, starting with the marked one. */
export type TrackJob = {
  ids: string[];
  keys: string[];
  /** The boxes to follow on the first photo. */
  car: Rect | null;
  boat: Rect | null;
};
export type TrackResult = { car: Rect | null; boat: Rect | null; carSure: number; boatSure: number };

/** Below this, the tracker isn't sure it's still on the car or boat. */
export const SURE = 0.35;

/**
 * Works out the tracking runs for a session: from each photo you marked by hand, forward to the next
 * hand-marked one, and backward to the one before. Photos you marked yourself are never changed.
 */
export function trackJobs(session: PhotoInfo[], recs: Record<string, PhotoRec | undefined>): TrackJob[] {
  const hand = session.map((p, i) => (recs[p.key]?.marks?.by === 'hand' ? i : -1)).filter((i) => i >= 0);
  const jobs: TrackJob[] = [];
  for (let n = 0; n < hand.length; n++) {
    const i = hand[n];
    const m = recs[session[i].key]!.marks!;
    const p = session[i];
    const aspect = p.w / p.h;
    const car = m.car ? boxOf(m.view === 'front' ? 'front' : 'side', m.car, aspect) : null;
    const boat = m.boat ? boxOf('boat', m.boat, aspect) : null;
    if (!car && !boat) continue;
    const next = n + 1 < hand.length ? hand[n + 1] : session.length;
    const prev = n > 0 ? hand[n - 1] : -1;
    const fwd = session.slice(i, next);
    // Backward only for the first marked photo (later ones are covered by the run before them).
    const back = n === 0 ? session.slice(prev + 1, i + 1).reverse() : [];
    if (fwd.length > 1) jobs.push({ ids: fwd.map((x) => x.id), keys: fwd.map((x) => x.key), car, boat });
    if (back.length > 1) jobs.push({ ids: back.map((x) => x.id), keys: back.map((x) => x.key), car, boat });
  }
  return jobs;
}

/**
 * Turns what the tracker found into marks for each photo after the first one in a run.
 * Returns only the photos whose marks change.
 */
export function applyTrack(job: TrackJob, results: (TrackResult | null)[], recs: Record<string, PhotoRec | undefined>): Record<string, Marks> {
  const src = recs[job.keys[0]]?.marks;
  const out: Record<string, Marks> = {};
  if (!src) return out;
  for (let i = 1; i < job.keys.length; i++) {
    const key = job.keys[i];
    if (recs[key]?.marks?.by === 'hand') break;
    const r = results[i];
    const carOk = !!(r?.car && job.car && r.carSure >= SURE);
    const boatOk = !!(r?.boat && job.boat && r.boatSure >= SURE);
    out[key] = {
      view: src.view,
      place: src.place,
      by: 'track',
      car: src.car && job.car ? (carOk ? movePoints(src.car, job.car, r!.car!) : src.car) : null,
      boat: src.boat && job.boat ? (boatOk ? movePoints(src.boat, job.boat, r!.boat!) : src.boat) : null,
      lost: (!!job.car && !carOk) || (!!job.boat && !boatOk),
      // The ridge hardly moves within a burst, so it carries over as marked.
      ridge: src.ridge ?? null,
      span: src.span ?? null,
      ground: src.ground ?? null,
      // The mirror moves with the car.
      mirror: src.mirror ? (carOk ? movePoints(src.mirror, job.car!, r!.car!) : src.mirror) : null,
      // Measure stays on the photo you placed it on: it isn't carried through the shoot.
      measure: null,
    };
  }
  return out;
}
