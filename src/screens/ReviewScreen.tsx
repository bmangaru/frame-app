import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { Go } from '../../App';
import { assess, boatZone, zoneBar, type Flag } from '../checks';
import { MarksLayer } from '../components/Overlays';
import Photo from '../components/Photo';
import { Button, IconButton } from '../components/ui';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { FLICK, settleDuration, timing } from '../motion';
import { sessionTitle } from '../sessions';
import { pickable } from '../sizes';
import { ACCENT, C } from '../theme';
import type { Marks, PhotoInfo, Pt, View as ViewKind } from '../types';

type Marking = { kind: 'car' | 'boat'; pts: Pt[] } | null;

const TIPS = {
  side: ['Tap the front end of the car', 'Now tap the back end'],
  front: ['Tap the left headlight', 'Now the right headlight', 'Now the badge'],
  boat: ['Tap one end of the boat', 'Now the other end'],
};

/** The view you used last, so the next photo starts the same way. */
let lastView: ViewKind = 'front';

export default function ReviewScreen({ go, focus }: { go: Go; focus: { key: string; n: number } | null }) {
  const f = useFrame();
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 && width > height;
  const session = f.session;
  const list = session?.photos ?? [];
  const [index, setIndex] = useState(0);
  const [marking, setMarking] = useState<Marking>(null);
  const [view, setView] = useState<ViewKind>(lastView);

  // Jump to a photo picked elsewhere (session grid, find, share button).
  useEffect(() => {
    if (!focus) return;
    const s = f.sessions.find((x) => x.photos.some((p) => p.key === focus.key));
    if (!s) return;
    if (s.id !== session?.id) f.pickSession(s.id);
    setIndex(s.photos.findIndex((p) => p.key === focus.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // A different shoot: start at its first photo.
  const sid = session?.id;
  const prevSid = useRef(sid);
  useEffect(() => {
    if (prevSid.current !== sid && !(focus && session?.photos.some((p) => p.key === focus.key))) setIndex(0);
    prevSid.current = sid;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid]);

  const i = Math.min(index, Math.max(0, list.length - 1));
  const photo = list[i] ?? null;
  const rec = photo ? f.rec(photo.key) : null;
  useEffect(() => {
    setMarking(null);
    if (rec?.marks?.view) setView(rec.marks.view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.key]);

  if (f.access !== 'full' && f.access !== 'limited') return <AccessGate />;
  if (!session || !photo || !rec) return <Empty go={go} />;

  const flags = assess(rec.marks, f.settings);
  const setMarks = (m: Marks | null) => f.mark(photo, m);
  const startMark = (kind: 'car' | 'boat') => {
    haptic.tap();
    setMarking({ kind, pts: [] });
  };
  const need = marking ? (marking.kind === 'boat' ? 2 : view === 'front' ? 3 : 2) : 0;
  const onTap = (pt: Pt) => {
    if (!marking) return;
    haptic.tick();
    const pts = [...marking.pts, pt];
    if (pts.length < need) return setMarking({ ...marking, pts });
    const base: Marks = rec.marks ?? { view, car: null, boat: null, place: view === 'front' ? 'right' : 'center', by: 'hand', lost: false };
    setMarks({ ...base, view, [marking.kind]: pts });
    setMarking(null);
  };
  const changeView = (v: ViewKind) => {
    if (v === view) return;
    haptic.tick();
    lastView = v;
    setView(v);
    setMarking(null);
    // A side view's car marks mean something else on a front view, so they go.
    if (rec.marks) setMarks({ ...rec.marks, view: v, car: null, place: v === 'front' ? 'right' : 'center' });
  };
  const tip = marking ? (marking.kind === 'boat' ? TIPS.boat : TIPS[view])[marking.pts.length] : null;

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Pick another shoot" onPress={() => go.sheet({ name: 'sessions' })} style={{ flex: 1, gap: 2 }} hitSlop={6}>
        <Text style={st.kicker} numberOfLines={1}>
          {session.id === f.sessions[0]?.id ? 'Latest shoot · ' : 'Shoot · '}
          {sessionTitle(session.start, Date.now())} <Ionicons name="chevron-down" size={12} color={C.sub} />
        </Text>
        <Text style={st.title}>
          {i + 1} of {list.length}
        </Text>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <IconButton name="grid-outline" label="This shoot" onPress={() => go.page({ name: 'session', id: session.id })} />
        <IconButton name="search-outline" label="Find by date" onPress={() => go.sheet({ name: 'find' })} />
        <IconButton name="settings-outline" label="Setup" onPress={() => go.page({ name: 'setup' })} />
      </View>
    </View>
  );

  const pager = (
    <Pager
      key={session.id}
      list={list}
      index={i}
      onIndex={(n) => setIndex(n)}
      marking={!!marking}
      onTap={onTap}
      maxW={wide ? width - 400 : width}
      maxH={wide ? height - 160 : Math.min(height * 0.42, 420)}
      overlay={(w, h) => <MarksLayer marks={rec.marks} w={w} h={h} pending={marking} />}
      badge={rec.verdict}
    />
  );

  const panel = (
    <View style={{ gap: 12 }}>
      <Saved photo={photo} go={go} />
      {marking ? (
        <View style={[st.card, { backgroundColor: C.tealDeep, flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <Ionicons name="finger-print-outline" size={20} color={ACCENT} />
          <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{tip}</Text>
          <Pressable accessibilityRole="button" onPress={() => setMarking(null)} hitSlop={8}>
            <Text style={{ color: ACCENT, fontSize: 15, fontWeight: '700' }}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <Status photo={photo} flags={flags} tracking={!!f.tracking[session.id]} index={i} />
      )}
      <MarkBar view={view} onView={changeView} onMark={startMark} marks={rec.marks} marking={marking} onClear={() => setMarks(null)} />
    </View>
  );

  const actions = (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Big
        label={rec.verdict === 'reject' ? 'Rejected' : 'Reject'}
        icon="close"
        fg={C.red}
        bg={rec.verdict === 'reject' ? '#5A2723' : C.redDeep}
        onPress={() => (rec.verdict === 'reject' ? f.keep(photo) : go.page({ name: 'reject', key: photo.key }))}
      />
      <Big label={rec.verdict === 'memory' ? 'Memory ✓' : 'Memory'} icon={rec.verdict === 'memory' ? 'heart' : 'heart-outline'} fg={C.purple} bg={rec.verdict === 'memory' ? '#45306A' : C.purpleDeep} onPress={() => f.memory(photo)} />
      <Big label="Crop" icon="crop" fg={C.bg} bg={ACCENT} onPress={() => go.page({ name: 'crop', key: photo.key })} strong />
    </View>
  );

  if (wide) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, flexDirection: 'row' }} edges={['top', 'bottom', 'left', 'right']}>
        <View style={{ flex: 1, backgroundColor: C.photo }}>
          <View style={{ flex: 1, justifyContent: 'center' }}>{pager}</View>
          <Strip list={list} index={i} onIndex={setIndex} />
        </View>
        <View style={{ width: 380, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.line }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
            {header}
            {panel}
          </ScrollView>
          <View style={{ padding: 20, paddingTop: 8 }}>{actions}</View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 }}>{header}</View>
      <View style={{ backgroundColor: C.photo }}>{pager}</View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 12 }}>
        {panel}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>{actions}</View>
    </SafeAreaView>
  );
}

/** The photo, swiped left and right for the next one. While marking, taps place marks instead. */
function Pager({
  list,
  index,
  onIndex,
  marking,
  onTap,
  maxW,
  maxH,
  overlay,
  badge,
}: {
  list: PhotoInfo[];
  index: number;
  onIndex: (n: number) => void;
  marking: boolean;
  onTap: (p: Pt) => void;
  maxW: number;
  maxH: number;
  overlay: (w: number, h: number) => React.ReactNode;
  badge: 'memory' | 'reject' | null;
}) {
  const p = list[index];
  const aspect = p.w / p.h;
  const w = Math.min(maxW, maxH * aspect);
  const h = w / aspect;
  const tx = useSharedValue(0);
  const go = (dir: 1 | -1) => {
    onIndex(index + dir);
    haptic.tick();
  };
  useEffect(() => {
    tx.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const canNext = index < list.length - 1;
  const canPrev = index > 0;
  const pan = Gesture.Pan()
    .enabled(!marking)
    .activeOffsetX([-12, 12])
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      const edge = (e.translationX < 0 && !canNext) || (e.translationX > 0 && !canPrev);
      tx.value = edge ? e.translationX * 0.25 : e.translationX;
    })
    .onEnd((e) => {
      const dir = e.translationX < 0 ? 1 : -1;
      const ok = dir === 1 ? canNext : canPrev;
      const far = Math.abs(e.translationX) > maxW * 0.22 || Math.abs(e.velocityX) > FLICK;
      if (ok && far && Math.sign(e.velocityX || e.translationX) === -dir) {
        const target = -dir * maxW;
        tx.value = withTiming(target, timing(settleDuration(target - tx.value, e.velocityX)), (done) => {
          if (done) scheduleOnRN(go, dir);
        });
      } else {
        tx.value = withTiming(0, timing(settleDuration(tx.value, e.velocityX)));
      }
    });
  const tap = Gesture.Tap()
    .enabled(marking)
    .maxDuration(400)
    .onEnd((e) => {
      scheduleOnRN(onTap, [Math.min(1, Math.max(0, e.x / w)), Math.min(1, Math.max(0, e.y / h))] as Pt);
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }] }));

  return (
    <View style={{ height: maxH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <GestureDetector gesture={Gesture.Exclusive(tap, pan)}>
        <Animated.View style={[{ width: w, height: h }, style]}>
          <Photo assetId={p.id} maxPx={2400} style={{ width: w, height: h }} />
          {overlay(w, h)}
          {badge ? (
            <View style={[st.badge, { backgroundColor: badge === 'memory' ? C.purpleDeep : C.redDeep }]}>
              <Text style={{ color: badge === 'memory' ? C.purple : C.red, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 }}>{badge === 'memory' ? 'MEMORY' : 'REJECTED'}</Text>
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** iPad: the shoot's photos along the bottom. */
function Strip({ list, index, onIndex }: { list: PhotoInfo[]; index: number; onIndex: (n: number) => void }) {
  const f = useFrame();
  const ref = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    ref.current?.scrollTo({ x: Math.max(0, index * 128 - 300), animated: true });
  }, [index]);
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 104, backgroundColor: C.bg }} contentContainerStyle={{ gap: 8, padding: 12 }}>
      {list.map((p, n) => {
        const r = f.rec(p.key);
        const dot = r.verdict === 'reject' ? C.red : r.verdict === 'memory' ? C.purple : Object.keys(r.crops).length ? C.green : null;
        return (
          <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`Photo ${n + 1}`} onPress={() => onIndex(n)} style={{ width: 120, height: 80, borderRadius: 10, overflow: 'hidden', borderWidth: 3, borderColor: n === index ? ACCENT : 'transparent' }}>
            <Photo assetId={p.id} maxPx={300} style={{ width: '100%', height: '100%' }} />
            {dot ? <View style={{ position: 'absolute', right: 6, top: 6, width: 14, height: 14, borderRadius: 7, backgroundColor: dot }} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Which sizes this photo already has a crop for. Tap one to crop for it. */
function Saved({ photo, go }: { photo: PhotoInfo; go: Go }) {
  const f = useFrame();
  const r = f.rec(photo.key);
  const sizes = pickable(f.settings.sizes);
  return (
    <View style={{ gap: 8 }}>
      <Text style={st.label}>SAVED FOR</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {sizes.map((s) => {
          const done = !!r.crops[s.id];
          const skipped = r.skip.includes(s.id);
          const plus = f.settings.sizes.filter((d) => d.from === s.id && !d.hidden && r.crops[d.id]).map((d) => d.name);
          return (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`${s.name}${done ? ', saved' : skipped ? ', skipped' : ''}`}
              onPress={() => go.page({ name: 'crop', key: photo.key, size: s.id })}
              style={[st.chip, done ? { backgroundColor: C.greenDeep } : null]}
            >
              {done ? <Ionicons name="checkmark" size={14} color={C.green} /> : skipped ? <Ionicons name="close" size={14} color={C.sub} /> : null}
              <Text style={{ color: done ? C.green : C.sub, fontSize: 13, fontWeight: '600' }}>{[s.name, ...plus].join(' + ')}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** What Frame measured: boat distance and car angle (front), or the boat lining up (side). */
function Status({ photo, flags, tracking, index }: { photo: PhotoInfo; flags: Flag[]; tracking: boolean; index: number }) {
  const f = useFrame();
  const r = f.rec(photo.key);
  const m = r.marks;
  if (tracking && (!m || m.by === 'track'))
    return (
      <View style={[st.card, { flexDirection: 'row', gap: 10, alignItems: 'center' }]}>
        <Ionicons name="sync-outline" size={18} color={ACCENT} />
        <Text style={{ color: C.text, fontSize: 14, flex: 1 }}>Following the car and boat through this shoot…</Text>
      </View>
    );
  if (!m)
    return (
      <View style={[st.card, { flexDirection: 'row', gap: 10, alignItems: 'center' }]}>
        <Ionicons name="information-circle-outline" size={18} color={C.sub} />
        <Text style={{ color: C.sub, fontSize: 14, lineHeight: 19, flex: 1 }}>
          {r.reason ? r.reason : 'Mark the car and boat once, and Frame follows them through the rest of the shoot.'}
        </Text>
      </View>
    );
  const far = flags.find((x) => x.kind === 'boatFar');
  const turn = flags.find((x) => x.kind === 'carTurn');
  const off = flags.find((x) => x.kind === 'boatOff');
  return (
    <View style={[st.card, { gap: 12 }]}>
      {far ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ color: far.bad ? C.red : C.green, fontSize: 16, fontWeight: '700' }}>
              {boatZone(far.value, far.limit) === 'close' ? 'Close · best detail' : boatZone(far.value, far.limit) === 'middle' ? 'Middle' : 'Too far'}
            </Text>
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
      {off ? <Line ok={!off.bad} text={off.text} /> : null}
      {!far && !turn && !off ? <Text style={{ color: C.sub, fontSize: 14 }}>{m.view === 'front' ? 'Mark the boat to see how far down the river it is.' : 'Mark the boat to see if it lines up with the car.'}</Text> : null}
      {m.by === 'track' ? (
        <Text style={{ color: m.lost ? C.orange : C.sub, fontSize: 12 }}>
          {m.lost ? 'Lost the car or boat on this one. Mark it again to fix it (the photos after it follow).' : `Followed from the photo you marked · shot ${index + 1}`}
        </Text>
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
      <Pressable accessibilityRole="button" onPress={() => onMark(kind)} style={[st.tool, on && { backgroundColor: C.tealDeep }]}>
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

function Big({ label, icon, fg, bg, onPress, strong }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; fg: string; bg: string; onPress: () => void; strong?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [{ flex: 1, height: 78, borderRadius: 18, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', gap: 4, opacity: pressed ? 0.8 : 1 }]}
    >
      <Ionicons name={icon} size={24} color={fg} />
      <Text style={{ color: fg, fontSize: 14, fontWeight: strong ? '800' : '700' }}>{label}</Text>
    </Pressable>
  );
}

function AccessGate() {
  const f = useFrame();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 24, justifyContent: 'center' }}>
      <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 18, backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="images-outline" size={34} color={ACCENT} />
        </View>
        <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>Frame needs your photos</Text>
        <Text style={{ color: C.sub, fontSize: 16, lineHeight: 23 }}>
          It shows your latest shoot so you can crop, keep or reject each photo, and it keeps its albums (Memories, Rejected and your crop sizes) in a Frame folder in Photos.
        </Text>
        {f.access === 'denied' ? (
          <Text style={{ color: C.orange, fontSize: 15, lineHeight: 21 }}>Photos access is off for Frame. Turn it on in the Settings app › Apps › Frame › Photos › Full Access.</Text>
        ) : (
          <Button label="Allow Photos" onPress={f.askAccess} style={{ backgroundColor: ACCENT }} />
        )}
      </View>
    </SafeAreaView>
  );
}

function Empty({ go }: { go: Go }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 24 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <IconButton name="settings-outline" label="Setup" onPress={() => go.page({ name: 'setup' })} />
      </View>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
        <Ionicons name="camera-outline" size={40} color={C.sub} />
        <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>No photos yet</Text>
        <Text style={{ color: C.sub, fontSize: 15, textAlign: 'center' }}>After your next shoot, it shows up here.</Text>
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  kicker: { color: C.sub, fontSize: 12, fontWeight: '600', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { color: C.text, fontSize: 28, fontWeight: '800' },
  label: { color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.line },
  seg: { flex: 1, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tool: { flex: 1, flexDirection: 'row', gap: 6, height: 46, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', left: 10, top: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
});
