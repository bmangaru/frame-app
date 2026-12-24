import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { Go } from '../../App';
import Guides from '../components/Guides';
import { MarksLayer } from '../components/Overlays';
import Photo from '../components/Photo';
import { Pill, TopBar } from '../components/ui';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { derivedRect, fullRect, madeFrom, offTarget, outputSize, pickable, placeOnCar, startRect, zoomFactor } from '../sizes';
import { spotOf, stampPx, stampText } from '../stamp';
import { ACCENT, C } from '../theme';
import type { Place, Pt, Rect, Size } from '../types';

const PLACES: { id: Place; label: string }[] = [
  { id: 'center', label: 'Low center' },
  { id: 'left', label: 'Left corner' },
  { id: 'right', label: 'Right corner' },
];

export default function CropScreen({ photoKey, sizeId, go }: { photoKey: string; sizeId?: string; go: Go }) {
  const f = useFrame();
  const p = f.byKey.get(photoKey);
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 && width > height;
  const sizes = pickable(f.settings.sizes);
  const rec = f.rec(photoKey);
  const [sid, setSid] = useState(() => sizeId ?? sizes.find((s) => !rec.crops[s.id])?.id ?? sizes[0]?.id);
  const size = sizes.find((s) => s.id === sid) ?? sizes[0];
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [stamps, setStamps] = useState<Record<string, Pt | null>>({});
  const [look, setLook] = useState(f.settings.look.on);
  const [lookName, setLookName] = useState<string | null>(null);
  const marks = rec.marks;

  useEffect(() => {
    if (!p || !look) return setLookName(null);
    f.lookFor(p).then((l) => setLookName(l ? l.profile[0].toUpperCase() + l.profile.slice(1) : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.key, look]);

  if (!p || !size) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar title="Crop" onBack={go.back} />
      </SafeAreaView>
    );
  }

  const saved = rec.crops[size.id];
  const rect = rects[size.id] ?? saved?.rect ?? startRect(p, size, marks);
  const stampAt = size.id in stamps ? stamps[size.id] : saved?.stampAt ?? null;
  const setRect = (r: Rect) => setRects((x) => ({ ...x, [size.id]: r }));
  const [ow, oh] = outputSize(size, p, rect);
  const zoom = zoomFactor(size, p, rect);
  const off = offTarget(rect, marks);
  const derived = madeFrom(f.settings.sizes, size.id);

  const save = async () => {
    await f.saveCrop(p, size, rect, { stampAt, look });
    setRects((x) => {
      const n = { ...x };
      delete n[size.id];
      return n;
    });
  };

  const stageW = wide ? width - 400 : width;
  const stageH = wide ? height - 140 : Math.max(260, height - 430);

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {sizes.map((s) => {
        const done = !!rec.crops[s.id];
        const on = s.id === size.id;
        return (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptic.tick();
              setSid(s.id);
            }}
            style={[st.chip, on ? { backgroundColor: ACCENT } : done ? { backgroundColor: C.greenDeep } : null]}
          >
            <Text style={{ color: on ? C.bg : done ? C.green : C.faint, fontSize: 13, fontWeight: on ? '800' : '600' }}>
              {s.name}
              {done ? ' ✓' : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const controls = (
    <View style={{ gap: 12 }}>
      {off ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: Math.abs(off[0]) < 0.004 && Math.abs(off[1]) < 0.004 ? C.green : C.orange }} />
          <Text style={{ color: C.sub, fontSize: 12 }}>{offText(off)}</Text>
        </View>
      ) : (
        <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center' }}>Mark the car in Review to line it up here.</Text>
      )}
      {marks?.car ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {PLACES.map((x) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              accessibilityState={{ selected: marks.place === x.id }}
              onPress={() => {
                haptic.tick();
                f.setPlace(p, x.id);
                setRect(placeOnCar(rect, { ...marks, place: x.id }));
              }}
              style={[st.tool, marks.place === x.id && { backgroundColor: C.tealDeep }]}
            >
              <Text style={{ color: marks.place === x.id ? ACCENT : C.text, fontSize: 13, fontWeight: '600' }}>{x.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Toggle on={look} label={look && lookName ? `Frame look · ${lookName}` : 'Frame look'} onPress={() => setLook((x) => !x)} />
        {stampAt ? <Toggle on={false} label="Put the date stamp back" onPress={() => setStamps((x) => ({ ...x, [size.id]: null }))} /> : null}
        <Toggle on={rec.skip.includes(size.id)} label={rec.skip.includes(size.id) ? `Skipped for ${size.name}` : `Skip for ${size.name}`} danger onPress={() => f.skipSize(p, size, !rec.skip.includes(size.id))} />
      </View>
      {zoom > 1.6 ? <Text style={{ color: C.orange, fontSize: 12 }}>Zoomed in {zoom.toFixed(1)}× here, so it may look a little soft.</Text> : null}
      <Text style={{ color: C.sub, fontSize: 12 }}>
        Saves at {ow} × {oh}
        {derived.length ? ` · ${derived.map((d) => d.name).join(', ')} saved with it` : ''}
      </Text>
      {saved ? (
        <Pressable accessibilityRole="button" onPress={() => f.removeCrop(p, size)} style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
          <Text style={{ color: C.red, fontSize: 15, fontWeight: '600' }}>Remove {size.name} crop</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const stage = (
    <Stage
      key={`${p.key}-${size.id}`}
      photo={{ id: p.id, w: p.w, h: p.h }}
      size={size}
      rect={rect}
      onRect={setRect}
      areaW={stageW}
      areaH={stageH}
      marks={marks}
      stamp={f.settings.stamp.on && size.stamp !== 'off' ? { text: stampText(p.t, f.settings.stamp.time), at: stampAt, px: stampPx(ow, oh), ow, oh } : null}
      onStamp={(at) => setStamps((x) => ({ ...x, [size.id]: at }))}
      derived={derived[0] ? derivedRect(p, rect, derived[0].ratio) : null}
    />
  );

  const bar = <TopBar title="Crop" onBack={go.back} backIcon="close" right={<Pill label={saved && !rects[size.id] ? 'Save again' : 'Save'} color={ACCENT} onPress={save} />} />;

  if (wide) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
        {bar}
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1, backgroundColor: C.photo, justifyContent: 'center' }}>{stage}</View>
          <ScrollView style={{ width: 380, flexGrow: 0 }} contentContainerStyle={{ paddingVertical: 16, gap: 16 }}>
            {chips}
            <View style={{ paddingHorizontal: 16 }}>{controls}</View>
          </ScrollView>
        </View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      {bar}
      <View style={{ paddingBottom: 10 }}>{chips}</View>
      <View style={{ backgroundColor: C.photo }}>{stage}</View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
        {controls}
      </ScrollView>
    </SafeAreaView>
  );
}

function offText(off: Pt) {
  const parts: string[] = [];
  if (Math.abs(off[0]) >= 0.004) parts.push(`${(Math.abs(off[0]) * 100).toFixed(1)}% ${off[0] < 0 ? 'left' : 'right'}`);
  if (Math.abs(off[1]) >= 0.004) parts.push(`${(Math.abs(off[1]) * 100).toFixed(1)}% ${off[1] < 0 ? 'high' : 'low'}`);
  return parts.length ? `Car ${parts.join(', ')} of its spot` : 'Car on its spot';
}

function Toggle({ on, label, onPress, danger }: { on: boolean; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      onPress={() => {
        haptic.tick();
        onPress();
      }}
      style={[st.chip, on && { backgroundColor: danger ? C.redDeep : C.tealDeep }]}
    >
      <Text style={{ color: on ? (danger ? C.red : ACCENT) : C.faint, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The crop: a frame the shape of the screen, with the photo underneath. Drag to move it, pinch to zoom.
 * The lock screen outline, thirds, the car's spot and the date stamp sit on top. Outside the frame is dimmed.
 */
function Stage({
  photo,
  size,
  rect,
  onRect,
  areaW,
  areaH,
  marks,
  stamp,
  onStamp,
  derived,
}: {
  photo: { id: string; w: number; h: number };
  size: Size;
  rect: Rect;
  onRect: (r: Rect) => void;
  areaW: number;
  areaH: number;
  marks: ReturnType<ReturnType<typeof useFrame>['rec']>['marks'];
  stamp: { text: string; at: Pt | null; px: number; ow: number; oh: number } | null;
  onStamp: (at: Pt) => void;
  derived: Rect | null;
}) {
  const full = useMemo(() => fullRect(photo, size.ratio), [photo, size.ratio]);
  const fw = Math.min(areaW - 32, (areaH - 16) * size.ratio);
  const fh = fw / size.ratio;
  const fx = (areaW - fw) / 2;
  const fy = (areaH - fh) / 2;
  // The photo at the size where the biggest crop fills the frame; zooming scales it from there.
  const cw = fw / full[2];
  const ch = (cw * photo.h) / photo.w;
  const hOf = (w: number) => (w * photo.w) / (size.ratio * photo.h);

  const x = useSharedValue(rect[0]);
  const y = useSharedValue(rect[1]);
  const w = useSharedValue(rect[2]);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const sw = useSharedValue(0);
  useEffect(() => {
    x.value = rect[0];
    y.value = rect[1];
    w.value = rect[2];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rect[0], rect[1], rect[2]]);

  const ratio = size.ratio;
  const pw = photo.w;
  const ph = photo.h;
  const commit = () => onRect([x.value, y.value, w.value, (w.value * pw) / (ratio * ph)]);
  const keep = () => {
    'worklet';
    const hh = (w.value * pw) / (ratio * ph);
    x.value = Math.min(Math.max(0, x.value), Math.max(0, 1 - w.value));
    y.value = Math.min(Math.max(0, y.value), Math.max(0, 1 - hh));
  };
  const pan = Gesture.Pan()
    .maxPointers(1)
    .onBegin(() => {
      sx.value = x.value;
      sy.value = y.value;
    })
    .onUpdate((e) => {
      const hh = (w.value * pw) / (ratio * ph);
      x.value = sx.value - (e.translationX * w.value) / fw;
      y.value = sy.value - (e.translationY * hh) / fh;
      keep();
    })
    .onEnd(() => scheduleOnRN(commit));
  const pinch = Gesture.Pinch()
    .onBegin(() => {
      sw.value = w.value;
      sx.value = x.value + w.value / 2;
      sy.value = y.value + (w.value * pw) / (ratio * ph) / 2;
    })
    .onUpdate((e) => {
      const nw = Math.min(full[2], Math.max(full[2] / 6, sw.value / e.scale));
      w.value = nw;
      x.value = sx.value - nw / 2;
      y.value = sy.value - (nw * pw) / (ratio * ph) / 2;
      keep();
    })
    .onEnd(() => scheduleOnRN(commit));

  const photoStyle = useAnimatedStyle(() => {
    const z = full[2] / w.value;
    return { transform: [{ translateX: -x.value * cw * z }, { translateY: -y.value * ch * z }, { scale: z }] };
  });

  // The date stamp, where it will land in the saved crop (drag it to move it on this photo).
  const spot = stamp ? (stamp.at ? { at: stamp.at, align: 'center' as const } : spotOf(size.stamp, stamp.ow, stamp.oh)) : null;
  const fontPx = stamp ? (stamp.px * fw) / stamp.ow : 0;
  const target = marks?.car ? marks.place : null;
  return (
    <View style={{ width: areaW, height: areaH, overflow: 'hidden', alignSelf: 'center' }}>
      <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View style={[{ position: 'absolute', left: fx, top: fy, width: cw, height: ch, transformOrigin: 'left top' }, photoStyle]}>
            <Photo assetId={photo.id} maxPx={3200} style={{ width: cw, height: ch }} />
            <MarksLayer marks={marks} w={cw} h={ch} />
          </Animated.View>
          {/* Outside the frame, dimmed. */}
          <View pointerEvents="none" style={[st.dim, { left: 0, top: 0, width: areaW, height: fy }]} />
          <View pointerEvents="none" style={[st.dim, { left: 0, top: fy + fh, width: areaW, height: areaH - fy - fh }]} />
          <View pointerEvents="none" style={[st.dim, { left: 0, top: fy, width: fx, height: fh }]} />
          <View pointerEvents="none" style={[st.dim, { left: fx + fw, top: fy, width: areaW - fx - fw, height: fh }]} />
          <View pointerEvents="none" style={{ position: 'absolute', left: fx, top: fy, width: fw, height: fh, borderWidth: 2, borderColor: C.text }}>
            <Guides size={size} w={fw - 4} h={fh - 4} />
            {target === 'center' ? <View style={{ position: 'absolute', left: (fw - 4) / 2, top: 0, bottom: 0, width: 1, backgroundColor: C.orange, opacity: 0.8 }} /> : null}
            {target === 'left' || target === 'right' ? (
              <View style={{ position: 'absolute', left: (fw - 4) * (target === 'left' ? 1 / 3 : 2 / 3) - 14, top: (fh - 4) * (2 / 3) - 14, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: C.orange }} />
            ) : null}
            {derived ? (
              <View
                style={{
                  position: 'absolute',
                  left: ((derived[0] - rect[0]) / rect[2]) * (fw - 4),
                  top: ((derived[1] - rect[1]) / rect[3]) * (fh - 4),
                  width: (derived[2] / rect[2]) * (fw - 4),
                  height: (derived[3] / rect[3]) * (fh - 4),
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: '#FFD23E',
                }}
              >
                <Text style={{ color: '#FFD23E', fontSize: 11, fontWeight: '700', margin: 4 }}>Desktop (saved with iPad)</Text>
              </View>
            ) : null}
          </View>
        </View>
      </GestureDetector>
      {spot && stamp ? <StampMark text={stamp.text} spot={spot} middle={!!stamp.at} fontPx={fontPx} frame={{ x: fx, y: fy, w: fw, h: fh }} onMove={onStamp} /> : null}
    </View>
  );
}

/** The date stamp on the crop. Drag it to move it on this photo. */
function StampMark({ text, spot, middle, fontPx, frame, onMove }: { text: string; spot: { at: Pt; align: 'left' | 'center' | 'right' }; middle: boolean; fontPx: number; frame: { x: number; y: number; w: number; h: number }; onMove: (at: Pt) => void }) {
  const [tw, setTw] = useState(0);
  const th = fontPx * 1.3;
  const ax = frame.x + spot.at[0] * frame.w;
  const ay = frame.y + spot.at[1] * frame.h;
  const left = spot.align === 'center' ? ax - tw / 2 : spot.align === 'right' ? ax - tw : ax;
  // A set spot is the bottom of the text; a dragged one is its middle.
  const top = middle ? ay - th / 2 : ay - th;
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const done = (ox: number, oy: number) => {
    const cx = left + tw / 2 + ox;
    const cy = top + th / 2 + oy;
    onMove([Math.min(0.97, Math.max(0.03, (cx - frame.x) / frame.w)), Math.min(0.97, Math.max(0.03, (cy - frame.y) / frame.h))]);
    dx.value = 0;
    dy.value = 0;
  };
  const drag = Gesture.Pan()
    .onUpdate((e) => {
      dx.value = e.translationX;
      dy.value = e.translationY;
    })
    .onEnd((e) => scheduleOnRN(done, e.translationX, e.translationY));
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: dx.value }, { translateY: dy.value }] }));
  return (
    <GestureDetector gesture={drag}>
      <Animated.View hitSlop={14} style={[{ position: 'absolute', left, top, paddingHorizontal: 2 }, style]} onLayout={(e) => setTw(e.nativeEvent.layout.width)}>
        <Text accessibilityLabel={`Date stamp, ${text}. Drag to move it.`} style={{ color: 'rgba(255,255,255,0.88)', fontSize: Math.max(7, fontPx), fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>
          {text}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

const st = StyleSheet.create({
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.line },
  tool: { flex: 1, height: 42, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)' },
});

