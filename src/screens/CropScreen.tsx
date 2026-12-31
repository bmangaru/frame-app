import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { Go } from '../../App';
import { assess, boatZone, zoneBar, type Flag } from '../checks';
import Guides from '../components/Guides';
import Loading, { count } from '../components/Loading';
import { GROUND, MarksLayer, MEASURE, RIDGE, SPAN } from '../components/Overlays';
import Photo from '../components/Photo';
import { TopBar } from '../components/ui';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { MOTION, timing } from '../motion';
import { dayKey } from '../find';
import { aimOf, carMiddle, clampRect, derivedRect, fullRect, madeFrom, offTarget, outputSize, pickable, placeOnCar, startRect, TARGET, zoomFactor } from '../sizes';
import { spotOf, stampPx, stampText } from '../stamp';
import { ACCENT, C } from '../theme';
import type { Gap, Marks, PhotoInfo, Place, Pt, Rect, Size, View as ViewKind } from '../types';

const PLACES: { id: Place; label: string }[] = [
  { id: 'center', label: 'Low center' },
  { id: 'left', label: 'Left corner' },
  { id: 'right', label: 'Right corner' },
];

type Tab = 'marks' | 'adjust' | 'options';
/** The − and + zoom steps you can pick (0.05 to start). */
const ZOOM_STEPS = [0.1, 0.05, 0.01, 0.005];
let lastStepZ = 0.05;
/** The zoom you last used for each size, so the next photo starts there instead of zoomed all the way out. */
const lastZoom: Record<string, number> = {};
/** The start crop for a size at a zoom, on the car's spot when it's marked (centered otherwise). */
function zoomedStart(p: PhotoInfo, size: Size, m: Marks | null, z: number): Rect {
  const base = startRect(p, size, m);
  if (z <= 1.0001) return base;
  const fr = fullRect(p, size.ratio);
  const nw = fr[2] / Math.min(MAX_ZOOM, z);
  const nh = (nw * p.w) / (size.ratio * p.h);
  return placeOnCar(clampRect([base[0] + base[2] / 2 - nw / 2, base[1] + base[3] / 2 - nh / 2, nw, nh]), m);
}
let lastTab: Tab = 'marks';
type MarkKind = 'car' | 'boat' | 'ridge' | 'span' | 'ground' | 'measure' | 'mirror';
type Marking = { kind: MarkKind; pts: Pt[] } | null;
/** One undo step: a crop before you moved it (for one size), or the marks before you changed them. */
type Step = { kind: 'rect'; size: string; rect: Rect } | { kind: 'marks'; marks: Marks | null };

const TIPS = {
  side: ['Tap the front end of the car', 'Now tap the back end'],
  front: ['Tap the left headlight', 'Now the right headlight', 'Now the badge'],
  boat: ['Tap one end of the boat', 'Now the other end'],
  ridge: ['Tap a point on the ridge (or the river edge)', 'Now another point further along it'],
  ground: ['Tap the bottom of the car, where the tires meet the road'],
  measure: ['Tap a spot to measure (the bottom of the car, or its end)'],
  mirror: ['Tap the side mirror: Frame lines it up on the corner spot'],
  span: ['Tap the highest point to keep (the top of the building)', 'Now the lowest (the bottom of the car, or the road you want)'],
};

/** Room above and below the top and bottom marks when a size has none of its own: a little sky, more road. */
const FIT = { top: 0.1, bottom: 0.16 };

