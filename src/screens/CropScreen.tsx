import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { Go } from '../../App';
import { assess, boatZone, zoneBar, type Flag } from '../checks';
import Guides from '../components/Guides';
import Loading, { count } from '../components/Loading';
import { MarksLayer } from '../components/Overlays';
import Photo from '../components/Photo';
import { TopBar } from '../components/ui';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { MOTION, timing } from '../motion';
import { carMiddle, clampRect, derivedRect, fullRect, madeFrom, offTarget, outputSize, pickable, placeOnCar, startRect, TARGET, zoomFactor } from '../sizes';
import { spotOf, stampPx, stampText } from '../stamp';
import { ACCENT, C } from '../theme';
import type { Marks, PhotoInfo, Place, Pt, Rect, Size, View as ViewKind } from '../types';

const PLACES: { id: Place; label: string }[] = [
  { id: 'center', label: 'Low center' },
  { id: 'left', label: 'Left corner' },
  { id: 'right', label: 'Right corner' },
];

type Marking = { kind: 'car' | 'boat'; pts: Pt[] } | null;

const TIPS = {
  side: ['Tap the front end of the car', 'Now tap the back end'],
  front: ['Tap the left headlight', 'Now the right headlight', 'Now the badge'],
  boat: ['Tap one end of the boat', 'Now the other end'],
};

/** The view you used last, so the next photo starts the same way. */
let lastView: ViewKind = 'front';

/**
 * Crop is the review: work through the photos you picked (or an album) one by one.
 * Crop for each size, mark the car and boat, then Reject, Memory or Save. Next moves on.
 */
