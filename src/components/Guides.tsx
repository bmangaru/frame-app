import React from 'react';
import Svg, { Circle, G, Line, Path, Rect as SvgRect, Text as SvgText } from 'react-native-svg';
import type { Size } from '../types';

/**
 * See-through outlines of the lock screen over a crop, measured from Brian's screenshots (the same
 * numbers as the desktop prototype): where the clock, date, buttons and swipe bar go, plus thirds.
 * Fractions are of the crop's width (x) and height (y).
 */
const LAYOUT = {
  // The iPhone's tall, thin, stretched clock; the iPad's rounded bold one.
  vertical: { clock: { top: 0.121, h: 0.399, w: 0.752, weight: '200' }, date: { y: 0.1, size: 0.02 }, circles: [[0.188, 0.908, 0.066], [0.81, 0.908, 0.066]], bar: { y: 0.989, x0: 0.32, x1: 0.68 }, status: { y: 0.034, h: 0.013 } },
  ipad: { clock: { top: 0.128, h: 0.226, w: 0.293, weight: '700' }, date: { y: 0.093, size: 0.025 }, circles: [] as number[][], bar: { y: 0.96, x0: 0.357, x1: 0.616 }, status: { y: 0.019, h: 0.022 } },
} as const;

/** The sample time drawn in the clock's place. */
const SAMPLE_TIME = '9:41';
/** How tall digits are, as a share of the font size (San Francisco). */
const DIGIT_HEIGHT = 0.7;

/** Today's date the way the lock screen writes it: "Thu Dec 24". */
function lockDate(d = new Date()) {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${day} ${mon} ${d.getDate()}`;
}

export default function Guides({ size, w, h, thirds = true }: { size: Size; w: number; h: number; thirds?: boolean }) {
  const a = 0.7;
  const white = `rgba(255,255,255,${a})`;
  const lay = size.guide === 'vertical' ? LAYOUT.vertical : size.guide === 'ipad' ? LAYOUT.ipad : null;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {thirds ? (
        <G opacity={0.35}>
          <Line x1={w / 3} y1={0} x2={w / 3} y2={h} stroke="#fff" strokeWidth={1} />
          <Line x1={(2 * w) / 3} y1={0} x2={(2 * w) / 3} y2={h} stroke="#fff" strokeWidth={1} />
          <Line x1={0} y1={h / 3} x2={w} y2={h / 3} stroke="#fff" strokeWidth={1} />
          <Line x1={0} y1={(2 * h) / 3} x2={w} y2={(2 * h) / 3} stroke="#fff" strokeWidth={1} />
        </G>
      ) : null}
      {lay ? (
        <G>
          {/* The date and a sample clock, at the size and weight your iPhone and iPad draw them. */}
          <SvgText x={w / 2} y={lay.date.y * h + (lay.date.size * h) / 2.8} fill="#fff" fillOpacity={0.8} fontSize={lay.date.size * h} fontWeight="600" textAnchor="middle">
            {lockDate()}
          </SvgText>
          <SvgText
            x={w / 2}
            y={(lay.clock.top + lay.clock.h) * h}
            fill="#fff"
            fillOpacity={0.72}
            fontSize={(lay.clock.h * h) / DIGIT_HEIGHT}
            fontWeight={lay.clock.weight}
            textAnchor="middle"
            textLength={lay.clock.w * w}
            lengthAdjust="spacingAndGlyphs"
          >
            {SAMPLE_TIME}
          </SvgText>
          <SvgRect x={w * 0.86} y={lay.status.y * h - (lay.status.h * h) / 2} width={w * 0.08} height={lay.status.h * h} rx={(lay.status.h * h) / 2} fill={white} />
          {lay.circles.map(([x, y, r], i) => (
            <Circle key={i} cx={x * w} cy={y * h} r={r * w} fill="rgba(0,0,0,0.3)" stroke={white} strokeWidth={1.5} />
          ))}
          <SvgRect x={lay.bar.x0 * w} y={lay.bar.y * h - 2} width={(lay.bar.x1 - lay.bar.x0) * w} height={4} rx={2} fill={white} />
        </G>
      ) : null}
      {size.guide === 'widget' ? (
        // The widget's rounded corners: the parts outside them don't show.
        <Path
          d={`M0 0 H${w} V${h} H0 Z M${h * 0.17} 0 H${w - h * 0.17} A${h * 0.17} ${h * 0.17} 0 0 1 ${w} ${h * 0.17} V${h - h * 0.17} A${h * 0.17} ${h * 0.17} 0 0 1 ${w - h * 0.17} ${h} H${h * 0.17} A${h * 0.17} ${h * 0.17} 0 0 1 0 ${h - h * 0.17} V${h * 0.17} A${h * 0.17} ${h * 0.17} 0 0 1 ${h * 0.17} 0 Z`}
          fill="rgba(14,15,18,0.75)"
          fillRule="evenodd"
        />
      ) : null}
    </Svg>
  );
}