/** Room below the car's bottom when a size has none of its own yet. */
const GROUND_GAP = 0.12;
/** Where the ridge snaps to when a size has no height of its own yet (your ridge wallpapers used 43%). */
const RIDGE_AT = 0.43;
/** A nudge: 0.2% of the crop. */
const NUDGE = 0.002;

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
  // The strip photo whose crops list is open.
  const [tagsAt, setTagsAt] = useState<number | null>(null);
  // The Jump to a date calendar.
  const [dates, setDates] = useState(false);
  // Which tab of tools is showing (kept while you move between photos).
  const [tab, setTab] = useState<Tab>(lastTab);
  // While marking: bumping this zooms the magnifier back out; `lookZ` is how far in it is.
  const [fitTick, setFitTick] = useState(0);
  const [lookZ, setLookZ] = useState(1);
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [stamps, setStamps] = useState<Record<string, Pt | null>>({});
  const [look, setLook] = useState(f.settings.look.on);
  const [lookName, setLookName] = useState<string | null>(null);
  const [marking, setMarking] = useState<Marking>(null);
  useEffect(() => {
    if (marking && tab !== 'marks') setTab('marks');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marking]);
  const [view, setView] = useState<ViewKind>(lastView);
  // Draw a loading screen first: a big album takes a moment to lay out, and this shows it's coming.
  const [shown, setShown] = useState(false);
  // How far the car is from its spot while you're dragging (the feedback updates as you slide).
  const [live, setLive] = useState<number | null>(null);
  const [liveY, setLiveY] = useState<number | null>(null);
  // Undo and redo for crop moves, per size, on this photo.
  // One undo list for this photo: crop moves (per size) and mark changes, in the order you made them.
  const [hist, setHist] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] });
  // Hold the photo to peek without guides; Preview shows it full screen as it'll look on the device.
  const [peek, setPeek] = useState(false);
  const [preview, setPreview] = useState(false);
  // iPhone: the options drawer under the photo.
  const [drawer, setDrawer] = useState(false);
  // The stage's real size, measured, so the photo uses all the room it has.
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // The last crop you saved, ready to copy to the next shots of the same shoot.
  const [lastSaved, setLastSaved] = useState<{ key: string; sizeId: string; rect: Rect; look: boolean; t: number } | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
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
    setLiveY(null);
    setHist({ past: [], future: [] });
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
  // A size you haven't cropped on this photo starts at the zoom you last used for that size.
  const rect = rects[size.id] ?? saved?.rect ?? zoomedStart(p, size, marks, lastZoom[size.id] ?? 1);
  // Remember the zoom you set by hand (not hooks: this sits after the early returns).
  if (rects[size.id]) lastZoom[size.id] = fullRect(p, size.ratio)[2] / rects[size.id][2];
  const stampAt = size.id in stamps ? stamps[size.id] : (saved?.stampAt ?? null);
  const setRect = (r: Rect, record = true) => {
    setLive(null);
    setLiveY(null);
    if (record) setHist((h) => ({ past: [...h.past, { kind: 'rect' as const, size: size.id, rect }].slice(-80), future: [] }));
    setRects((x) => ({ ...x, [size.id]: r }));
  };
  // Every mark change goes through here so Undo can bring the old marks back.
  const setMarks = (m: Marks | null) => {
    setHist((h) => ({ past: [...h.past, { kind: 'marks' as const, marks }].slice(-80), future: [] }));
    f.mark(p, m);
  };
  const steps = hist;
  // The current value of whatever a step changes, so the step can be flipped onto the other list.
  const nowOf = (st0: Step): Step => (st0.kind === 'marks' ? { kind: 'marks', marks } : { kind: 'rect', size: st0.size, rect: rects[st0.size] ?? rec.crops[st0.size]?.rect ?? st0.rect });
  const apply = (st0: Step) => {
    if (st0.kind === 'marks') return f.mark(p, st0.marks);
    if (st0.size !== size.id && sizes.some((z) => z.id === st0.size)) setSid(st0.size);
    setLive(null);
    setLiveY(null);
    setRects((x) => ({ ...x, [st0.size]: st0.rect }));
  };
  const undo = () => {
    const prev = steps.past[steps.past.length - 1];
    if (!prev) return;
    haptic.tick();
    setHist({ past: steps.past.slice(0, -1), future: [nowOf(prev), ...steps.future] });
    apply(prev);
  };
  const redo = () => {
    const nxt = steps.future[0];
    if (!nxt) return;
    haptic.tick();
    setHist({ past: [...steps.past, nowOf(nxt)], future: steps.future.slice(1) });
    apply(nxt);
  };
  // Tiny moves. Up and down keep the car where it is sideways.
  // With a measure point, each tap moves its gaps by exactly 0.1% and lands on the 0.1 grid.
  const nudge = (dx: number, dy: number) => {
    haptic.tick();
    const m = marks?.by !== 'track' ? marks?.measure?.[0] : undefined;
    const step = m ? 0.001 : NUDGE;
    let nx = rect[0] + dx * step * rect[2];
    let ny = rect[1] + dy * step * rect[3];
    if (m && dx) nx = onGrid(m[0], nx, rect[2], 1000);
    if (m && dy) ny = onGrid(m[1], ny, rect[3], 1000);
    setRect(clampRect([nx, ny, rect[2], rect[3]]));
  };
  const [ow, oh] = outputSize(size, p, rect);
  const zoom = zoomFactor(size, p, rect);
  const settled = offTarget(rect, marks);
  const off: Pt | null = settled ? [live ?? settled[0], settled[1]] : null;
  // The ridge line: where it sits in the crop, and where it snaps to for this size.
  const ridgeAt = f.settings.ridgeAt?.[size.id] ?? RIDGE_AT;
  const ridgeY = marks?.ridge && marks.ridge.length >= 2 ? (marks.ridge[0][1] + marks.ridge[1][1]) / 2 : null;
  // The car's bottom: the gap below it, and the gap you want. When it's marked it's the line that snaps
  // (instead of the ridge), since that's the one you're placing.
  const groundGap = f.settings.groundGap?.[size.id] ?? GROUND_GAP;
  const groundY = marks?.ground && marks.ground.length >= 1 ? marks.ground[0][1] : null;
  const gapNow = groundY != null ? (liveY != null ? groundGap - liveY : (rect[1] + rect[3] - groundY) / rect[3]) : null;
  const ridgeOff = ridgeY != null ? (groundY == null && liveY != null ? liveY : (ridgeY - rect[1]) / rect[3] - ridgeAt) : null;
  // The crop against the photo's edges: why the car can't reach its spot.
  const edges = { left: rect[0] <= 0.0005, right: rect[0] + rect[2] >= 0.9995, top: rect[1] <= 0.0005, bottom: rect[1] + rect[3] >= 0.9995 };
  const blocked = off && !onSpot(off) ? (off[0] < 0 && edges.left ? 'left' : off[0] > 0 && edges.right ? 'right' : null) : null;
  // How many photos here still need this size.
  const left = list.reduce((n2, q) => n2 + (f.needs(q.key, size.id) ? 1 : 0), 0);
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
    setLastSaved({ key: p.key, sizeId: size.id, rect, look, t: p.t });
    const after = f.settings.afterSave ?? 'stay';
    if (after === 'size') {
      const at = sizes.findIndex((s) => s.id === chip.id);
      const nextSize = sizes.slice(at + 1).find((s) => !rec.crops[s.id] && !rec.skip.includes(s.id));
      if (nextSize) setSid(nextSize.id);
    } else if (after === 'photo') f.next(size.id);
  };
  const cycleAfter = () => {
    const order = ['stay', 'size', 'photo'] as const;
    const now = f.settings.afterSave ?? 'stay';
    f.setSettings({ afterSave: order[(order.indexOf(now) + 1) % order.length] });
  };

  // Copy the last saved crop to the next shots of the same shoot: each one placed so its car sits where
  // it did in the one you framed (same zoom). Photos where the car got lost, or that are rejected,
  // kept as a Memory or skipped, are left for you.
  const shoot = f.sessions.find((s) => s.photos.some((q) => q.key === (lastSaved?.key ?? '')));
  const src = lastSaved ? f.byKey.get(lastSaved.key) : null;
  const srcCar = lastSaved ? carMiddle(f.rec(lastSaved.key).marks) : null;
  const copyTo =
    lastSaved && shoot && src && lastSaved.sizeId === size.id && shoot.photos.some((q) => q.key === p.key)
      ? shoot.photos.filter((q) => {
          if (q.t <= lastSaved.t || q.key === lastSaved.key) return false;
          const r = f.rec(q.key);
          if (r.verdict || r.skip.includes(size.id)) return false;
          if (srcCar && (!r.marks?.car || r.marks.lost)) return false;
          return q.w === src.w && q.h === src.h;
        })
      : [];
  const copyNow = async () => {
    if (!lastSaved || !copyTo.length) return;
    haptic.tap();
    const [x0, y0, w0, h0] = lastSaved.rect;
    for (let k = 0; k < copyTo.length; k++) {
      const q = copyTo[k];
      setCopying(`Copying ${k + 1} of ${copyTo.length}…`);
      const car = carMiddle(f.rec(q.key).marks);
      const r: Rect = srcCar && car ? [car[0] - (srcCar[0] - x0), car[1] - (srcCar[1] - y0), w0, h0] : [x0, y0, w0, h0];
      await f.saveCrop(q, size, clampRect(r), { stampAt: null, look: lastSaved.look });
    }
    setCopying(null);
    setLastSaved(null);
    haptic.success();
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
    const cm = aimOf(marks);
    const onCar = cm && marks && off && Math.abs(off[0]) < SNAP;
    const nx = onCar ? cm[0] - TARGET[marks.place][0] * nw : rect[0] + rect[2] / 2 - nw / 2;
    setRect(clampRect([nx, rect[1] + rect[3] / 2 - nh / 2, nw, nh]));
  };
  // Fit: zoom and move so the top and bottom marks sit with the room you want above and below,
  // keeping the car on its spot sideways (or the crop's middle if there's no car).
  // Even: the same room above and below (the average of what this size uses).
  const fitSaved = f.settings.fit?.[size.id] ?? FIT;
  const even = !!f.settings.fitEven;
  const fitAt = even ? { top: (fitSaved.top + fitSaved.bottom) / 2, bottom: (fitSaved.top + fitSaved.bottom) / 2 } : fitSaved;
  const fitRect = (pts: Pt[], m: Marks | null = marks): Rect => {
    const top = Math.min(pts[0][1], pts[1][1]);
    const bottom = Math.max(pts[0][1], pts[1][1]);
    const room = Math.max(0.2, 1 - fitAt.top - fitAt.bottom);
    let nh = (bottom - top) / room;
    let nw = (nh * size.ratio * p.h) / p.w;
    if (nw > full[2]) {
      nw = full[2];
      nh = (nw * p.w) / (size.ratio * p.h);
    }
    const cm = carMiddle(m);
    const nx = cm && m ? cm[0] - TARGET[m.place][0] * nw : rect[0] + rect[2] / 2 - nw / 2;
    return clampRect([nx, top - fitAt.top * nh, nw, nh]);
  };
  // How much room the crop leaves above the top mark and below the bottom one.
  const span = marks?.span && marks.span.length >= 2 ? marks.span : null;
  const room = span ? { top: (Math.min(span[0][1], span[1][1]) - rect[1]) / rect[3], bottom: (rect[1] + rect[3] - Math.max(span[0][1], span[1][1])) / rect[3] } : null;
  // Measure: each point's gap to its nearest side edge and its nearest top or bottom edge, in this crop.
  // The car's spot on the frame. Front shots always show the corner dot, so you can line the car up by eye.
  const spot: Place | null = view === 'front' ? (marks?.place ?? 'right') : marks && aimOf(marks) ? marks.place : null;
  // Only a point you placed on this photo: older versions carried it along with the car marks.
  const measured = marks?.by !== 'track' && marks?.measure?.length ? marks.measure : null;
  const gapsOf = (r: Rect): Gap[] =>
    (measured ?? []).map((m) => {
      const gx = (m[0] - r[0]) / r[2];
      const gy = (m[1] - r[1]) / r[3];
      return { side: gx > 0.5 ? 'right' : 'left', sideGap: gx > 0.5 ? 1 - gx : gx, end: gy > 0.5 ? 'bottom' : 'top', endGap: gy > 0.5 ? 1 - gy : gy };
    });
  const gapsNow = measured ? gapsOf(rect) : null;
  const gapsAim = f.settings.measureGaps?.[size.id] ?? null;
  // Fit to the gaps you chose: solves the zoom from two side gaps (or one side gap plus the car's spot),
  // then the height from a top or bottom gap.
  const fitGaps = (): Rect | null => {
    if (!measured || !gapsAim) return null;
    const k = p.w / (size.ratio * p.h);
    const sides = measured.slice(0, gapsAim.length).map((m, i) => ({ pos: m[0], a: gapsAim[i].side === 'right' ? 1 - gapsAim[i].sideGap : gapsAim[i].sideGap }));
    const ends = measured.slice(0, gapsAim.length).map((m, i) => ({ pos: m[1], b: gapsAim[i].end === 'bottom' ? 1 - gapsAim[i].endGap : gapsAim[i].endGap }));
    let nw = rect[2];
    let nx = rect[0];
    const cm = carMiddle(marks);
    if (sides.length >= 2 && Math.abs(sides[0].a - sides[1].a) > 0.05) {
      nw = (sides[0].pos - sides[1].pos) / (sides[0].a - sides[1].a);
      nx = sides[0].pos - sides[0].a * nw;
    } else if (sides.length && cm && marks && Math.abs(sides[0].a - TARGET[marks.place][0]) > 0.05) {
      const t = TARGET[marks.place][0];
      nw = (sides[0].pos - cm[0]) / (sides[0].a - t);
      nx = cm[0] - t * nw;
    } else if (sides.length) nx = sides[0].pos - sides[0].a * nw;
    if (!(nw > 0.02)) return null;
    nw = Math.min(nw, full[2]);
    const nh = nw * k;
    const ny = ends.length ? ends[0].pos - ends[0].b * nh : rect[1];
    return clampRect([nx, ny, nw, nh]);
  };
  const reset = () => {
    haptic.tick();
    setRect(startRect(p, size, marks));
    setStamps((x) => ({ ...x, [size.id]: null }));
  };

  // Marking the car and boat (taps on the photo place the points).
  const need = marking ? (marking.kind === 'ground' || marking.kind === 'measure' || marking.kind === 'mirror' ? 1 : marking.kind === 'car' && view === 'front' ? 3 : 2) : 0;
  const startMark = (kind: MarkKind) => {
    haptic.tap();
    setMarking((m) => (m?.kind === kind ? null : { kind, pts: [] }));
  };
  const onTap = (pt: Pt) => {
    if (!marking) return;
    haptic.tick();
    const pts = [...marking.pts, pt];
    if (pts.length < need) return setMarking({ ...marking, pts });
    const base: Marks = marks ?? { view, car: null, boat: null, place: view === 'front' ? 'right' : 'center', by: 'hand', lost: false };
    // Measure keeps your last two points; each tap of the tool adds one.
    const nextMarks = marking.kind === 'measure' ? { ...base, view, measure: [...(base.by === 'track' ? [] : (base.measure ?? [])), ...pts].slice(-2) } : { ...base, view, [marking.kind]: pts };
    setMarks(nextMarks);
    setMarking(null);
    // Top and bottom marked: fit the crop to them right away.
    if (marking.kind === 'span') setRect(fitRect(pts, nextMarks));
    // The mirror goes straight onto its corner spot (like the old cropper's Place car).
    if (marking.kind === 'mirror') setRect(placeOnCar(rect, nextMarks));
  };
  const changeView = (v: ViewKind) => {
    if (v === view) return;
    haptic.tick();
    lastView = v;
    setView(v);
    setMarking(null);
    // A side view's car marks mean something else on a front view, so they go.
    if (marks) setMarks({ ...marks, view: v, car: null, place: v === 'front' ? 'right' : 'center' });
  };
  const tip = marking ? (marking.kind === 'car' ? TIPS[view] : TIPS[marking.kind])[marking.pts.length] : null;

  const stageW = box?.w ?? (wide ? width - 400 : width);
  const stageH = box?.h ?? (wide ? height - 230 : Math.max(240, height * 0.45));
  const measure = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width: bw, height: bh } = e.nativeEvent.layout;
    if (bw > 0 && bh > 0 && (Math.abs(bw - (box?.w ?? 0)) > 1 || Math.abs(bh - (box?.h ?? 0)) > 1)) setBox({ w: bw, h: bh });
  };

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
          {count(i + 1)} of {count(n)}
        </Text>
        <Text style={{ color: left ? C.sub : C.green, fontSize: 12 }}>{left ? `${count(left)} left for ${size.name}` : `All done for ${size.name}`}</Text>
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
        <Text style={{ color: C.sub, fontSize: 12 }}>Pinch to zoom in or out, drag to move around</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          {lookZ > 1.02 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                haptic.tick();
                setFitTick((n) => n + 1);
              }}
              hitSlop={6}
              style={st.miniBtn}
            >
              <Ionicons name="contract-outline" size={14} color={C.text} />
              <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>Zoom out ({lookZ.toFixed(1)}×)</Text>
            </Pressable>
          ) : null}
          {marking.pts.length ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                haptic.tick();
                setMarking({ ...marking, pts: marking.pts.slice(0, -1) });
              }}
              hitSlop={6}
              style={st.miniBtn}
            >
              <Ionicons name="arrow-undo-outline" size={14} color={C.text} />
              <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>Undo point</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={() => setMarking(null)} hitSlop={8}>
        <Text style={{ color: ACCENT, fontSize: 15, fontWeight: '700' }}>Cancel</Text>
      </Pressable>
    </View>
  ) : (
    <View style={{ gap: 10 }}>
      {rec.verdict === 'reject' && rec.note ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit why you rejected it"
          onPress={() => go.page({ name: 'reject', key: p.key })}
          style={[st.card, { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: C.redDeep }]}
        >
          <Ionicons name="chatbox-ellipses-outline" size={18} color={C.red} />
          <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, flex: 1 }}>{rec.note}</Text>
          <Ionicons name="create-outline" size={16} color={C.sub} />
        </Pressable>
      ) : rec.verdict === 'reject' ? (
        <Pressable accessibilityRole="button" onPress={() => go.page({ name: 'reject', key: p.key })} hitSlop={6} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Ionicons name="add-circle-outline" size={16} color={C.red} />
          <Text style={{ color: C.red, fontSize: 14, fontWeight: '600' }}>Add a note on why you rejected it</Text>
        </Pressable>
      ) : null}
      <Checks marks={marks} flags={flags} tracking={tracking} reason={rec.reason} verdict={rec.verdict} />
    </View>
  );

  const markBar = <MarkBar view={view} onView={changeView} onMark={startMark} marks={marks} marking={marking} onClear={(k) => marks && setMarks(k === 'all' ? null : { ...marks, [k]: null })} />;

  // The live feedback lines: car, ridge, and why the photo's edge is in the way.
  const feedback = (
    <View style={{ gap: 6 }}>
      {off ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: onSpot(off) ? C.green : C.orange }} />
          <Text style={{ color: onSpot(off) ? C.green : C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>{offText(off, marks?.place ?? 'center')}</Text>
        </View>
      ) : null}
      {gapsNow?.map((g, i2) => {
        const aim = gapsAim?.[i2];
        const near = (a: number, b?: number) => b != null && Math.abs(a - b) < 0.005;
        return (
          <View key={`g${i2}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: g.sideGap < 0 || g.endGap < 0 ? C.red : aim && near(g.sideGap, aim.sideGap) && near(g.endGap, aim.endGap) ? C.green : MEASURE }} />
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>
              {measured && measured.length > 1 ? `Point ${i2 + 1}: ` : ''}
              {(g.endGap * 100).toFixed(1)}% from the {g.end} · {(g.sideGap * 100).toFixed(1)}% from the {g.side}
              {aim ? <Text style={{ color: C.sub, fontWeight: '400' }}>{`  (aim ${(aim.endGap * 100).toFixed(1)} / ${(aim.sideGap * 100).toFixed(1)})`}</Text> : null}
            </Text>
          </View>
        );
      })}
      {gapNow != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: gapNow < 0 ? C.red : Math.abs(gapNow - groundGap) < 0.0005 ? C.green : GROUND }} />
          <Text style={{ color: Math.abs(gapNow - groundGap) < 0.0005 ? C.green : C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>
            {gapNow < 0 ? 'The car is cut off at the bottom' : Math.abs(gapNow - groundGap) < 0.0005 ? `Car bottom ${Math.round(groundGap * 100)}% up · on its line` : `Car bottom ${(gapNow * 100).toFixed(1)}% from the bottom`}
            <Text style={{ color: C.sub, fontWeight: '400' }}>{Math.abs(gapNow - groundGap) < 0.0005 ? '' : `  (aim ${Math.round(groundGap * 100)}%)`}</Text>
          </Text>
        </View>
      ) : null}
      {ridgeOff != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: Math.abs(ridgeOff) < 0.0005 ? C.green : RIDGE }} />
          <Text style={{ color: Math.abs(ridgeOff) < 0.0005 ? C.green : C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>
            {Math.abs(ridgeOff) < 0.0005 ? 'Ridge on its line' : `Ridge ${(Math.abs(ridgeOff) * 100).toFixed(1)}% ${ridgeOff < 0 ? 'above' : 'below'} its line`}
          </Text>
        </View>
      ) : null}
      {room ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: room.top < 0 || room.bottom < 0 ? C.red : (even ? Math.abs(room.top - room.bottom) >= 0.01 : room.top + 0.015 < fitAt.top || room.bottom + 0.015 < fitAt.bottom) ? C.orange : C.green,
            }}
          />
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>
            {room.top < 0 ? 'The top is cut off' : `${Math.round(room.top * 100)}% above`}
            {' · '}
            {room.bottom < 0 ? 'the bottom is cut off' : `${Math.round(room.bottom * 100)}% below`}
            <Text style={{ color: C.sub, fontWeight: '400' }}>
              {even && room.top >= 0 && room.bottom >= 0
                ? Math.abs(room.top - room.bottom) < 0.01
                  ? '  · even'
                  : `  · ${Math.round(Math.abs(room.top - room.bottom) * 100)}% more ${room.top > room.bottom ? 'above' : 'below'}`
                : `  (aim ${Math.round(fitAt.top * 100)}% / ${Math.round(fitAt.bottom * 100)}%)`}
            </Text>
          </Text>
        </View>
      ) : null}
      {blocked ? <Text style={{ color: C.red, fontSize: 13, lineHeight: 18 }}>The photo ends on the {blocked}, so the car can't reach the middle here. Zoom in a little to give it room.</Text> : null}
    </View>
  );

  // Undo and Redo sit on the tab bar, so they're always there.
  const undoRedo = (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      <Tool icon="arrow-undo" label="Undo" text onPress={undo} off={!steps.past.length} />
      <Tool icon="arrow-redo" label="Redo" text onPress={redo} off={!steps.future.length} />
    </View>
  );
  // Small tools: nudges and preview.
  const tools = (
    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
      <Tool icon="chevron-back" label="Nudge left" onPress={() => nudge(-1, 0)} />
      <Tool icon="chevron-up" label="Nudge up" onPress={() => nudge(0, -1)} />
      <Tool icon="chevron-down" label="Nudge down" onPress={() => nudge(0, 1)} />
      <Tool icon="chevron-forward" label="Nudge right" onPress={() => nudge(1, 0)} />
      <View style={{ width: 6 }} />
      <Tool icon="expand" label="Preview" onPress={() => setPreview(true)} />
    </View>
  );

  // Adjust tab: nudge, zoom, preview and copy to the rest of the shoot.
  const adjust = (
    <View style={{ gap: 14 }}>
      <Text style={st.kicker}>NUDGE AND PREVIEW</Text>
      {tools}
      <ZoomSlider value={zoomOf(rect)} onChange={zoomTo} quality={zoom} />
      {zoom > 1.6 ? <Text style={{ color: C.orange, fontSize: 12 }}>Zoomed in {zoom.toFixed(1)}× here, so it may look a little soft.</Text> : null}
      {copying ? (
        <Text style={{ color: ACCENT, fontSize: 14, fontWeight: '600' }}>{copying}</Text>
      ) : copyTo.length ? (
        <Pressable accessibilityRole="button" onPress={copyNow} style={({ pressed }) => [{ backgroundColor: C.tealDeep, borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.8 : 1 }]}>
          <Ionicons name="copy-outline" size={20} color={ACCENT} />
          <Text style={{ color: ACCENT, fontSize: 15, fontWeight: '700', flex: 1 }}>
            Copy this {size.name} crop to the next {copyTo.length} in this shoot
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  // The tabs along the top of the panel, like Docs or Sheets: one set of tools at a time, no scrolling.
  const tabs: { id: Tab; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
    { id: 'marks', label: 'Marks', icon: 'locate-outline' },
    { id: 'adjust', label: 'Adjust', icon: 'move-outline' },
    { id: 'options', label: 'Options', icon: 'options-outline' },
  ];
  const tabBar = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flexDirection: 'row', flex: 1, backgroundColor: C.card, borderRadius: 12, padding: 3 }}>
        {tabs.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            onPress={() => {
              haptic.tick();
              lastTab = t.id;
              setTab(t.id);
            }}
            style={[st.seg, { flexDirection: 'row', gap: 5, height: 38 }, tab === t.id && { backgroundColor: C.line }]}
          >
            <Ionicons name={t.icon} size={15} color={tab === t.id ? ACCENT : C.sub} />
            <Text style={{ color: tab === t.id ? C.text : C.sub, fontSize: 13, fontWeight: '700' }}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  // Marks tab extras: what you can do with the marks you made.
  const markExtras = (
    <View style={{ gap: 12 }}>
      {span ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Toggle on={false} label="Fit to top and bottom" onPress={() => setRect(fitRect(span))} />
          <Toggle
            on={even}
            label={even ? 'Even space ✓' : 'Even space above and below'}
            onPress={() => {
              f.setSettings({ fitEven: !even });
              haptic.tick();
            }}
          />
          {room && room.top >= 0 && room.bottom >= 0 ? (
            <Toggle
              on={false}
              label={`Use this spacing for ${size.name}`}
              onPress={() => f.setSettings({ fit: { ...(f.settings.fit ?? {}), [size.id]: { top: Math.round(room.top * 1000) / 1000, bottom: Math.round(room.bottom * 1000) / 1000 } } })}
            />
          ) : null}
        </View>
      ) : null}
      {gapsNow ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Toggle
            on={false}
            label={`Use these gaps for ${size.name}`}
            onPress={() => {
              haptic.tick();
              f.setSettings({ measureGaps: { ...(f.settings.measureGaps ?? {}), [size.id]: gapsNow.map((g) => ({ ...g, sideGap: Math.round(g.sideGap * 1000) / 1000, endGap: Math.round(g.endGap * 1000) / 1000 })) } });
            }}
          />
          {gapsAim ? (
            <Toggle
              on={false}
              label="Fit to these gaps"
              onPress={() => {
                const r = fitGaps();
                if (r) setRect(r);
                else f.say("Can't fit those gaps on this photo: try marking the points again.");
              }}
            />
          ) : null}
          <Toggle on={false} label="Clear measure" onPress={() => marks && setMarks({ ...marks, measure: null })} />
        </View>
      ) : null}
      {groundY != null && gapNow != null && gapNow >= 0 ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Toggle on={false} label={`Use ${Math.round(gapNow * 100)}% for ${size.name}`} onPress={() => f.setSettings({ groundGap: { ...(f.settings.groundGap ?? {}), [size.id]: Math.round(gapNow * 1000) / 1000 } })} />
          <Toggle on={false} label="Put the car bottom on its line" onPress={() => setRect(clampRect([rect[0], groundY - (1 - groundGap) * rect[3], rect[2], rect[3]]))} />
        </View>
      ) : null}
      {ridgeY != null ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Toggle
            on={false}
            label={`Use this height for ${size.name} (${Math.round(((ridgeY - rect[1]) / rect[3]) * 100)}%)`}
            onPress={() => f.setSettings({ ridgeAt: { ...(f.settings.ridgeAt ?? {}), [size.id]: Math.round(((ridgeY - rect[1]) / rect[3]) * 1000) / 1000 } })}
          />
          <Toggle on={false} label="Put the ridge on its line" onPress={() => setRect(clampRect([rect[0], ridgeY - ridgeAt * rect[3], rect[2], rect[3]]))} />
        </View>
      ) : null}
      {(marks && aimOf(marks)) || view === 'front' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {PLACES.map((x) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              accessibilityState={{ selected: spot === x.id }}
              onPress={() => {
                haptic.tick();
                // No marks yet (a front shot you line up by eye): just move the dot.
                if (!marks) return setMarks({ view, car: null, boat: null, place: x.id, by: 'hand', lost: false });
                f.setPlace(p, x.id);
                if (aimOf(marks)) setRect(placeOnCar(rect, { ...marks, place: x.id }));
              }}
              style={[st.tool, spot === x.id && { backgroundColor: C.tealDeep }]}
            >
              <Text style={{ color: spot === x.id ? ACCENT : C.text, fontSize: 13, fontWeight: '600' }}>{x.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  // Options tab: the look, the date, and what this crop is for.
  const options = (
    <View style={{ gap: 12 }}>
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
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Toggle on={(f.settings.afterSave ?? 'stay') !== 'stay'} label={`After Save: ${{ stay: 'stay here', size: 'next size', photo: 'next photo' }[f.settings.afterSave ?? 'stay']}`} onPress={cycleAfter} />
      </View>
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

  const tabBody =
    tab === 'marks' ? (
      <View style={{ gap: 12 }}>
        {markBar}
        {markExtras}
      </View>
    ) : tab === 'adjust' ? (
      adjust
    ) : (
      options
    );

  const stage = (
    <Stage
      fitTick={fitTick}
      onLookZ={setLookZ}
      key={`${p.key}-${size.id}`}
      photo={{ id: p.id, w: p.w, h: p.h }}
      size={size}
      hideLock={f.hideLock}
      onLive={setLive}
      onLiveY={setLiveY}
      measure={measured}
      carSpot={spot}
      ridge={groundY != null ? { y: groundY, at: 1 - groundGap, color: GROUND } : ridgeY != null ? { y: ridgeY, at: ridgeAt, color: RIDGE } : null}
      edges={edges}
      peek={peek}
      onPeek={setPeek}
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

  const strip = (
    <View style={{ backgroundColor: C.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Photo ${i + 1} of ${n}. Jump to a date`}
          hitSlop={8}
          onPress={() => {
            haptic.tick();
            setDates(true);
          }}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingHorizontal: 8, marginLeft: -8, borderRadius: 999, backgroundColor: pressed ? C.card : 'transparent' })}
        >
          <Ionicons name="calendar-outline" size={14} color={C.sub} />
          <Text style={{ color: C.sub, fontSize: 12, fontWeight: '600' }}>
            {count(i + 1)} / {count(n)}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: f.onlyMissing }}
          onPress={() => f.setOnlyMissing(!f.onlyMissing)}
          hitSlop={8}
          style={[st.chip, { paddingVertical: 5 }, f.onlyMissing && { backgroundColor: C.tealDeep }]}
        >
          <Text style={{ color: f.onlyMissing ? ACCENT : C.faint, fontSize: 12, fontWeight: '700' }}>{f.onlyMissing ? `Next: only missing ${size.name}` : 'Next: every photo'}</Text>
        </Pressable>
      </View>
      <Strip list={list} index={i} onIndex={f.setWorkIndex} big={wide} sizeId={size.id} onTags={setTagsAt} />
      {dates ? (
        <DateJump
          list={list}
          index={i}
          size={size}
          onClose={() => setDates(false)}
          onPick={(k) => {
            setDates(false);
            haptic.tick();
            f.setWorkIndex(k);
          }}
        />
      ) : null}
      <CropsSheet
        photo={tagsAt != null ? (list[tagsAt] ?? null) : null}
        onClose={() => setTagsAt(null)}
        onOpen={(id) => {
          const k = tagsAt;
          setTagsAt(null);
          if (k == null) return;
          haptic.tick();
          f.setLastSize(id);
          if (k === i) setSid(id);
          else f.setWorkIndex(k);
        }}
      />
    </View>
  );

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
          // Memory and Reject just step to the very next photo, so you see what's next in line.
          if (was !== 'memory') f.next();
        }}
      />
      <Big label={saved && !rects[size.id] ? `${size.name} ✓` : `Save ${size.name}`} icon="checkmark" fg={C.bg} bg={ACCENT} onPress={save} strong grow={1.5} />
      <Big label="Next" icon="arrow-forward" fg={C.text} bg={C.card} onPress={() => f.next(size.id)} grow={0.9} />
    </View>
  );

  const previewLayer = preview ? (
    <Preview
      photo={p}
      size={size}
      rect={rect}
      lockscreen={size.guide === 'vertical' || size.guide === 'ipad'}
      stamp={stampOn ? { text: stampText(p.t, f.settings.stamp.time), at: stampAt, px: stampPx(ow, oh), ow, oh } : null}
      onClose={() => setPreview(false)}
    />
  ) : null;

  if (wide) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, flexDirection: 'row' }} edges={['top', 'bottom', 'left', 'right']}>
        <View style={{ flex: 1, backgroundColor: C.photo }}>
          <View style={{ flex: 1, justifyContent: 'center' }} onLayout={measure}>
            {box ? stage : null}
          </View>
          {strip}
        </View>
        <View style={{ width: 400, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.line }}>
          {header}
          <View style={{ paddingBottom: 6 }}>{chips}</View>
          <View style={{ paddingHorizontal: 16, paddingTop: 4, gap: 12 }}>
            {marking ? status : feedback}
            {tabBar}
            {undoRedo}
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 14, gap: 14 }}>
            {marking ? null : status}
            {tabBody}
          </ScrollView>
          <View style={{ padding: 16, paddingTop: 8 }}>{actions}</View>
        </View>
        {previewLayer}
      </SafeAreaView>
    );
  }
  // iPhone: the photo gets the room; marks and options live in a drawer you pull up.
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      {header}
      <View style={{ paddingBottom: 8 }}>{chips}</View>
      <View style={{ flex: 1, backgroundColor: C.photo }} onLayout={measure}>
        {box ? stage : null}
      </View>
      {strip}
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel={drawer ? 'Hide options' : 'Show options'} onPress={() => setDrawer((d) => !d)} style={{ alignItems: 'center', paddingTop: 6, paddingBottom: 4 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: C.line }} />
          <Text style={{ color: C.sub, fontSize: 12, marginTop: 4 }}>{drawer ? 'Hide options' : 'Marks, zoom and options'}</Text>
        </Pressable>
        <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}>
          {marking ? status : feedback}
          {drawer ? tabBar : null}
          {undoRedo}
        </View>
        {drawer ? (
          <ScrollView style={{ maxHeight: height * 0.4 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 12 }}>
            {marking ? null : status}
            {tabBody}
          </ScrollView>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: 12, paddingBottom: 6, paddingTop: 6 }}>{actions}</View>
      {previewLayer}
    </SafeAreaView>
  );
}