export default function CropScreen({ go }: { go: Go }) {
  const f = useFrame();
  const list = f.workPhotos;
  const n = list.length;
  const i = Math.min(f.work?.index ?? 0, Math.max(0, n - 1));
  const p = list[i] ?? null;
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 && width > height;
  const sizes = pickable(f.settings.sizes);
  const rec = f.rec(p?.key ?? '');
  const [sid, setSid] = useState<string | undefined>(f.lastSize ?? undefined);
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [stamps, setStamps] = useState<Record<string, Pt | null>>({});
  const [look, setLook] = useState(f.settings.look.on);
  const [lookName, setLookName] = useState<string | null>(null);
  const [marking, setMarking] = useState<Marking>(null);
  const [view, setView] = useState<ViewKind>(lastView);
  // Draw a loading screen first: a big album takes a moment to lay out, and this shows it's coming.
  const [shown, setShown] = useState(false);
  // How far the car is from its spot while you're dragging (the feedback updates as you slide).
  const [live, setLive] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 60);
    return () => clearTimeout(t);
  }, []);
  const marks = rec.marks;

  // A new photo: start fresh, on the first size it doesn't have yet.
  useEffect(() => {
    setRects({});
    setStamps({});
    setMarking(null);
    setLive(null);
    // Stay on the size you were using (say iPad) instead of jumping back to the first one.
    const kept = sizes.find((s) => s.id === f.lastSize);
    setSid(kept?.id ?? sizes.find((s) => !rec.crops[s.id] && !rec.skip.includes(s.id))?.id ?? sizes[0]?.id);
    if (rec.marks?.view) setView(rec.marks.view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.key]);

  useEffect(() => {
    if (!p || !look) return setLookName(null);
    f.lookFor(p).then((l) => setLookName(l ? l.profile[0].toUpperCase() + l.profile.slice(1) : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.key, look]);

  // The size chip you picked, and what you're actually cropping: with "Desktop only" on iPad, that's Desktop.
  const chip = sizes.find((s) => s.id === sid) ?? sizes[0];
  const kids = chip ? madeFrom(f.settings.sizes, chip.id) : [];
  const only = f.desktopOnly && kids.length > 0;
  const size = only ? kids[0] : chip;
  if (!shown && p && f.work) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <Loading title={`Opening ${f.work.title}`} detail={`${count(n)} ${n === 1 ? 'photo' : 'photos'}${i > 0 ? ` · picking up at ${i + 1}` : ''}`} coverId={p.id} onCancel={go.back} />
      </SafeAreaView>
    );
  }
  if (!p || !size || !f.work) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar title="Crop" onBack={go.back} backIcon="close" />
        <Text style={{ color: C.sub, fontSize: 15, textAlign: 'center', marginTop: 40 }}>No photos here. Go back and pick some.</Text>
      </SafeAreaView>
    );
  }

  const saved = rec.crops[size.id];
  const rect = rects[size.id] ?? saved?.rect ?? startRect(p, size, marks);
  const stampAt = size.id in stamps ? stamps[size.id] : (saved?.stampAt ?? null);
  const setRect = (r: Rect) => {
    setLive(null);
    setRects((x) => ({ ...x, [size.id]: r }));
  };
  const [ow, oh] = outputSize(size, p, rect);
  const zoom = zoomFactor(size, p, rect);
  const settled = offTarget(rect, marks);
  const off: Pt | null = settled ? [live ?? settled[0], settled[1]] : null;
  const derived = madeFrom(f.settings.sizes, size.id);
  const flags = assess(marks, f.settings);
  const tracking = Object.values(f.tracking).some(Boolean);

  const save = async () => {
    haptic.tap();
    await f.saveCrop(p, size, rect, { stampAt, look });
    setRects((x) => {
      const c = { ...x };
      delete c[size.id];
      return c;
    });
  };
  // The date stamp, for any size: turning it on or off here changes that size's setting (Setup › sizes too).
  const stampOn = f.settings.stamp.on && size.stamp !== 'off';
  const setStampFor = (on: boolean) => {
    // Tall crops get it centered at the bottom, wide and square ones bottom right.
    const spot = size.stamp !== 'off' ? size.stamp : size.ratio < 1 ? 'bm' : 'br';
    f.setSettings({
      stamp: on ? { ...f.settings.stamp, on: true } : f.settings.stamp,
      sizes: f.settings.sizes.map((x) => (x.id === size.id ? { ...x, stamp: on ? spot : 'off' } : x)),
    });
  };
  // Fine zoom: 1× is the biggest crop the photo allows. Zooms around the middle, or around the car
  // when it's on its spot (so it stays centered).
  const full = fullRect(p, size.ratio);
  const zoomOf = (r: Rect) => full[2] / r[2];
  const zoomTo = (z: number) => {
    const nw = full[2] / Math.min(MAX_ZOOM, Math.max(1, z));
    const nh = (nw * p.w) / (size.ratio * p.h);
    const cm = carMiddle(marks);
    const onCar = cm && marks && off && Math.abs(off[0]) < SNAP;
    const nx = onCar ? cm[0] - TARGET[marks.place][0] * nw : rect[0] + rect[2] / 2 - nw / 2;
    setRect(clampRect([nx, rect[1] + rect[3] / 2 - nh / 2, nw, nh]));
  };
  const reset = () => {
    haptic.tick();
    setRect(startRect(p, size, marks));
    setStamps((x) => ({ ...x, [size.id]: null }));
  };

  // Marking the car and boat (taps on the photo place the points).
  const need = marking ? (marking.kind === 'boat' ? 2 : view === 'front' ? 3 : 2) : 0;
  const startMark = (kind: 'car' | 'boat') => {
    haptic.tap();
    setMarking((m) => (m?.kind === kind ? null : { kind, pts: [] }));
  };
  const onTap = (pt: Pt) => {
    if (!marking) return;
    haptic.tick();
    const pts = [...marking.pts, pt];
    if (pts.length < need) return setMarking({ ...marking, pts });
    const base: Marks = marks ?? { view, car: null, boat: null, place: view === 'front' ? 'right' : 'center', by: 'hand', lost: false };
    f.mark(p, { ...base, view, [marking.kind]: pts });
    setMarking(null);
  };
  const changeView = (v: ViewKind) => {
    if (v === view) return;
    haptic.tick();
    lastView = v;
    setView(v);
    setMarking(null);
    // A side view's car marks mean something else on a front view, so they go.
    if (marks) f.mark(p, { ...marks, view: v, car: null, place: v === 'front' ? 'right' : 'center' });
  };
  const tip = marking ? (marking.kind === 'boat' ? TIPS.boat : TIPS[view])[marking.pts.length] : null;

  const stageW = wide ? width - 400 : width;
  const stageH = wide ? height - 230 : Math.max(240, Math.min(height * 0.42, 440));

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 6, minHeight: 56 }}>
      <Pressable accessibilityRole="button" onPress={go.back} hitSlop={8} style={{ minWidth: 56, height: 44, justifyContent: 'center' }}>
        <Text style={{ color: C.sub, fontSize: 16, fontWeight: '600' }}>Done</Text>
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Text style={st.kicker} numberOfLines={1}>
          {f.work.title}
        </Text>
        <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>
          {i + 1} of {n}
        </Text>
      </View>
      <Pressable accessibilityRole="button" onPress={reset} hitSlop={8} style={{ minWidth: 56, height: 44, justifyContent: 'center', alignItems: 'flex-end' }}>
        <Text style={{ color: C.sub, fontSize: 16, fontWeight: '600' }}>Reset</Text>
      </Pressable>
    </View>
  );

  const chips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {sizes.map((s) => {
        const done = !!rec.crops[s.id];
        const on = s.id === chip.id;
        // A Desktop-only crop shows on the iPad chip too.
        const kidDone = !done && madeFrom(f.settings.sizes, s.id).some((d) => rec.crops[d.id]);
        return (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${s.name}${done ? ', saved' : ''}`}
            onPress={() => {
              haptic.tick();
              setSid(s.id);
              f.setLastSize(s.id);
            }}
            style={[st.chip, on ? { backgroundColor: ACCENT } : done ? { backgroundColor: C.greenDeep } : null]}
          >
            <Text style={{ color: on ? C.bg : done ? C.green : C.faint, fontSize: 13, fontWeight: on ? '800' : '600' }}>
              {s.name}
              {done ? ' ✓' : kidDone ? ` · ${madeFrom(f.settings.sizes, s.id).find((d) => rec.crops[d.id])?.name} ✓` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const status = marking ? (
    <View style={[st.card, { backgroundColor: C.tealDeep, flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
      <Ionicons name="finger-print-outline" size={20} color={ACCENT} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontSize: 15 }}>{tip}</Text>
        <Text style={{ color: C.sub, fontSize: 12 }}>Pinch to zoom in, drag to move around</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={() => setMarking(null)} hitSlop={8}>
        <Text style={{ color: ACCENT, fontSize: 15, fontWeight: '700' }}>Cancel</Text>
      </Pressable>
    </View>
  ) : (
    <Checks marks={marks} flags={flags} tracking={tracking} reason={rec.reason} verdict={rec.verdict} />
  );

  const markBar = <MarkBar view={view} onView={changeView} onMark={startMark} marks={marks} marking={marking} onClear={() => f.mark(p, null)} />;

  const controls = (
    <View style={{ gap: 12 }}>
      {off ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: onSpot(off) ? C.green : C.orange }} />
          <Text style={{ color: onSpot(off) ? C.green : C.text, fontSize: 14, fontWeight: '600' }}>{offText(off, marks?.place ?? 'center')}</Text>
        </View>
      ) : null}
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
        <Toggle on={stampOn} label={stampOn ? `Date on ${size.name} ✓` : `Add date to ${size.name}`} onPress={() => setStampFor(!stampOn)} />
        {stampAt ? <Toggle on={false} label="Put the date stamp back" onPress={() => setStamps((x) => ({ ...x, [size.id]: null }))} /> : null}
        {size.guide === 'vertical' || size.guide === 'ipad' ? <Toggle on={f.hideLock} label={f.hideLock ? 'Show lock screen' : 'Hide lock screen'} onPress={() => f.setHideLock(!f.hideLock)} /> : null}
        {kids.length ? (
          // On iPad: crop just for your PC (16:9), with no iPad copy.
          <Toggle on={only} label={only ? `${kids[0].name} only ✓` : `${kids[0].name} only`} onPress={() => f.setDesktopOnly(!only)} />
        ) : (
          <Toggle on={rec.skip.includes(size.id)} label={rec.skip.includes(size.id) ? `Skipped for ${size.name}` : `Skip for ${size.name}`} danger onPress={() => f.skipSize(p, size, !rec.skip.includes(size.id))} />
        )}
      </View>
      <ZoomSlider value={zoomOf(rect)} onChange={zoomTo} />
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
      hideLock={f.hideLock}
      onLive={setLive}
      rect={rect}
      onRect={setRect}
      areaW={stageW}
      areaH={stageH}
      marks={marks}
      pending={marking}
      onTap={marking ? onTap : null}
      stamp={stampOn ? { text: stampText(p.t, f.settings.stamp.time), at: stampAt, px: stampPx(ow, oh), ow, oh } : null}
      onStamp={(at) => setStamps((x) => ({ ...x, [size.id]: at }))}
      derived={derived[0] ? derivedRect(p, rect, derived[0].ratio) : null}
    />
  );

  const strip = <Strip list={list} index={i} onIndex={f.setWorkIndex} big={wide} />;

  const actions = (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Big
        label={rec.verdict === 'reject' ? 'Rejected' : 'Reject'}
        icon="close"
        fg={C.red}
        bg={rec.verdict === 'reject' ? '#5A2723' : C.redDeep}
        onPress={() => (rec.verdict === 'reject' ? f.keep(p) : go.page({ name: 'reject', key: p.key }))}
      />
      <Big
        label={rec.verdict === 'memory' ? 'Memory ✓' : 'Memory'}
        icon={rec.verdict === 'memory' ? 'heart' : 'heart-outline'}
        fg={C.purple}
        bg={rec.verdict === 'memory' ? '#45306A' : C.purpleDeep}
        onPress={async () => {
          const was = rec.verdict;
          await f.memory(p);
          if (was !== 'memory') f.next();
        }}
      />
      <Big label={saved && !rects[size.id] ? `${size.name} ✓` : `Save ${size.name}`} icon="checkmark" fg={C.bg} bg={ACCENT} onPress={save} strong grow={1.5} />
      <Big label="Next" icon="arrow-forward" fg={C.text} bg={C.card} onPress={f.next} grow={0.9} />
    </View>
  );

  if (wide) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, flexDirection: 'row' }} edges={['top', 'bottom', 'left', 'right']}>
        <View style={{ flex: 1, backgroundColor: C.photo }}>
          <View style={{ flex: 1, justifyContent: 'center' }}>{stage}</View>
          {strip}
        </View>
        <View style={{ width: 400, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.line }}>
          {header}
          <View style={{ paddingBottom: 6 }}>{chips}</View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
            {status}
            {markBar}
            {controls}
          </ScrollView>
          <View style={{ padding: 16, paddingTop: 8 }}>{actions}</View>
        </View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      {header}
      <View style={{ paddingBottom: 8 }}>{chips}</View>
      <View style={{ backgroundColor: C.photo }}>{stage}</View>
      {strip}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 12 }}>
        {status}
        {markBar}
        {controls}
      </ScrollView>
      <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>{actions}</View>
    </SafeAreaView>
  );
}

/**
 * The photos you're working through. Tap one to jump to it. Dots: red rejected, purple memory, green cropped.
 * Only the ones near you are drawn, so a 1,000-photo album opens quickly.
 */
function Strip({ list, index, onIndex, big }: { list: PhotoInfo[]; index: number; onIndex: (n: number) => void; big: boolean }) {
  const f = useFrame();
  const ref = useRef<FlatList<PhotoInfo>>(null);
  const w = big ? 120 : 60;
  const h = big ? 80 : 44;
  const step = w + 8;
  useEffect(() => {
    ref.current?.scrollToOffset({ offset: Math.max(0, index * step - step * 2), animated: true });
  }, [index, step]);
  return (
    <FlatList
      ref={ref}
      horizontal
      data={list}
      keyExtractor={(q) => q.key}
      showsHorizontalScrollIndicator={false}
      style={{ maxHeight: h + 24, flexGrow: 0, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 12 }}
      getItemLayout={(_, k) => ({ length: step, offset: 12 + step * k, index: k })}
      initialScrollIndex={Math.max(0, index - 2)}
      initialNumToRender={14}
      maxToRenderPerBatch={10}
      windowSize={5}
      removeClippedSubviews
      renderItem={({ item: q, index: k }) => {
        const r = f.rec(q.key);
        const dot = r.verdict === 'reject' ? C.red : r.verdict === 'memory' ? C.purple : Object.keys(r.crops).length ? C.green : null;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Photo ${k + 1}`}
            onPress={() => {
              haptic.tick();
              onIndex(k);
            }}
            style={{ width: w, height: h, marginRight: 8, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: k === index ? ACCENT : 'transparent', opacity: k === index ? 1 : 0.7 }}
          >
            <Photo assetId={q.id} maxPx={big ? 300 : 160} style={{ width: '100%', height: '100%' }} />
            {dot ? <View style={{ position: 'absolute', right: 4, top: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} /> : null}
          </Pressable>
        );
      }}
      extraData={[index, f.state.photos]}
    />
  );
}

