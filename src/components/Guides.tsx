import React, { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect as SvgRect, Text as SvgText } from 'react-native-svg';
import type { Size } from '../types';

/**
 * See-through outlines of the lock screen over a crop, measured from Brian's screenshots (the same
 * numbers as the desktop prototype): where the clock, date, buttons and swipe bar go, plus thirds.
 * Fractions are of the crop's width (x) and height (y).
 */
const LAYOUT = {
  // The iPhone's tall, thin, stretched clock; the iPad's rounded bold one.
  vertical: {
    clock: { top: 0.121, h: 0.399, w: 0.752, weight: '200' },
    date: { y: 0.1, size: 0.02 },
    circles: [
      [0.188, 0.908, 0.066],
      [0.81, 0.908, 0.066],
    ],
    bar: { y: 0.989, x0: 0.32, x1: 0.68 },
    status: { y: 0.034, h: 0.013 },
    home: { y: 0.909, size: 0.014 },
  },
  ipad: {
    clock: { top: 0.128, h: 0.226, w: 0.293, weight: '700' },
    date: { y: 0.093, size: 0.025 },
    circles: [] as number[][],
    bar: { y: 0.96, x0: 0.357, x1: 0.616 },
    status: { y: 0.019, h: 0.022 },
    home: { y: 0.919, size: 0.017 },
  },
} as const;

/** The sample time drawn in the clock's place. */
const SAMPLE_TIME = '9:41';
/** How tall digits are, as a share of the font size (San Francisco: its cap height, 1443 of 2048). */
const DIGIT_HEIGHT = 0.705;

/** Today's date the way the lock screen writes it: "Thu Dec 24". */
function lockDate(d = new Date()) {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${day} ${mon} ${d.getDate()}`;
}

/** real: draw it the way the device shows it (Preview): no dashed clock box, no "Home" label. */
export default function Guides({ size, w, h, thirds = true, lockscreen = true, real = false }: { size: Size; w: number; h: number; thirds?: boolean; lockscreen?: boolean; real?: boolean }) {
  const a = 0.55;
  const white = `rgba(255,255,255,${a})`;
  // Hidden on request: just the photo, the frame and the thirds.
  const lay = !lockscreen ? null : size.guide === 'vertical' ? LAYOUT.vertical : size.guide === 'ipad' ? LAYOUT.ipad : null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
      <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
        {thirds ? (
          <G>
            {/* Thirds (dashed) and the middle (blue), as in the desktop cropper. */}
            {/* A soft dark edge under each white dash, so the thirds show on bright sky and dark road alike. */}
            <G stroke="rgba(0,0,0,0.45)" strokeWidth={3} strokeDasharray="10 6">
              <Line x1={w / 3} y1={0} x2={w / 3} y2={h} />
              <Line x1={(2 * w) / 3} y1={0} x2={(2 * w) / 3} y2={h} />
              <Line x1={0} y1={h / 3} x2={w} y2={h / 3} />
              <Line x1={0} y1={(2 * h) / 3} x2={w} y2={(2 * h) / 3} />
            </G>
            <G stroke="rgba(255,255,255,0.9)" strokeWidth={1.5} strokeDasharray="10 6">
              <Line x1={w / 3} y1={0} x2={w / 3} y2={h} />
              <Line x1={(2 * w) / 3} y1={0} x2={(2 * w) / 3} y2={h} />
              <Line x1={0} y1={h / 3} x2={w} y2={h / 3} />
              <Line x1={0} y1={(2 * h) / 3} x2={w} y2={(2 * h) / 3} />
            </G>
            <G stroke="rgba(62,166,255,0.85)" strokeWidth={1.5}>
              <Line x1={w / 2} y1={0} x2={w / 2} y2={h} />
              <Line x1={0} y1={h / 2} x2={w} y2={h / 2} />
            </G>
          </G>
        ) : null}
        {lay ? (
          <G>
            {/* The date and a sample clock, at the size and weight your iPhone and iPad draw them. */}
            {real ? null : (
              <SvgRect x={(w * (1 - lay.clock.w)) / 2} y={lay.clock.top * h} width={lay.clock.w * w} height={lay.clock.h * h} fill="rgba(255,255,255,0.066)" stroke="rgba(255,255,255,0.55)" strokeWidth={1} strokeDasharray="4 4" />
            )}
            <SvgText x={w / 2} y={lay.date.y * h + (lay.date.size * h) / 2.8} fill="#fff" fillOpacity={real ? 0.95 : 0.55} fontSize={lay.date.size * h} fontWeight="600" textAnchor="middle">
              {lockDate()}
            </SvgText>
            {real ? null : (
              <SvgText x={w / 2} y={lay.home.y * h + (lay.home.size * h) / 2.8} fill="#fff" fillOpacity={0.55} fontSize={lay.home.size * h} fontWeight="500" textAnchor="middle">
                Home
              </SvgText>
            )}
            <SvgRect x={w * 0.86} y={lay.status.y * h - (lay.status.h * h) / 2} width={w * 0.08} height={lay.status.h * h} rx={(lay.status.h * h) / 2} fill={white} />
            {lay.circles.map(([x, y, r], i) => (
              <Circle key={i} cx={x * w} cy={y * h} r={r * w} fill="rgba(0,0,0,0.3)" stroke={white} strokeWidth={1.5} />
            ))}
            <SvgRect x={lay.bar.x0 * w} y={lay.bar.y * h - Math.max(1, h * 0.00225)} width={(lay.bar.x1 - lay.bar.x0) * w} height={Math.max(2, h * 0.0045)} rx={Math.max(1, h * 0.00225)} fill={white} />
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
      {lay ? <Clock left={(w * (1 - lay.clock.w)) / 2} top={lay.clock.top * h} width={lay.clock.w * w} height={lay.clock.h * h} weight={lay.clock.weight} /> : null}
    </View>
  );
}

type Metrics = { width: number; ascender: number; capHeight: number };

/**
 * The sample clock, stretched to fill its box exactly like the desktop cropper did: Frame measures the
 * digits once, then sizes them so they're as tall as the box and squeezes them to its width.
 */
function Clock({ left, top, width, height, weight }: { left: number; top: number; width: number; height: number; weight: '200' | '700' }) {
  const [m, setM] = useState<Metrics | null>(null);
  const base = 100;
  const font = { fontSize: base, fontWeight: weight, color: '#fff' } as const;
  if (!m)
    return (
      <Text
        style={[font, { position: 'absolute', opacity: 0 }]}
        onTextLayout={(e) => {
          const l = e.nativeEvent.lines[0] as (typeof e.nativeEvent.lines)[number] & {
            capHeight?: number;
          };
          if (l)
            setM({
              width: l.width,
              ascender: l.ascender,
              capHeight: l.capHeight || base * DIGIT_HEIGHT,
            });
        }}
      >
        {SAMPLE_TIME}
      </Text>
    );
  const k = height / m.capHeight;
  const naturalW = m.width * k;
  return (
    <Text
      numberOfLines={1}
      style={{
        position: 'absolute',
        left: left + width / 2 - naturalW / 2,
        width: naturalW + 2,
        // The digits' baseline sits on the bottom of the box.
        top: top + height - m.ascender * k,
        fontSize: base * k,
        lineHeight: undefined,
        fontWeight: weight,
        color: 'rgba(255,255,255,0.715)',
        textAlign: 'center',
        transform: [{ scaleX: width / naturalW }],
      }}
    >
      {SAMPLE_TIME}
    </Text>
  );
}