/**
 * Measure lines: from each point straight to its nearest side edge and its nearest top or bottom edge,
 * with the gap in % of the crop. They follow the photo live while you drag or zoom.
 */
function MeasureLines({ pts, x, y, w, k, fx, fy, fw, fh }: { pts: Pt[]; x: SharedValue<number>; y: SharedValue<number>; w: SharedValue<number>; k: number; fx: number; fy: number; fw: number; fh: number }) {
  const [r, setR] = useState<[number, number, number]>(() => [x.value, y.value, w.value]);
  useAnimatedReaction(
    () => [Math.round(x.value * 4000), Math.round(y.value * 4000), Math.round(w.value * 4000)],
    (now, prev) => {
      if (!prev || now[0] !== prev[0] || now[1] !== prev[1] || now[2] !== prev[2]) scheduleOnRN(setR, [x.value, y.value, w.value] as [number, number, number]);
    },
  );
  const [rx, ry, rw] = r;
  const rh = rw * k;
  const label = (v: number, left: number, top: number, key: string) => (
    <View key={key} style={{ position: 'absolute', left: left - 30, top: top - 11, width: 60, alignItems: 'center' }}>
      <Text style={{ color: v < 0 ? C.red : '#000', backgroundColor: MEASURE, fontSize: 11, fontWeight: '800', paddingHorizontal: 5, borderRadius: 6, overflow: 'hidden' }}>{(v * 100).toFixed(1)}%</Text>
    </View>
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pts.map((m, i) => {
        const gx = (m[0] - rx) / rw;
        const gy = (m[1] - ry) / rh;
        const sx = fx + gx * fw;
        const sy = fy + gy * fh;
        const right = gx > 0.5;
        const bottom = gy > 0.5;
        const ex = right ? fx + fw : fx;
        const ey = bottom ? fy + fh : fy;
        return (
          <React.Fragment key={i}>
            <View style={{ position: 'absolute', left: Math.min(sx, ex), top: sy - 1, width: Math.abs(ex - sx), height: 2, backgroundColor: MEASURE, opacity: 0.9 }} />
            <View style={{ position: 'absolute', left: sx - 1, top: Math.min(sy, ey), width: 2, height: Math.abs(ey - sy), backgroundColor: MEASURE, opacity: 0.9 }} />
            {label(right ? 1 - gx : gx, (sx + ex) / 2, sy - 12, `h${i}`)}
            {label(bottom ? 1 - gy : gy, sx + 34, (sy + ey) / 2, `v${i}`)}
          </React.Fragment>
        );
      })}
    </View>
  );
}