/** What Frame measured: boat distance and car angle (front), or the boat lining up (side). */
function Checks({ marks, flags, tracking, reason, verdict }: { marks: Marks | null; flags: Flag[]; tracking: boolean; reason: string | null; verdict: 'memory' | 'reject' | null }) {
  if (tracking && (!marks || marks.by === 'track'))
    return (
      <View style={[st.card, { flexDirection: 'row', gap: 10, alignItems: 'center' }]}>
        <Ionicons name="sync-outline" size={18} color={ACCENT} />
        <Text style={{ color: C.text, fontSize: 14, flex: 1 }}>Following the car and boat through this shoot…</Text>
      </View>
    );
  if (!marks)
    return (
      <View style={[st.card, { flexDirection: 'row', gap: 10, alignItems: 'center' }]}>
        <Ionicons name="information-circle-outline" size={18} color={C.sub} />
        <Text style={{ color: C.sub, fontSize: 14, lineHeight: 19, flex: 1 }}>{verdict === 'reject' && reason ? reason : 'Mark the car and boat once, and Frame follows them through the rest of the shoot.'}</Text>
      </View>
    );
  const far = flags.find((x) => x.kind === 'boatFar');
  const turn = flags.find((x) => x.kind === 'carTurn');
  const boatOff = flags.find((x) => x.kind === 'boatOff');
  return (
    <View style={[st.card, { gap: 10 }]}>
      {far ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ color: far.bad ? C.red : C.green, fontSize: 15, fontWeight: '700' }}>{boatZone(far.value, far.limit) === 'close' ? 'Close · best detail' : boatZone(far.value, far.limit) === 'middle' ? 'Middle' : 'Too far'}</Text>
            <Text style={{ color: C.sub, fontSize: 13 }}>boat {Math.round(far.value * 10) / 10}% of frame</Text>
          </View>
          <View style={{ height: 8, borderRadius: 4, flexDirection: 'row', overflow: 'hidden' }}>
            <View style={{ flex: 1, backgroundColor: C.green }} />
            <View style={{ flex: 1, backgroundColor: C.greenDeep }} />
            <View style={{ flex: 1, backgroundColor: C.redDeep }} />
            <View style={{ position: 'absolute', left: `${zoneBar(far.value, far.limit) * 100}%`, top: -3, width: 4, height: 14, marginLeft: -2, borderRadius: 2, backgroundColor: C.text }} />
          </View>
        </View>
      ) : null}
      {turn ? <Line ok={!turn.bad} text={turn.text} /> : null}
      {boatOff ? <Line ok={!boatOff.bad} text={boatOff.text} /> : null}
      {!far && !turn && !boatOff ? <Text style={{ color: C.sub, fontSize: 14 }}>{marks.view === 'front' ? 'Mark the boat to see how far down the river it is.' : 'Mark the boat to see if it lines up with the car.'}</Text> : null}
      {marks.by === 'track' ? (
        <Text style={{ color: marks.lost ? C.orange : C.sub, fontSize: 12 }}>{marks.lost ? 'Lost the car or boat on this one. Mark it again to fix it (the photos after it follow).' : 'Followed from the photo you marked'}</Text>
      ) : null}
    </View>
  );
}

