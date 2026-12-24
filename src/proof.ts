import { assess, type Flag } from './checks';
import { carMiddle, mid } from './sizes';
import { boxOf } from './tracking';
import type { Marks, Pt, Rect, Settings } from './types';

/**
 * What gets drawn on a proof copy, so it's obvious why a photo was rejected.
 * Positions are 0–1 on the photo; widths and text sizes are a share of the photo's shorter side.
 * The Swift side draws these, and the Reject screen draws the same list on its preview.
 */
export type Shape =
  | { kind: 'line'; a: Pt; b: Pt; color: string; dash: boolean; w: number }
  | { kind: 'box'; r: Rect; color: string; w: number }
  | { kind: 'label'; at: Pt; text: string; color: string; size: number; align: 'left' | 'center' | 'right' };

export const PROOF = { white: '#FFFFFF', boat: '#FFB86B', bad: '#FF6B61', car: '#4FD1C5' };

const LINE = 0.004;
const TEXT = 0.032;

export function proofShapes(m: Marks | null, s: Pick<Settings, 'boatOff' | 'boatFar' | 'carTurn'>, aspect: number): Shape[] {
  const flags = assess(m, s).filter((f) => f.bad);
  const out: Shape[] = [];
  if (!m || !flags.length) {
    out.push({ kind: 'label', at: [0.03, 0.06], text: 'REJECTED', color: PROOF.bad, size: TEXT, align: 'left' });
    return out;
  }
  let row = 0;
  const label = (f: Flag) => out.push({ kind: 'label', at: [0.03, 0.06 + row++ * 0.055], text: f.stamp, color: PROOF.bad, size: TEXT, align: 'left' });
  for (const f of flags) {
    if (f.kind === 'boatOff' && m.boat && m.boat.length >= 2) {
      const car = carMiddle(m)!;
      const b = mid(m.boat[0], m.boat[1]);
      out.push({ kind: 'line', a: [car[0], 0], b: [car[0], 1], color: PROOF.white, dash: true, w: LINE });
      out.push({ kind: 'line', a: [b[0], 0], b: [b[0], 1], color: PROOF.boat, dash: false, w: LINE });
      out.push({ kind: 'line', a: [car[0], b[1]], b: [b[0], b[1]], color: PROOF.bad, dash: false, w: LINE * 1.6 });
    }
    if (f.kind === 'boatFar' && m.boat && m.boat.length >= 2) {
      const r = boxOf('boat', m.boat, aspect);
      if (r) out.push({ kind: 'box', r, color: PROOF.boat, w: LINE });
    }
    if (f.kind === 'carTurn' && m.car && m.car.length >= 3) {
      const [l, r, badge] = m.car;
      const middle = (l[0] + r[0]) / 2;
      const top = Math.min(l[1], r[1], badge[1]) - 0.08;
      const bottom = Math.max(l[1], r[1], badge[1]) + 0.08;
      out.push({ kind: 'line', a: [middle, top], b: [middle, bottom], color: PROOF.white, dash: true, w: LINE });
      out.push({ kind: 'line', a: [badge[0], top], b: [badge[0], bottom], color: PROOF.boat, dash: false, w: LINE });
      out.push({ kind: 'line', a: [l[0], l[1]], b: [r[0], r[1]], color: PROOF.car, dash: true, w: LINE * 0.8 });
    }
    label(f);
  }
  // What the lines mean, bottom left.
  const legend: [string, string][] = [];
  if (flags.some((f) => f.kind === 'boatOff')) legend.push(['- - Car middle', PROOF.white], ['— Boat middle', PROOF.boat]);
  if (flags.some((f) => f.kind === 'carTurn')) legend.push(['- - Middle of the lights', PROOF.white], ['— Badge', PROOF.boat]);
  legend.forEach(([text, color], i) => out.push({ kind: 'label', at: [0.03, 0.96 - (legend.length - 1 - i) * 0.04], text, color, size: TEXT * 0.7, align: 'left' }));
  return out;
}