/** A small square tool button (undo, redo, nudge, preview). */
function Tool({ icon, label, onPress, off, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; off?: boolean; text?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [st.zoomBtn, text ? { width: 'auto', height: 40, paddingHorizontal: 14, flexDirection: 'row', gap: 6, flexShrink: 0, minWidth: 92 } : { width: 40, height: 40 }, { opacity: off ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={C.text} />
      {text ? (
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '700', flexShrink: 0 }}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * Preview: the crop full screen, the way it will look on the device (with the clock and date on lock
 * screen sizes, rounded corners on the widget). Tap anywhere to go back.
 */
function Preview({ photo, size, rect, lockscreen, stamp, onClose }: { photo: PhotoInfo; size: Size; rect: Rect; lockscreen: boolean; stamp: { text: string; at: Pt | null; px: number; ow: number; oh: number } | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const fw = Math.min(width - 32, (height - 120) * size.ratio);
  const fh = fw / size.ratio;
  const full = fullRect(photo, size.ratio);
  const cw = fw / full[2];
  const ch = (cw * photo.h) / photo.w;
  const z = full[2] / rect[2];
  const spot = stamp ? (stamp.at ? { at: stamp.at, align: 'center' as const } : spotOf(size.stamp, stamp.ow, stamp.oh, size.guide === 'widget')) : null;
  const fontPx = stamp ? (stamp.px * fw) / stamp.ow : 0;
  const radius = size.guide === 'widget' ? fh * 0.12 : size.guide === 'vertical' ? fw * 0.12 : size.guide === 'ipad' ? fw * 0.02 : 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close preview" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ position: 'absolute', top: 54, color: C.sub, fontSize: 13, fontWeight: '600' }}>Preview · {size.name} · tap to close</Text>
      <View style={{ width: fw, height: fh, overflow: 'hidden', borderRadius: radius }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: cw, height: ch, transformOrigin: 'left top', transform: [{ translateX: -rect[0] * cw * z }, { translateY: -rect[1] * ch * z }, { scale: z }] }}>
          <Photo assetId={photo.id} maxPx={3200} style={{ width: cw, height: ch }} />
        </View>
        {lockscreen ? <Guides size={size} w={fw} h={fh} thirds={false} real /> : null}
        {spot && stamp ? (
          <Text
            style={{
              position: 'absolute',
              left: spot.align === 'left' ? spot.at[0] * fw : undefined,
              right: spot.align === 'right' ? (1 - spot.at[0]) * fw : undefined,
              width: spot.align === 'center' ? fw : undefined,
              textAlign: spot.align === 'center' ? 'center' : undefined,
              top: spot.at[1] * fh - fontPx * 1.3,
              color: '#FFFFFF',
              fontSize: Math.max(7, fontPx),
              fontWeight: '600',
              textShadowColor: 'rgba(0,0,0,0.65)',
              textShadowRadius: 3,
              textShadowOffset: { width: 0, height: 1 },
            }}
          >
            {stamp.text}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * The photos you're working through. Tap one to jump to it. Dots: red rejected, purple memory, green cropped.
 * Only the ones near you are drawn, so a 1,000-photo album opens quickly.
 */
/** Each size's tag color in the strip, by its place in your list of sizes. */
const TAG_COLORS = ['#6FD6C6', '#7AA7FF', '#FFB86B', '#C792EA', '#FF7AB6', '#B6F36B', '#FFE14D', '#7AD7FF'];
/** A short tag for a size: short names stay ("iPad"), longer ones become their first letter ("W"). */
const tagOf = (name: string) => (name.length <= 4 ? name : name[0].toUpperCase());

function Strip({ list, index, onIndex, big, sizeId, onTags }: { list: PhotoInfo[]; index: number; onIndex: (n: number) => void; big: boolean; sizeId: string; onTags: (k: number) => void }) {
  const f = useFrame();
  const all = f.settings.sizes.filter((x) => !x.hidden);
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
        // Green: done for the size you're on. Red rejected, purple Memory.
        const dot = r.verdict === 'reject' ? C.red : r.verdict === 'memory' ? C.purple : r.crops[sizeId] ? C.green : null;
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
            {(() => {
              // The Cropped tag: which sizes this photo has. Tap it to see them all.
              const made = all.map((x, n) => ({ x, n })).filter(({ x }) => !!r.crops[x.id]);
              if (!made.length) return null;
              const shown = big ? made.slice(0, 3) : [];
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cropped for ${made.map(({ x }) => x.name).join(', ')}. See crops`}
                  hitSlop={6}
                  onPress={() => {
                    haptic.tap();
                    onTags(k);
                  }}
                  style={{ position: 'absolute', left: 3, bottom: 3, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(10,12,16,0.82)', borderRadius: 7, paddingHorizontal: 4, paddingVertical: 2 }}
                >
                  <Ionicons name="crop" size={big ? 11 : 10} color={C.text} />
                  {big ? (
                    <>
                      {shown.map(({ x, n }) => (
                        <Text key={x.id} style={{ color: '#0A0C10', backgroundColor: TAG_COLORS[n % TAG_COLORS.length], fontSize: 9, fontWeight: '800', paddingHorizontal: 3, borderRadius: 4, overflow: 'hidden' }}>
                          {tagOf(x.name)}
                        </Text>
                      ))}
                      {made.length > shown.length ? <Text style={{ color: C.text, fontSize: 9, fontWeight: '700' }}>+{made.length - shown.length}</Text> : null}
                    </>
                  ) : (
                    <Text style={{ color: C.text, fontSize: 9, fontWeight: '800' }}>{made.length}</Text>
                  )}
                </Pressable>
              );
            })()}
          </Pressable>
        );
      }}
      extraData={[index, f.state.photos, sizeId]}
    />
  );
}

/**
 * Jump to a date: a month calendar of the photos you're working through. Days with photos can be tapped;
 * a teal dot means one of that day's photos has a crop for the size you're on.
 */
function DateJump({ list, index, size, onClose, onPick }: { list: PhotoInfo[]; index: number; size: Size; onClose: () => void; onPick: (k: number) => void }) {
  const f = useFrame();
  const days = useMemo(() => {
    const m = new Map<string, { first: number; count: number; cropped: boolean }>();
    list.forEach((x, k) => {
      const key = dayKey(x.t);
      const d = m.get(key) ?? { first: k, count: 0, cropped: false };
      d.count += 1;
      if (f.rec(x.key).crops[size.id]) d.cropped = true;
      m.set(key, d);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, size.id, f.state.photos]);
  const months = useMemo(() => [...new Set([...days.keys()].map((k) => k.slice(0, 7)))].sort(), [days]);
  const here = list[index] ? dayKey(list[index].t) : null;
  const [month, setMonth] = useState(here ? here.slice(0, 7) : (months[months.length - 1] ?? ''));
  const mi = months.indexOf(month);
  const [yy, mm] = month.split('-').map(Number);
  const first = new Date(yy, (mm || 1) - 1, 1);
  const inMonth = new Date(yy, mm || 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: inMonth }, (_, d) => d + 1)];
  while (cells.length % 7) cells.push(null);
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const arrow = (dir: number, icon: 'chevron-back' | 'chevron-forward') => {
    const to = months[mi + dir];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir < 0 ? 'Earlier month with photos' : 'Later month with photos'}
        disabled={!to}
        onPress={() => to && setMonth(to)}
        hitSlop={8}
        style={[st.zoomBtn, { opacity: to ? 1 : 0.3 }]}
      >
        <Ionicons name={icon} size={20} color={C.text} />
      </Pressable>
    );
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ width: '100%', maxWidth: 420, backgroundColor: C.bg, borderRadius: 22, padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', flex: 1 }}>Jump to a date</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={C.sub} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {arrow(-1, 'chevron-back')}
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flex: 1, textAlign: 'center' }}>{title}</Text>
            {arrow(1, 'chevron-forward')}
          </View>
          <View style={{ flexDirection: 'row' }}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, k) => (
              <Text key={k} style={{ flex: 1, textAlign: 'center', color: C.faint, fontSize: 12, fontWeight: '700' }}>
                {d}
              </Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {cells.map((d, k) => {
              const key = d ? `${month}-${String(d).padStart(2, '0')}` : '';
              const info = d ? days.get(key) : undefined;
              const isHere = key === here;
              return (
                <View key={k} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 3 }}>
                  {d ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={info ? `${title.split(' ')[0]} ${d}: ${info.count} photo${info.count === 1 ? '' : 's'}${info.cropped ? `, has ${size.name} crops` : ''}` : `${d}: no photos`}
                      disabled={!info}
                      onPress={() => info && onPick(info.first)}
                      style={({ pressed }) => ({
                        flex: 1,
                        borderRadius: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 3,
                        backgroundColor: info ? (pressed ? C.line : C.card) : 'transparent',
                        borderWidth: isHere ? 2 : 0,
                        borderColor: ACCENT,
                      })}
                    >
                      <Text style={{ color: info ? C.text : C.faint, fontSize: 15, fontWeight: info ? '700' : '400' }}>{d}</Text>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: info?.cropped ? ACCENT : 'transparent' }} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center' }}>Tap a day to jump to its first photo. A teal dot means that day has {size.name} crops.</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** The crops on one photo: every size, whether it has one and when, and a tap to open it there. */
function CropsSheet({ photo, onClose, onOpen }: { photo: PhotoInfo | null; onClose: () => void; onOpen: (sizeId: string) => void }) {
  const f = useFrame();
  if (!photo) return null;
  const r = f.rec(photo.key);
  const all = f.settings.sizes.filter((x) => !x.hidden);
  const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const count = all.filter((x) => r.crops[x.id]).length;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ width: '100%', maxWidth: 440, backgroundColor: C.bg, borderRadius: 22, padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View style={{ width: 64, height: 44, borderRadius: 8, overflow: 'hidden' }}>
              <Photo assetId={photo.id} maxPx={200} style={{ width: '100%', height: '100%' }} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>Crops on this photo</Text>
              <Text style={{ color: C.sub, fontSize: 13 }}>
                {count} of {all.length} sizes
              </Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={C.sub} />
            </Pressable>
          </View>
          <View style={{ backgroundColor: C.card, borderRadius: 16, overflow: 'hidden' }}>
            {all.map((x, n) => {
              const c = r.crops[x.id];
              const skipped = r.skip.includes(x.id);
              return (
                <Pressable
                  key={x.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${x.name}: ${c ? 'cropped' : skipped ? 'skipped' : 'not cropped'}. Open`}
                  onPress={() => onOpen(x.id)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: n ? 1 : 0, borderTopColor: C.line, opacity: pressed ? 0.7 : 1 })}
                >
                  <Text style={{ color: '#0A0C10', backgroundColor: TAG_COLORS[n % TAG_COLORS.length], fontSize: 11, fontWeight: '800', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5, overflow: 'hidden', opacity: c ? 1 : 0.35 }}>
                    {tagOf(x.name)}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c ? C.text : C.sub, fontSize: 15, fontWeight: '600' }}>{x.name}</Text>
                    <Text style={{ color: C.sub, fontSize: 12 }}>{c ? `Cropped ${when(c.at)}` : skipped ? 'Skipped' : 'Not cropped yet'}</Text>
                  </View>
                  <Ionicons name={c ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={c ? C.green : C.line} />
                  <Ionicons name="chevron-forward" size={16} color={C.sub} />
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center' }}>Tap a size to open this photo on it and check the crop.</Text>
        </Pressable>
      </Pressable>
    </Modal>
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

function MarkBar({ view, onView, onMark, marks, marking, onClear }: { view: ViewKind; onView: (v: ViewKind) => void; onMark: (k: MarkKind) => void; marks: Marks | null; marking: Marking; onClear: (k: MarkKind | 'all') => void }) {
  // The trash opens a list of what's marked, so you can remove just one (Undo brings it back).
  const [bin, setBin] = useState(false);
  const present = (
    [
      ['car', view === 'front' ? 'Lights + badge' : 'Car ends'],
      ['boat', 'Boat ends'],
      ['ridge', 'Ridge'],
      ['span', 'Top + bottom'],
      ['ground', 'Car bottom'],
      ['measure', 'Measure'],
    ] as [MarkKind, string][]
  ).filter(([k]) => (k === 'measure' && marks?.by === 'track' ? false : !!marks?.[k]?.length));
  const seg = (v: ViewKind, label: string) => (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: view === v }} onPress={() => onView(v)} style={[st.seg, view === v && { backgroundColor: C.line }]}>
      <Text style={{ color: view === v ? C.text : C.sub, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  const tool = (kind: MarkKind, label: string, icon: React.ComponentProps<typeof Ionicons>['name'], color: string) => {
    const has = kind === 'measure' && marks?.by === 'track' ? false : !!marks?.[kind]?.length;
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove marks"
            accessibilityState={{ expanded: bin }}
            onPress={() => {
              haptic.tick();
              setBin((b) => !b);
            }}
            style={[st.tool, { flex: 0, paddingHorizontal: 14 }, bin && { backgroundColor: C.redDeep }]}
          >
            <Ionicons name={bin ? 'close' : 'trash-outline'} size={18} color={bin ? C.red : C.sub} />
          </Pressable>
        ) : null}
      </View>
      {bin && marks ? (
        <View style={{ backgroundColor: C.card, borderRadius: 14, padding: 10, gap: 8 }}>
          <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 }}>REMOVE ONE MARK</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {present.map(([k, label]) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${label}`}
                onPress={() => {
                  haptic.tick();
                  onClear(k);
                  if (present.length <= 1) setBin(false);
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.redDeep }}
              >
                <Ionicons name="close-circle" size={16} color={C.red} />
                <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{label}</Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove all marks"
              onPress={() => {
                haptic.tick();
                onClear('all');
                setBin(false);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: C.red }}
            >
              <Ionicons name="trash" size={15} color={C.red} />
              <Text style={{ color: C.red, fontSize: 14, fontWeight: '700' }}>All</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {tool('ridge', 'Ridge', 'analytics-outline', RIDGE)}
        {tool('span', 'Top + bottom', 'resize-outline', SPAN)}
        {tool('measure', 'Measure', 'resize', MEASURE)}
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
function ZoomSlider({ value, onChange, quality }: { value: number; onChange: (z: number) => void; quality: number }) {
  // How sharp the saved file will be: green is full detail, orange a little stretched, red soft.
  const q = quality <= 1.0001 ? { color: C.green, word: 'sharp' } : quality <= 1.6 ? { color: C.orange, word: 'a little stretched' } : { color: C.red, word: 'soft' };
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
  // Dragging stops at every 0.1 (1.1×, 1.2×, 1.3×…), with a tick at each stop.
  const lastStop = useRef(Math.round(value * 10));
  const move = (nt: number) => {
    const tenth = Math.round(toZ(nt) * 10);
    if (tenth !== lastStop.current) {
      lastStop.current = tenth;
      haptic.tick();
    }
    onChange(tenth / 10);
  };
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
  // − and + move by the step you pick (0.05 to start: 1.15, 1.20, 1.25…), landing on that step's grid.
  const [by, setBy] = useState(lastStepZ);
  const step = (dir: number) => {
    haptic.tick();
    const k = Math.round(1 / by);
    const g = value * k;
    const next = dir > 0 ? Math.floor(g + 1e-6) + 1 : Math.ceil(g - 1e-6) - 1;
    onChange(Math.min(MAX_ZOOM, Math.max(1, Math.round((next / k) * 1000) / 1000)));
  };
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>ZOOM</Text>
        <Text style={{ color: q.color, fontSize: 13, fontWeight: '700' }}>
          {value.toFixed(by < 0.01 ? 3 : 2)}× · {q.word}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out one step" onPress={() => step(-1)} style={st.zoomBtn}>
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
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in one step" onPress={() => step(1)} style={st.zoomBtn}>
          <Ionicons name="add" size={20} color={C.text} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: C.sub, fontSize: 12, fontWeight: '600' }}>− and + step</Text>
        {ZOOM_STEPS.map((d) => (
          <Pressable
            key={d}
            accessibilityRole="button"
            accessibilityState={{ selected: by === d }}
            accessibilityLabel={`Zoom step ${d}`}
            onPress={() => {
              haptic.tick();
              lastStepZ = d;
              setBy(d);
            }}
            style={[st.chip, { paddingVertical: 6, paddingHorizontal: 12 }, by === d && { backgroundColor: ACCENT }]}
          >
            <Text style={{ color: by === d ? C.bg : C.text, fontSize: 13, fontWeight: '700' }}>{d}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/**
 * Moves a crop edge so a point's gap to its nearest edge lands on a round number (steps per crop: 100 = every 1%,
 * 1000 = every 0.1%). `pos` is the point, `start` the crop's left or top, `len` its width or height.
 */
function onGrid(pos: number, start: number, len: number, steps: number): number {
  'worklet';
  const g = (pos - start) / len;
  const far = g > 0.5;
  const gap = Math.round((far ? 1 - g : g) * steps) / steps;
  return far ? pos - (1 - gap) * len : pos - gap * len;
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
  onLiveY,
  measure,
  ridge,
  edges,
  peek,
  onPeek,
  carSpot,
  fitTick,
  onLookZ,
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
  /** While you drag: how far the ridge is from its line (0–1 of the crop, minus is above). */
  onLiveY?: (dy: number) => void;
  /** Measure points, drawn with live lines and gaps to the nearest edges. */
  measure: Pt[] | null;
  /** The ridge's height in the photo, and where it snaps to in the crop. */
  ridge: { y: number; at: number; color: string } | null;
  /** Which sides of the crop are against the photo's edge. */
  edges: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  /** Holding the photo: guides hidden. */
  peek: boolean;
  onPeek: (on: boolean) => void;
  /** Where the car's spot shows: the middle line, or the dot on a corner (always on front shots, like the old cropper). */
  carSpot: Place | null;
  /** Bumped to zoom the marking magnifier back out. */
  fitTick: number;
  /** How far in the marking magnifier is (1 = whole picture). */
  onLookZ: (z: number) => void;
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
  const car = aimOf(marks);
  const cx0 = car ? car[0] : -1;
  const tx = car ? TARGET[marks!.place][0] : 0.5;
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
  // The ridge line snaps onto its height the same way (within 1% of the crop's height).
  const hasRidge = !!ridge;
  const ry0 = ridge ? ridge.y : -1;
  const rat = ridge ? ridge.at : 0;
  const ridgeSnapped = useSharedValue(0);
  const lastLiveY = useSharedValue(-999);
  const liveY = (dy: number) => onLiveY?.(dy);
  const snapY = () => {
    'worklet';
    if (!hasRidge) return;
    const hh = (w.value * pw) / (ratio * ph);
    const dy = (ry0 - y.value) / hh - rat;
    const near = Math.abs(dy) < SNAP;
    if (near) y.value = ry0 - rat * hh;
    if (near && !ridgeSnapped.value) scheduleOnRN(tick);
    ridgeSnapped.value = near ? 1 : 0;
  };
  const reportY = () => {
    'worklet';
    if (!hasRidge) return;
    const hh = (w.value * pw) / (ratio * ph);
    const dy = Math.round(((ry0 - y.value) / hh - rat) * 1000) / 1000;
    if (dy !== lastLiveY.value) {
      lastLiveY.value = dy;
      scheduleOnRN(liveY, dy);
    }
  };
  // Measure: while you slide, the first point's gaps click to whole percents (fine-tune by 0.1% with the arrows).
  // The car's spot and the ridge win when they're snapped.
  const m0 = measure?.[0] ?? null;
  const hasMeasure = !!m0;
  const mx0 = m0 ? m0[0] : 0;
  const my0 = m0 ? m0[1] : 0;
  const lastStep = useSharedValue(-1);
  const snapMeasure = () => {
    'worklet';
    if (!hasMeasure) return;
    const hh = (w.value * pw) / (ratio * ph);
    if (!(snapped.value && hasCar)) x.value = onGrid(mx0, x.value, w.value, 100);
    if (!(ridgeSnapped.value && hasRidge)) y.value = onGrid(my0, y.value, hh, 100);
    const step = Math.round(x.value * 10000) * 100000 + Math.round(y.value * 10000);
    if (step !== lastStep.value) {
      if (lastStep.value !== -1) scheduleOnRN(tick);
      lastStep.value = step;
    }
  };

  // Hold the photo to peek at it without any guides.
  const setPeek = (on: boolean) => onPeek(on);
  const hold = Gesture.LongPress()
    .enabled(!marking)
    .minDuration(350)
    .maxDistance(12)
    .onStart(() => scheduleOnRN(setPeek, true))
    .onFinalize(() => scheduleOnRN(setPeek, false));

  // While marking, pinch and drag zoom a magnifier over the whole picture (the crop itself doesn't move),
  // so you can get right up to the back of the car. It goes back to normal when you're done marking.
  const vz = useSharedValue(1);
  const vx = useSharedValue(0);
  const vy = useSharedValue(0);
  const v0 = useSharedValue({ z: 1, x: 0, y: 0, fx: 0, fy: 0 });
  const p0 = useSharedValue({ x: 0, y: 0 });
  const lastZ = useSharedValue(1);
  const lookZ = (z: number) => onLookZ(z);
  const tellZ = () => {
    'worklet';
    const z = Math.round(vz.value * 10) / 10;
    if (z !== lastZ.value) {
      lastZ.value = z;
      scheduleOnRN(lookZ, z);
    }
  };
  // Back to the whole picture when you finish marking, and whenever you tap Zoom out.
  useEffect(() => {
    if (marking && !fitTick) return;
    vz.value = withTiming(1, timing(MOTION.base));
    vx.value = withTiming(0, timing(MOTION.base));
    vy.value = withTiming(0, timing(MOTION.base));
    lastZ.value = 1;
    onLookZ(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marking, fitTick]);
  const keepView = () => {
    'worklet';
    vx.value = Math.min(0, Math.max(areaW - areaW * vz.value, vx.value));
    vy.value = Math.min(0, Math.max(areaH - areaH * vz.value, vy.value));
  };
  const viewStyle = useAnimatedStyle(() => ({ transform: [{ translateX: vx.value }, { translateY: vy.value }, { scale: vz.value }] }));
  // One finger drags; two fingers pinch (they used to share a starting point and could fight over it).
  const lookPan = Gesture.Pan()
    .enabled(marking)
    .minDistance(10)
    .maxPointers(1)
    .onStart(() => {
      p0.value = { x: vx.value, y: vy.value };
    })
    .onUpdate((e) => {
      vx.value = p0.value.x + e.translationX;
      vy.value = p0.value.y + e.translationY;
      keepView();
    });
  const lookPinch = Gesture.Pinch()
    .enabled(marking)
    .onStart((e) => {
      v0.value = { z: vz.value, x: vx.value, y: vy.value, fx: e.focalX, fy: e.focalY };
    })
    .onUpdate((e) => {
      const z = Math.min(8, Math.max(1, v0.value.z * e.scale));
      // Zoom around where your fingers are.
      vx.value = v0.value.fx - ((v0.value.fx - v0.value.x) * z) / v0.value.z;
      vy.value = v0.value.fy - ((v0.value.fy - v0.value.y) * z) / v0.value.z;
      vz.value = z;
      keepView();
      tellZ();
    })
    .onEnd(() => tellZ());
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
      snapY();
      snapMeasure();
      keep();
      report();
      reportY();
    })
    .onEnd(() => {
      lastStep.value = -1;
      scheduleOnRN(commit);
    });
  // Pinch zooms around your fingers: the spot under them stays under them.
  const pf = useSharedValue({ px: 0, py: 0, ox: 0, oy: 0 });
  const pinch = Gesture.Pinch()
    .enabled(!marking)
    .onBegin((e) => {
      sw.value = w.value;
      const hh = (w.value * pw) / (ratio * ph);
      const ox = e.focalX - fx;
      const oy = e.focalY - fy;
      pf.value = { px: x.value + (ox * w.value) / fw, py: y.value + (oy * hh) / fh, ox, oy };
    })
    .onUpdate((e) => {
      const nw = Math.min(full[2], Math.max(full[2] / 6, sw.value / e.scale));
      const nh = (nw * pw) / (ratio * ph);
      w.value = nw;
      // On its spot: the car (and the ridge) stay put instead.
      x.value = snapped.value && hasCar ? cx0 - tx * nw : pf.value.px - (pf.value.ox * nw) / fw;
      y.value = ridgeSnapped.value && hasRidge ? ry0 - rat * nh : pf.value.py - (pf.value.oy * nh) / fh;
      keep();
      report();
      reportY();
    })
    .onEnd(() => scheduleOnRN(commit));

  const photoStyle = useAnimatedStyle(() => {
    const z = full[2] / w.value;
    return { transform: [{ translateX: -x.value * cw * z }, { translateY: -y.value * ch * z }, { scale: z }] };
  });

  // The date stamp, where it will land in the saved crop (drag it to move it on this photo).
  const spot = stamp ? (stamp.at ? { at: stamp.at, align: 'center' as const } : spotOf(size.stamp, stamp.ow, stamp.oh, size.guide === 'widget')) : null;
  const fontPx = stamp ? (stamp.px * fw) / stamp.ow : 0;
  const target = carSpot;
  return (
    <View style={{ width: areaW, height: areaH, overflow: 'hidden', alignSelf: 'center' }}>
      <GestureDetector gesture={Gesture.Race(Gesture.Simultaneous(pan, pinch, lookPan, lookPinch, hold), tap)}>
        <View style={StyleSheet.absoluteFill}>
          <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: 'left top' }, viewStyle]}>
            <Animated.View style={[{ position: 'absolute', left: fx, top: fy, width: cw, height: ch, transformOrigin: 'left top' }, photoStyle]}>
              <Photo assetId={photo.id} maxPx={3200} style={{ width: cw, height: ch }} />
              {peek ? null : <MarksLayer marks={marks} w={cw} h={ch} pending={pending} />}
            </Animated.View>
            {/* Outside the frame, dimmed. */}
            <View pointerEvents="none" style={[st.dim, { left: 0, top: 0, width: areaW, height: fy }]} />
            <View pointerEvents="none" style={[st.dim, { left: 0, top: fy + fh, width: areaW, height: areaH - fy - fh }]} />
            <View pointerEvents="none" style={[st.dim, { left: 0, top: fy, width: fx, height: fh }]} />
            <View pointerEvents="none" style={[st.dim, { left: fx + fw, top: fy, width: areaW - fx - fw, height: fh }]} />
            <View pointerEvents="none" style={{ position: 'absolute', left: fx, top: fy, width: fw, height: fh, borderWidth: 2, borderColor: peek ? 'transparent' : C.text, opacity: peek ? 0 : 1 }}>
              <Guides size={size} w={fw - 4} h={fh - 4} lockscreen={!hideLock} />
              {ridge ? <View style={{ position: 'absolute', left: 0, right: 0, top: (fh - 4) * ridge.at, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: ridge.color }} /> : null}
              {target === 'center' ? <View style={{ position: 'absolute', left: (fw - 4) / 2, top: 0, bottom: 0, width: 1, backgroundColor: C.orange, opacity: 0.8 }} /> : null}
              {target === 'left' || target === 'right' ? (
                <View
                  style={{
                    position: 'absolute',
                    left: (fw - 4) * (target === 'left' ? 1 / 3 : 2 / 3) - 18,
                    top: (fh - 4) * (2 / 3) - 18,
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    borderWidth: 2.5,
                    borderStyle: 'dashed',
                    borderColor: C.orange,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.orange }} />
                </View>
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
            {measure && !marking && !peek ? <MeasureLines pts={measure} x={x} y={y} w={w} k={pw / (ratio * ph)} fx={fx} fy={fy} fw={fw} fh={fh} /> : null}
            {/* The photo's edge: a red glow on any side of the crop that's up against it. */}
            {!peek && edges.left ? <View pointerEvents="none" style={[st.edge, { left: fx - 2, top: fy, width: 4, height: fh }]} /> : null}
            {!peek && edges.right ? <View pointerEvents="none" style={[st.edge, { left: fx + fw - 2, top: fy, width: 4, height: fh }]} /> : null}
            {!peek && edges.top ? <View pointerEvents="none" style={[st.edge, { left: fx, top: fy - 2, width: fw, height: 4 }]} /> : null}
            {!peek && edges.bottom ? <View pointerEvents="none" style={[st.edge, { left: fx, top: fy + fh - 2, width: fw, height: 4 }]} /> : null}
          </Animated.View>
        </View>
      </GestureDetector>
      {spot && stamp && !marking && !peek ? <StampMark text={stamp.text} spot={spot} middle={!!stamp.at} fontPx={fontPx} frame={{ x: fx, y: fy, w: fw, h: fh }} onMove={onStamp} /> : null}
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
          style={{ color: '#FFFFFF', fontSize: Math.max(7, fontPx), fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.65)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}
        >
          {text}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

const st = StyleSheet.create({
  miniBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 999, paddingHorizontal: 10, height: 30 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.line },
  kicker: { color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14 },
  seg: { flex: 1, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tool: { flex: 1, height: 44, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)' },
  edge: { position: 'absolute', backgroundColor: C.red, opacity: 0.85, shadowColor: C.red, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  zoomBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
});