function Line({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <Ionicons name={ok ? 'checkmark-circle' : 'alert-circle'} size={18} color={ok ? C.green : C.red} />
      <Text style={{ color: ok ? C.text : C.red, fontSize: 14, flex: 1 }}>{text}</Text>
    </View>
  );
}

function MarkBar({ view, onView, onMark, marks, marking, onClear }: { view: ViewKind; onView: (v: ViewKind) => void; onMark: (k: 'car' | 'boat') => void; marks: Marks | null; marking: Marking; onClear: () => void }) {
  const seg = (v: ViewKind, label: string) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: view === v }} onPress={() => onView(v)} style={[st.seg, view === v && { backgroundColor: C.line }]}>
      <Text style={{ color: view === v ? C.text : C.sub, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  const tool = (kind: 'car' | 'boat', label: string, icon: React.ComponentProps<typeof Ionicons>['name'], color: string) => {
    const has = !!marks?.[kind]?.length;
    const on = marking?.kind === kind;
    return (
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onMark(kind)} style={[st.tool, { flexDirection: 'row', gap: 6 }, on && { backgroundColor: C.tealDeep }]}>
        <Ionicons name={icon} size={18} color={color} />
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>{has ? `${label} ✓` : label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', backgroundColor: C.card, borderRadius: 12, padding: 3 }}>
        {seg('side', 'Side view')}
        {seg('front', 'Front view')}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {tool('car', view === 'front' ? 'Lights + badge' : 'Car ends', 'car-outline', C.teal)}
        {tool('boat', 'Boat ends', 'boat-outline', C.blue)}
        {marks ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear marks" onPress={onClear} style={[st.tool, { flex: 0, paddingHorizontal: 14 }]}>
            <Ionicons name="trash-outline" size={18} color={C.sub} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Big({ label, icon, fg, bg, onPress, strong, grow = 1 }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; fg: string; bg: string; onPress: () => void; strong?: boolean; grow?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [{ flex: grow, height: 72, borderRadius: 18, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4, opacity: pressed ? 0.8 : 1 }]}
    >
      <Ionicons name={icon} size={22} color={fg} />
      <Text style={{ color: fg, fontSize: 13, fontWeight: strong ? '800' : '700' }} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
    </Pressable>
  );
}

/** How far the zoom slider goes (6× the biggest crop, the same as pinching). */
const MAX_ZOOM = 6;

/**
 * Fine zoom: a slider (slow and smooth: it moves on a curve, so small zooms get most of the track),
 * plus − and + for tiny steps (half a percent each). Shows the zoom as you go.
 */
function ZoomSlider({ value, onChange }: { value: number; onChange: (z: number) => void }) {
  const [w, setW] = useState(0);
  const toT = (z: number) => Math.log(z) / Math.log(MAX_ZOOM);
  const toZ = (t: number) => Math.pow(MAX_ZOOM, Math.min(1, Math.max(0, t)));
  const t = toT(value);
  const startT = useSharedValue(0);
  const width = useSharedValue(0);
  useEffect(() => {
    width.value = w;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w]);
  const move = (nt: number) => onChange(toZ(nt));
  const drag = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      startT.value = width.value ? e.x / width.value : 0;
      scheduleOnRN(move, startT.value);
    })
    .onUpdate((e) => {
      if (!width.value) return;
      scheduleOnRN(move, startT.value + e.translationX / width.value);
    });
  const step = (k: number) => {
    haptic.tick();
    onChange(value * k);
  };
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>ZOOM</Text>
        <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>{value.toFixed(2)}×</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out a little" onPress={() => step(1 / 1.005)} style={st.zoomBtn}>
          <Ionicons name="remove" size={20} color={C.text} />
        </Pressable>
        <GestureDetector gesture={drag}>
          <View
            accessibilityRole="adjustable"
            accessibilityLabel="Zoom"
            accessibilityValue={{ text: `${value.toFixed(2)} times` }}
            onLayout={(e) => setW(e.nativeEvent.layout.width)}
            style={{ flex: 1, height: 44, justifyContent: 'center' }}
          >
            <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line }}>
              <View style={{ width: `${t * 100}%`, height: 6, borderRadius: 3, backgroundColor: ACCENT }} />
            </View>
            <View style={{ position: 'absolute', left: Math.max(0, t * w - 13), width: 26, height: 26, borderRadius: 13, backgroundColor: C.text, borderWidth: 3, borderColor: ACCENT }} />
          </View>
        </GestureDetector>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in a little" onPress={() => step(1.005)} style={st.zoomBtn}>
          <Ionicons name="add" size={20} color={C.text} />
        </Pressable>
      </View>
    </View>
  );
}

