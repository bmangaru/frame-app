import React from 'react';
import Svg, { Circle, G, Line, Rect as SvgRect, Text as SvgText } from 'react-native-svg';
import type { Shape } from '../proof';
import { mid } from '../sizes';
import { C } from '../theme';
import type { Marks, Pt } from '../types';

/**
 * The car and boat marks drawn over a photo. `w`×`h` is the box the photo fills, in points.
 * `pending` are taps that don't make a full mark yet.
 */
/** The ridge line's color (pink, so it never looks like the car or the boat). */
export const RIDGE = '#FF7AB6';

export function MarksLayer({ marks, w, h, pending }: { marks: Marks | null; w: number; h: number; pending?: { kind: 'car' | 'boat' | 'ridge'; pts: Pt[] } | null }) {
  const P = (p: Pt) => ({ x: p[0] * w, y: p[1] * h });
  const tick = Math.max(10, Math.min(w, h) * 0.035);
  const car = pending?.kind === 'car' ? pending.pts : (marks?.car ?? null);
  const boat = pending?.kind === 'boat' ? pending.pts : (marks?.boat ?? null);
  const ridge = pending?.kind === 'ridge' ? pending.pts : (marks?.ridge ?? null);
  const front = marks?.view === 'front';
  const carColor = marks?.lost && marks.by === 'track' ? C.orange : C.teal;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {car?.map((p, i) => {
        const q = P(p);
        const isBadge = front && i === 2;
        return isBadge ? (
          <Circle key={`c${i}`} cx={q.x} cy={q.y} r={tick * 0.42} fill={C.orange} stroke="#000" strokeOpacity={0.5} strokeWidth={1} />
        ) : (
          <G key={`c${i}`}>
            <Circle cx={q.x} cy={q.y} r={tick * 0.5} fill="none" stroke={carColor} strokeWidth={2.5} />
            {!front ? <Line x1={q.x} y1={q.y - tick} x2={q.x} y2={q.y + tick} stroke={carColor} strokeWidth={2.5} /> : null}
          </G>
        );
      })}
      {!front && car && car.length >= 2 ? (
        <G>
          <Line x1={P(car[0]).x} y1={P(mid(car[0], car[1])).y} x2={P(car[1]).x} y2={P(mid(car[0], car[1])).y} stroke={carColor} strokeWidth={2} />
          <Circle cx={P(mid(car[0], car[1])).x} cy={P(mid(car[0], car[1])).y} r={tick * 0.3} fill={carColor} />
        </G>
      ) : null}
      {boat?.map((p, i) => {
        const q = P(p);
        return <Line key={`b${i}`} x1={q.x} y1={q.y - tick * 1.2} x2={q.x} y2={q.y + tick * 1.2} stroke={C.blue} strokeWidth={3} strokeLinecap="round" />;
      })}
      {ridge?.map((p, i) => (
        <Circle key={`r${i}`} cx={P(p).x} cy={P(p).y} r={tick * 0.35} fill={RIDGE} stroke="#000" strokeOpacity={0.5} strokeWidth={1} />
      ))}
      {ridge && ridge.length >= 2 ? <Line x1={P(ridge[0]).x} y1={P(ridge[0]).y} x2={P(ridge[1]).x} y2={P(ridge[1]).y} stroke={RIDGE} strokeWidth={2.5} /> : null}
      {boat && boat.length >= 2 ? <Line x1={P(boat[0]).x} y1={P(mid(boat[0], boat[1])).y - tick * 1.5} x2={P(boat[1]).x} y2={P(mid(boat[0], boat[1])).y - tick * 1.5} stroke={C.blue} strokeWidth={2} /> : null}
    </Svg>
  );
}

/** The proof copy's lines and labels, the same list the Swift side draws into the file. */
export function ShapesLayer({ shapes, w, h }: { shapes: Shape[]; w: number; h: number }) {
  const short = Math.min(w, h);
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {shapes.map((s, i) => {
        if (s.kind === 'line') {
          const lw = Math.max(1.5, s.w * short);
          return <Line key={i} x1={s.a[0] * w} y1={s.a[1] * h} x2={s.b[0] * w} y2={s.b[1] * h} stroke={s.color} strokeWidth={lw} strokeDasharray={s.dash ? `${lw * 3} ${lw * 2.4}` : undefined} strokeLinecap="round" />;
        }
        if (s.kind === 'box') return <SvgRect key={i} x={s.r[0] * w} y={s.r[1] * h} width={s.r[2] * w} height={s.r[3] * h} rx={4} fill="none" stroke={s.color} strokeWidth={Math.max(1.5, s.w * short)} />;
        const fs = Math.max(9, s.size * short);
        const tw = s.text.length * fs * 0.6;
        const x = s.align === 'center' ? s.at[0] * w - tw / 2 : s.align === 'right' ? s.at[0] * w - tw : s.at[0] * w;
        const y = s.at[1] * h;
        return (
          <G key={i}>
            <SvgRect x={x - fs * 0.35} y={y - fs * 1.15} width={tw + fs * 0.7} height={fs * 1.45} rx={fs * 0.35} fill="rgba(14,17,22,0.85)" />
            <SvgText x={x} y={y - fs * 0.15} fill={s.color} fontSize={fs} fontWeight="700">
              {s.text}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}