/** The car within this much (of the crop's width) of its spot snaps onto it. */
const SNAP = 0.01;

const onSpot = (off: Pt) => Math.abs(off[0]) < 0.0005 && Math.abs(off[1]) < 0.004;

/** "Car 0.7% left of the middle" while you slide; "Car centered" once it's on. */
function offText(off: Pt, place: Place) {
  const where = place === 'center' ? 'the middle' : 'the thirds line';
  const parts: string[] = [];
  if (Math.abs(off[0]) >= 0.0005) parts.push(`${(Math.abs(off[0]) * 100).toFixed(1)}% ${off[0] < 0 ? 'left' : 'right'} of ${where}`);
  if (Math.abs(off[1]) >= 0.004) parts.push(`${(Math.abs(off[1]) * 100).toFixed(1)}% ${off[1] < 0 ? 'high' : 'low'}`);
  if (parts.length) return `Car ${parts.join(', ')}`;
  return place === 'center' ? 'Car centered' : 'Car on its corner spot';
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
  hideLock,
  onLive,
  rect,
  onRect,
  areaW,
  areaH,
  marks,
  pending,
  onTap,
  stamp,
  onStamp,
  derived,
}: {
  photo: { id: string; w: number; h: number };
  size: Size;
  hideLock: boolean;
  /** While you drag: how far the car is from its spot (0–1 of the crop, minus is left). */
  onLive?: (dx: number) => void;
  rect: Rect;
  onRect: (r: Rect) => void;
  areaW: number;
  areaH: number;
  marks: Marks | null;
  pending: Marking;
  /** While marking: taps place points (in photo coordinates) instead of moving the crop. */
  onTap: ((pt: Pt) => void) | null;
  stamp: { text: string; at: Pt | null; px: number; ow: number; oh: number } | null;
  onStamp: (at: Pt) => void;
  derived: Rect | null;
}) {
  const full = useMemo(() => fullRect(photo, size.ratio), [photo, size.ratio]);
  // With a Desktop outline (iPad crops), leave room beside the frame so the whole outline shows.
  const spread = derived ? Math.max(1, derived[2] / rect[2]) : 1;
  const fw = Math.min((areaW - 32) / spread, (areaH - 16) * size.ratio);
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
  const marking = !!onTap;
  const tapAt = (px: number, py: number) => onTap?.([Math.min(1, Math.max(0, px)), Math.min(1, Math.max(0, py))]);

  // The car's spot: its middle dot snaps onto the target line when you slide it close (within 1%),
  // and stays there while you slide up and down. Pull further sideways to break free.
  const car = carMiddle(marks);
  const cx0 = car ? car[0] : -1;
  const tx = marks?.car ? TARGET[marks.place][0] : 0.5;
  const hasCar = !!car;
  const snapped = useSharedValue(0);
  const lastLive = useSharedValue(-999);
  const tick = () => haptic.tick();
  const live = (dx: number) => onLive?.(dx);
  const snapX = () => {
    'worklet';
    if (!hasCar) return;
    const dx = (cx0 - x.value) / w.value - tx;
    const near = Math.abs(dx) < SNAP;
    if (near) x.value = cx0 - tx * w.value;
    if (near && !snapped.value) scheduleOnRN(tick);
    snapped.value = near ? 1 : 0;
  };
  const report = () => {
    'worklet';
    if (!hasCar) return;
    const dx = Math.round(((cx0 - x.value) / w.value - tx) * 1000) / 1000;
    if (dx !== lastLive.value) {
      lastLive.value = dx;
      scheduleOnRN(live, dx);
    }
  };
  // While marking, pinch and drag zoom a magnifier over the whole picture (the crop itself doesn't move),
  // so you can get right up to the back of the car. It goes back to normal when you're done marking.
  const vz = useSharedValue(1);
  const vx = useSharedValue(0);
  const vy = useSharedValue(0);
  const v0 = useSharedValue({ z: 1, x: 0, y: 0, fx: 0, fy: 0 });
  useEffect(() => {
    if (marking) return;
    vz.value = withTiming(1, timing(MOTION.base));
    vx.value = withTiming(0, timing(MOTION.base));
    vy.value = withTiming(0, timing(MOTION.base));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marking]);
  const keepView = () => {
    'worklet';
    vx.value = Math.min(0, Math.max(areaW - areaW * vz.value, vx.value));
    vy.value = Math.min(0, Math.max(areaH - areaH * vz.value, vy.value));
  };
  const viewStyle = useAnimatedStyle(() => ({ transform: [{ translateX: vx.value }, { translateY: vy.value }, { scale: vz.value }] }));
  const lookPan = Gesture.Pan()
    .enabled(marking)
    .minDistance(10)
    .onBegin(() => {
      v0.value = { z: vz.value, x: vx.value, y: vy.value, fx: 0, fy: 0 };
    })
    .onUpdate((e) => {
      vx.value = v0.value.x + e.translationX;
      vy.value = v0.value.y + e.translationY;
      keepView();
    });
  const lookPinch = Gesture.Pinch()
    .enabled(marking)
    .onBegin((e) => {
      v0.value = { z: vz.value, x: vx.value, y: vy.value, fx: e.focalX, fy: e.focalY };
    })
    .onUpdate((e) => {
      const z = Math.min(8, Math.max(1, v0.value.z * e.scale));
      // Zoom around where your fingers are.
      vx.value = v0.value.fx - ((v0.value.fx - v0.value.x) * z) / v0.value.z;
      vy.value = v0.value.fy - ((v0.value.fy - v0.value.y) * z) / v0.value.z;
      vz.value = z;
      keepView();
    });
  const tap = Gesture.Tap()
    .enabled(marking)
    .maxDuration(400)
    .onEnd((e) => {
      // Undo the magnifier, then map through the frame (works outside the frame too).
      const px = (e.x - vx.value) / vz.value;
      const py = (e.y - vy.value) / vz.value;
      const hh = (w.value * pw) / (ratio * ph);
      scheduleOnRN(tapAt, x.value + ((px - fx) * w.value) / fw, y.value + ((py - fy) * hh) / fh);
    });
  const pan = Gesture.Pan()
    .enabled(!marking)
    .maxPointers(1)
    .onBegin(() => {
      sx.value = x.value;
      sy.value = y.value;
    })
    .onUpdate((e) => {
      const hh = (w.value * pw) / (ratio * ph);
      x.value = sx.value - (e.translationX * w.value) / fw;
      y.value = sy.value - (e.translationY * hh) / fh;
      snapX();
      keep();
      report();
    })
    .onEnd(() => scheduleOnRN(commit));
  const pinch = Gesture.Pinch()
    .enabled(!marking)
    .onBegin(() => {
      sw.value = w.value;
      sx.value = x.value + w.value / 2;
      sy.value = y.value + (w.value * pw) / (ratio * ph) / 2;
    })
    .onUpdate((e) => {
      const nw = Math.min(full[2], Math.max(full[2] / 6, sw.value / e.scale));
      w.value = nw;
      // Snapped on its spot: zoom around the car so it stays there.
      x.value = snapped.value && hasCar ? cx0 - tx * nw : sx.value - nw / 2;
      y.value = sy.value - (nw * pw) / (ratio * ph) / 2;
      keep();
      report();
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
      <GestureDetector gesture={Gesture.Race(Gesture.Simultaneous(pan, pinch, lookPan, lookPinch), tap)}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: 'left top' }, viewStyle]}>
            <Animated.View style={[{ position: 'absolute', left: fx, top: fy, width: cw, height: ch, transformOrigin: 'left top' }, photoStyle]}>
              <Photo assetId={photo.id} maxPx={3200} style={{ width: cw, height: ch }} />
              <MarksLayer marks={marks} w={cw} h={ch} pending={pending} />
            </Animated.View>
            {/* Outside the frame, dimmed. */}
            <View pointerEvents="none" style={[st.dim, { left: 0, top: 0, width: areaW, height: fy }]} />
            <View pointerEvents="none" style={[st.dim, { left: 0, top: fy + fh, width: areaW, height: areaH - fy - fh }]} />
            <View pointerEvents="none" style={[st.dim, { left: 0, top: fy, width: fx, height: fh }]} />
            <View pointerEvents="none" style={[st.dim, { left: fx + fw, top: fy, width: areaW - fx - fw, height: fh }]} />
            <View pointerEvents="none" style={{ position: 'absolute', left: fx, top: fy, width: fw, height: fh, borderWidth: 2, borderColor: C.text }}>
              <Guides size={size} w={fw - 4} h={fh - 4} lockscreen={!hideLock} />
              {target === 'center' ? <View style={{ position: 'absolute', left: (fw - 4) / 2, top: 0, bottom: 0, width: 1, backgroundColor: C.orange, opacity: 0.8 }} /> : null}
              {target === 'left' || target === 'right' ? (
                <View
                  style={{
                    position: 'absolute',
                    left: (fw - 4) * (target === 'left' ? 1 / 3 : 2 / 3) - 14,
                    top: (fh - 4) * (2 / 3) - 14,
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    borderWidth: 2,
                    borderStyle: 'dashed',
                    borderColor: C.orange,
                  }}
                />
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
          </Animated.View>
        </View>
      </GestureDetector>
      {spot && stamp && !marking ? <StampMark text={stamp.text} spot={spot} middle={!!stamp.at} fontPx={fontPx} frame={{ x: fx, y: fy, w: fw, h: fh }} onMove={onStamp} /> : null}
    </View>
  );
}

/** The date stamp on the crop. Drag it to move it on this photo. */
function StampMark({
  text,
  spot,
  middle,
  fontPx,
  frame,
  onMove,
}: {
  text: string;
  spot: { at: Pt; align: 'left' | 'center' | 'right' };
  middle: boolean;
  fontPx: number;
  frame: { x: number; y: number; w: number; h: number };
  onMove: (at: Pt) => void;
}) {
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
        <Text
          accessibilityLabel={`Date stamp, ${text}. Drag to move it.`}
          style={{ color: 'rgba(255,255,255,0.88)', fontSize: Math.max(7, fontPx), fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}
        >
          {text}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

const st = StyleSheet.create({
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.line },
  kicker: { color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14 },
  seg: { flex: 1, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tool: { flex: 1, height: 44, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)' },
  zoomBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
});
