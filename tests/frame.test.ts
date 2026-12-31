import assert from 'node:assert/strict';
import test from 'node:test';
import { assess, bestOf, boatZone, carTurn, rejectReason, tagOf, zoneBar } from '../src/checks.ts';
import { cropCaption, cropKeywords, proofCaption } from '../src/meta.ts';
import { proofShapes } from '../src/proof.ts';
import { groupSessions, sessionTitle } from '../src/sessions.ts';
import { BUILT_IN, derivedRect, describeSize, fullRect, healSizes, moveSize, nameProblem, newSize, offTarget, outputSize, parseSize, pickable, placeOnCar, ratioText, rectAt, startRect, zoomFactor } from '../src/sizes.ts';
import { cropSizeOf, dayKey } from '../src/find.ts';
import { findByStamp, spotOf, stampPx, stampText } from '../src/stamp.ts';
import { addTidy, cleanupAll, cleanupList, defaultSettings, patchProgress, emptyRec, emptyState, markGone, mergeStates, patchPhoto, patchSettings, readState } from '../src/state.ts';
import { applyTrack, boxOf, movePoints, trackJobs } from '../src/tracking.ts';
import type { Marks, PhotoInfo, PhotoRec, State } from '../src/types.ts';

const S = defaultSettings();
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);
const rectNear = (a: number[], b: number[], e = 1e-6) => a.forEach((v, i) => near(v, b[i], e));
/** A 4032 × 2268 iPhone photo, like the river shots. */
const P = { w: 4032, h: 2268 };
const T0 = new Date(2026, 7, 18, 13, 40, 0).getTime();
const MIN = 60_000;
const photo = (i: number, over: Partial<PhotoInfo> = {}): PhotoInfo => ({ id: `id${i}`, key: `k${i}`, t: T0 + i * 2000, w: 4032, h: 2268, lat: 41.7, lon: -73.94, ...over });
const marks = (over: Partial<Marks>): Marks => ({ view: 'front', car: null, boat: null, place: 'right', by: 'hand', lost: false, ...over });
const rec = (m: Marks | null, over: Partial<PhotoRec> = {}): PhotoRec => ({ ...emptyRec(), marks: m, updatedAt: 1, ...over });

// ---------------- Sizes ----------------

test('sizes: typing a new size', () => {
  assert.deepEqual(parseSize('4:3'), { w: null, h: null, ratio: 4 / 3 });
  assert.deepEqual(parseSize('16 x 9'), { w: null, h: null, ratio: 16 / 9 });
  assert.deepEqual(parseSize('2048×1536'), { w: 2048, h: 1536, ratio: 2048 / 1536 });
  assert.equal(parseSize('9:1'), null);
  assert.equal(parseSize('hello'), null);
  assert.equal(parseSize('20000x10000'), null);
});

test('sizes: names', () => {
  assert.equal(nameProblem('4:3', S.sizes), 'Leave out / \\ : * ? " < > |');
  assert.equal(nameProblem('Four by three', S.sizes), null);
  assert.match(nameProblem('vertical', S.sizes)!, /already have/);
  assert.match(nameProblem('Memories', S.sizes)!, /Frame's albums/);
  assert.equal(nameProblem('Vertical', S.sizes, 'vertical'), null);
  assert.equal(nameProblem(' ', S.sizes), 'Give it a name');
});

test('sizes: descriptions and ratios', () => {
  assert.equal(describeSize(BUILT_IN[0]), '1320 × 2868');
  assert.equal(describeSize(newSize('Four three', parseSize('4:3')!, 'c1')), '4:3 · largest the photo allows');
  assert.equal(ratioText(16 / 9), '16:9');
  assert.equal(newSize('Story', parseSize('9:16')!, 'c2').stamp, 'bm');
  assert.equal(newSize('Wide', parseSize('4:3')!, 'c3').stamp, 'br');
});

test('sizes: built-in ones always come back, your changes to them stay, your own stay in your order', () => {
  const mine = newSize('Four three', parseSize('4:3')!, 'c1');
  const saved = [mine, { ...BUILT_IN[0], name: 'Phone', hidden: true, w: 1 }, BUILT_IN[1]];
  const healed = healSizes(saved);
  assert.deepEqual(
    healed.map((s) => s.id),
    ['c1', 'vertical', 'ipad', 'desktop', 'widget', 'square'],
  );
  const v = healed.find((s) => s.id === 'vertical')!;
  assert.equal(v.name, 'Phone');
  assert.equal(v.hidden, true);
  assert.equal(v.w, 1320);
  assert.deepEqual(
    healSizes(null).map((s) => s.id),
    BUILT_IN.map((s) => s.id),
  );
  assert.deepEqual(
    moveSize(healed, 'c1', 1)
      .map((s) => s.id)
      .slice(0, 2),
    ['vertical', 'c1'],
  );
  assert.deepEqual(
    pickable(healed).map((s) => s.id),
    ['c1', 'ipad', 'widget', 'square'],
  );
});

test('crop: the biggest Vertical box on a landscape photo is full height', () => {
  const r = fullRect(P, 1320 / 2868);
  near(r[3], 1);
  near((r[2] * P.w) / (r[3] * P.h), 1320 / 2868);
  near(r[0] + r[2] / 2, 0.5);
  const ipad = fullRect(P, 2360 / 1640);
  near(ipad[2], (2360 / 1640) * (2268 / 4032));
  near(ipad[3], 1);
});

test('crop: zooming in keeps the shape and stays inside the photo', () => {
  const r = rectAt(P, 16 / 9, 2, [0.95, 0.95]);
  near(r[0] + r[2], 1);
  near(r[1] + r[3], 1);
  near((r[2] * P.w) / (r[3] * P.h), 16 / 9);
});

test('crop: saved size, and how much it is blown up', () => {
  const ipad = S.sizes.find((s) => s.id === 'ipad')!;
  assert.deepEqual(outputSize(ipad, P, fullRect(P, ipad.ratio)), [2360, 1640]);
  const own = newSize('Four three', parseSize('4:3')!, 'c1');
  const r = fullRect(P, own.ratio);
  assert.deepEqual(outputSize(own, P, r), [3024, 2268]);
  near(zoomFactor(ipad, P, rectAt(P, ipad.ratio, 2, [0.5, 0.5])), 2360 / ((fullRect(P, ipad.ratio)[2] / 2) * 4032));
});

test('crop: Desktop from the iPad crop is the same height and middle, widened to 16:9', () => {
  const ipad = rectAt(P, 2360 / 1640, 1.25, [0.5, 0.5]);
  const d = derivedRect(P, ipad, 16 / 9);
  near(d[3], ipad[3]);
  near(d[1] + d[3] / 2, ipad[1] + ipad[3] / 2);
  near((d[2] * P.w) / (d[3] * P.h), 16 / 9);
  // A photo narrower than 16:9: squeezed to fit the width.
  const tall = { w: 3000, h: 4000 };
  const t = derivedRect(tall, fullRect(tall, 2360 / 1640), 16 / 9);
  near(t[2], 1);
  near((t[2] * tall.w) / (t[3] * tall.h), 16 / 9);
});

test('crop: the car lands on its corner target, or low center keeps the height', () => {
  const m = marks({
    view: 'front',
    car: [
      [0.7, 0.75],
      [0.86, 0.75],
      [0.78, 0.77],
    ],
    place: 'right',
  });
  const r = placeOnCar(rectAt(P, 2360 / 1640, 1.5, [0.5, 0.5]), m);
  const off = offTarget(r, m)!;
  near(off[0], 0, 1e-9);
  near(off[1], 0, 1e-9);
  const side = marks({
    view: 'side',
    car: [
      [0.3, 0.6],
      [0.5, 0.62],
    ],
    place: 'center',
  });
  const start = rectAt(P, 1, 1.4, [0.5, 0.4]);
  const c = placeOnCar(start, side);
  near(c[1], start[1]);
  near(offTarget(c, side)![0], 0);
  // The car right at the edge: the crop stops at the photo's edge.
  const edge = placeOnCar(
    fullRect(P, 1),
    marks({
      view: 'front',
      car: [
        [0.95, 0.9],
        [0.99, 0.9],
        [0.97, 0.9],
      ],
      place: 'left',
    }),
  );
  near(edge[0] + edge[2], 1);
  assert.deepEqual(startRect(P, S.sizes[0], null), fullRect(P, S.sizes[0].ratio));
});

// ---------------- Checks ----------------

/** Brian's 20 river shots: the ship is 12–15% wide in shots 1–10 and about 4% in 11–20. */
const front = (boatW: number, badge = 0.78): Marks =>
  marks({
    view: 'front',
    car: [
      [0.7, 0.75],
      [0.86, 0.75],
      [badge, 0.77],
    ],
    boat: [
      [0.1, 0.5],
      [0.1 + boatW / 100, 0.5],
    ],
  });

test('checks: boat distance from the 20 river shots', () => {
  assert.equal(boatZone(14.8, 7), 'close');
  assert.equal(boatZone(12, 7), 'close');
  assert.equal(boatZone(9, 7), 'middle');
  assert.equal(boatZone(4.3, 7), 'far');
  const far = assess(front(4.3), S).find((f) => f.kind === 'boatFar')!;
  assert.equal(far.bad, true);
  assert.equal(far.text, 'Boat too far · 4.3% wide, limit 7%');
  assert.equal(far.stamp, 'BOAT TOO FAR · 4.3% WIDE · LIMIT 7%');
  assert.equal(assess(front(15), S).find((f) => f.kind === 'boatFar')!.text, 'Boat close · 15% wide, best detail');
  assert.ok(zoneBar(15, 7) < zoneBar(9, 7) && zoneBar(9, 7) < zoneBar(4, 7));
});

test('checks: car angle', () => {
  assert.equal(carTurn(front(12))!.value, 0);
  assert.equal(assess(front(12), S).find((f) => f.kind === 'carTurn')!.bad, false);
  // Badge pulled toward the left headlight: you were standing to the right.
  const t = carTurn(front(12, 0.77))!;
  near(t.value, 6.25);
  assert.equal(t.standing, 'right');
  const f = assess(front(12, 0.77), S).find((x) => x.kind === 'carTurn')!;
  assert.equal(f.bad, true);
  // The car sits in the corner (middle at 0.78, more than 0.25 off center), so it gets 2% extra.
  assert.equal(f.limit, 5);
  assert.match(f.text, /you were a bit to the right/);
  const centered = marks({
    view: 'front',
    car: [
      [0.42, 0.7],
      [0.58, 0.7],
      [0.507, 0.72],
    ],
  });
  const c = assess(centered, S).find((x) => x.kind === 'carTurn')!;
  assert.equal(c.limit, 3);
  assert.equal(c.bad, true);
});

test('checks: boat lined up with the car on side views', () => {
  const side = (bx: number) =>
    marks({
      view: 'side',
      car: [
        [0.3, 0.7],
        [0.7, 0.7],
      ],
      boat: [
        [bx - 0.05, 0.4],
        [bx + 0.05, 0.4],
      ],
      place: 'center',
    });
  const off = assess(side(0.568), S)[0];
  assert.equal(off.kind, 'boatOff');
  assert.equal(off.bad, true);
  assert.equal(off.text, 'Boat off center · 6.8% right, limit 5%');
  assert.equal(assess(side(0.52), S)[0].bad, false);
  assert.equal(assess(side(0.5), S)[0].text, 'Boat lined up with the car');
  assert.equal(rejectReason(side(0.568), S), 'Boat off center · 6.8% right, limit 5%');
  assert.equal(rejectReason(null, S), 'Rejected by hand');
  // Side views don't get the front-view checks, and front views don't get the side one.
  assert.deepEqual(
    assess(front(12), S).map((f) => f.kind),
    ['boatFar', 'carTurn'],
  );
});

test('checks: tags and the best shot of a session', () => {
  assert.equal(tagOf(front(15), S), 'close');
  assert.equal(tagOf(front(4), S), 'far');
  assert.equal(tagOf(front(12, 0.77), S), 'turned');
  assert.equal(tagOf(null, S), null);
  const recs = { a: rec(front(12)), b: rec(front(14.8)), c: rec(front(4)), d: rec(front(15), { verdict: 'reject' }) };
  assert.equal(bestOf(['a', 'b', 'c', 'd'], recs, S), 'b');
  assert.equal(bestOf(['c'], recs, S), null);
});

// ---------------- Sessions ----------------

test('sessions: a 10-minute gap or a new spot starts a new shoot; newest first', () => {
  const a = [0, 1, 2].map((i) => photo(i));
  const b = [photo(3, { t: T0 + 30 * MIN }), photo(4, { t: T0 + 31 * MIN })];
  const c = [photo(5, { t: T0 + 33 * MIN, lat: 41.8 })];
  const s = groupSessions([...c, ...a, ...b]);
  assert.deepEqual(
    s.map((x) => x.photos.map((p) => p.key)),
    [['k5'], ['k3', 'k4'], ['k0', 'k1', 'k2']],
  );
  assert.equal(s[2].id, 'k0');
  // No location: time alone decides.
  assert.equal(groupSessions([photo(0, { lat: null, lon: null }), photo(1, { lat: 10, lon: 10 })]).length, 1);
});

test('sessions: titles', () => {
  const now = new Date(2026, 7, 18, 20, 0).getTime();
  assert.equal(sessionTitle(T0, now), 'Today 1:40 PM');
  assert.equal(sessionTitle(T0 - 86_400_000, now), 'Yesterday 1:40 PM');
  assert.equal(sessionTitle(new Date(2025, 9, 19, 0, 5).getTime(), now), 'Oct 19, 2025 12:05 AM');
});

// ---------------- Tracking ----------------

test('tracking: marks become boxes and come back', () => {
  const aspect = 4032 / 2268;
  const b = boxOf(
    'boat',
    [
      [0.1, 0.5],
      [0.25, 0.5],
    ],
    aspect,
  )!;
  near(b[0], 0.1);
  near(b[2], 0.15);
  near(b[3], 0.15 * aspect * 0.35);
  near(b[1] + b[3] / 2, 0.5);
  assert.equal(boxOf('boat', [[0.1, 0.5]], aspect), null);
  const moved = movePoints(
    [
      [0.1, 0.5],
      [0.25, 0.5],
    ],
    b,
    [b[0] + 0.2, b[1], b[2] / 2, b[3] / 2],
  );
  rectNear(moved[0], [0.3, b[1] + b[3] / 4]);
  rectNear(moved[1], [0.375, b[1] + b[3] / 4]);
  const f = boxOf(
    'front',
    [
      [0.7, 0.75],
      [0.86, 0.75],
      [0.78, 0.77],
    ],
    aspect,
  )!;
  assert.ok(f[0] < 0.7 && f[0] + f[2] > 0.86 && f[1] < 0.75 && f[1] + f[3] > 0.77);
});

test('tracking: runs go forward from each photo you marked, and backward from the first one', () => {
  const session = [0, 1, 2, 3, 4, 5].map((i) => photo(i));
  const m = front(12);
  const recs: Record<string, PhotoRec> = { k2: rec(m), k4: rec(m) };
  const jobs = trackJobs(session, recs);
  assert.deepEqual(
    jobs.map((j) => j.keys),
    [
      ['k2', 'k3'],
      ['k2', 'k1', 'k0'],
      ['k4', 'k5'],
    ],
  );
  assert.ok(jobs[0].car && jobs[0].boat);
  assert.deepEqual(trackJobs(session, {}), []);
});

test('tracking: found boxes move the marks; lost ones keep them and say so; your own marks never change', () => {
  const m = front(12);
  const recs: Record<string, PhotoRec> = { k0: rec(m), k3: rec(front(14)) };
  const job = trackJobs(
    [0, 1, 2, 3].map((i) => photo(i)),
    recs,
  )[0];
  assert.deepEqual(job.keys, ['k0', 'k1', 'k2']);
  const carB = job.car!;
  const boatB = job.boat!;
  const shifted = (r: number[], dx: number) => [r[0] + dx, r[1], r[2], r[3]] as [number, number, number, number];
  const out = applyTrack(job, [null, { car: carB, boat: shifted(boatB, 0.1), carSure: 0.9, boatSure: 0.8 }, { car: carB, boat: null, carSure: 0.9, boatSure: 0 }], recs);
  near(out.k1.boat![0][0], 0.2);
  assert.equal(out.k1.by, 'track');
  assert.equal(out.k1.lost, false);
  assert.equal(out.k2.lost, true);
  assert.deepEqual(out.k2.boat, m.boat);
  assert.equal(out.k3, undefined);
});

// ---------------- Date stamp ----------------

test('stamp: text, spot and size', () => {
  const t = new Date(2025, 9, 19, 14, 14).getTime();
  assert.equal(stampText(t, false), 'Oct 19, 2025');
  assert.equal(stampText(t, true), 'Oct 19, 2025 · 2:14 PM');
  const v = spotOf('bm', 1320, 2868)!;
  assert.deepEqual(v, { at: [0.5, 0.968], align: 'center' });
  const ipad = spotOf('br', 2360, 1640)!;
  assert.equal(ipad.align, 'right');
  near(ipad.at[0], 1 - (0.03 * 1640) / 2360);
  near(ipad.at[1], 0.97);
  assert.equal(spotOf('off', 100, 100), null);
  assert.equal(stampPx(1320, 2868), 44);
  assert.equal(stampPx(2360, 1640), 31);
});

test('stamp: finding a photo by what the stamp says', () => {
  const shots = [photo(0, { t: new Date(2025, 9, 19, 14, 14, 5).getTime() }), photo(1, { t: new Date(2025, 9, 19, 14, 20).getTime() }), photo(2, { t: new Date(2024, 9, 19, 9, 0).getTime() })];
  assert.deepEqual(
    findByStamp('Oct 19, 2025', shots).map((p) => p.key),
    ['k1', 'k0'],
  );
  assert.deepEqual(
    findByStamp('oct 19 2025 · 2:14 PM', shots).map((p) => p.key),
    ['k0'],
  );
  assert.deepEqual(
    findByStamp('10/19/2025', shots).map((p) => p.key),
    ['k1', 'k0'],
  );
  assert.deepEqual(
    findByStamp('2024-10-19', shots).map((p) => p.key),
    ['k2'],
  );
  assert.deepEqual(
    findByStamp('October 19', shots).map((p) => p.key),
    ['k1', 'k0', 'k2'],
  );
  assert.deepEqual(findByStamp('nonsense', shots), []);
});

// ---------------- Captions ----------------

test('captions and keywords', () => {
  const t = new Date(2025, 9, 19, 14, 14).getTime();
  assert.equal(cropCaption({ size: 'Vertical', t, view: 'front' }), 'Frame · Vertical crop · Oct 19, 2025 · front view');
  assert.deepEqual(cropKeywords({ size: 'iPad', view: 'front', boat: true, look: { profile: 'sunset', strength: 100 }, derived: false }), ['Frame', 'iPad', 'Wallpaper', 'Front view', 'Boat', 'Sunset look']);
  assert.equal(proofCaption({ t, reason: 'Boat too far · 4% wide, limit 7%' }), 'Frame · Rejected · Boat too far · 4% wide, limit 7% · Oct 19, 2025');
});

// ---------------- Proof copies ----------------

test('proof: lines and labels for each reason', () => {
  const aspect = 4032 / 2268;
  const far = proofShapes(front(4), S, aspect);
  assert.ok(far.some((s) => s.kind === 'box'));
  assert.ok(far.some((s) => s.kind === 'label' && s.text === 'BOAT TOO FAR · 4% WIDE · LIMIT 7%'));
  const side = marks({
    view: 'side',
    car: [
      [0.3, 0.7],
      [0.7, 0.7],
    ],
    boat: [
      [0.518, 0.4],
      [0.618, 0.4],
    ],
    place: 'center',
  });
  const off = proofShapes(side, S, aspect);
  assert.equal(off.filter((s) => s.kind === 'line').length, 3);
  assert.ok(off.some((s) => s.kind === 'label' && s.text.startsWith('BOAT OFF CENTER · 6.8% RIGHT')));
  const turned = proofShapes(
    marks({
      view: 'front',
      car: [
        [0.42, 0.7],
        [0.58, 0.7],
        [0.52, 0.72],
      ],
    }),
    S,
    aspect,
  );
  assert.ok(turned.some((s) => s.kind === 'label' && s.text.startsWith('CAR TURNED')));
  assert.deepEqual(
    proofShapes(null, S, aspect).map((s) => s.kind === 'label' && s.text),
    ['REJECTED'],
  );
});

// ---------------- iCloud state ----------------

test('state: reading keeps what a newer Frame added', () => {
  const raw = { ...emptyState(), extra: 1, photos: { a: { ...rec(null), future: 'x' }, bad: 3 }, settings: { savedAt: 5, boatFar: 8, newThing: true } };
  const s = readState(JSON.parse(JSON.stringify(raw)))!;
  assert.equal((s as any).extra, 1);
  assert.equal((s.photos.a as any).future, 'x');
  assert.equal(s.photos.bad, undefined);
  assert.equal(s.settings.boatFar, 8);
  assert.equal(s.settings.carTurn, 3);
  assert.equal((s.settings as any).newThing, true);
  assert.equal(s.settings.sizes.length, 5);
  assert.equal(readState(null), null);
  assert.equal(readState({ nope: 1 }), null);
});

test('state: iPhone and iPad changes both survive', () => {
  let phone = patchPhoto(emptyState(), 'a', { verdict: 'memory' }, 100);
  phone = patchPhoto(phone, 'b', { verdict: 'reject' }, 200);
  let pad = patchPhoto(emptyState(), 'b', { verdict: null }, 300);
  pad = patchPhoto(pad, 'c', { verdict: 'memory' }, 150);
  pad = patchSettings(pad, { boatFar: 8 }, 50);
  const m = mergeStates(phone, pad);
  assert.equal(m.photos.a.verdict, 'memory');
  assert.equal(m.photos.b.verdict, null);
  assert.equal(m.photos.c.verdict, 'memory');
  assert.equal(m.settings.boatFar, 8);
  assert.deepEqual(mergeStates(pad, phone).photos, m.photos);
  // A brand-new device's untouched settings never win.
  assert.equal(mergeStates(emptyState(), pad).settings.boatFar, 8);
});

test('state: a change always counts as newer, even with the same clock time', () => {
  const a = patchPhoto(emptyState(), 'x', { verdict: 'memory' }, 100);
  const b = patchPhoto(a, 'x', { verdict: 'reject' }, 100);
  assert.ok(b.photos.x.updatedAt > a.photos.x.updatedAt);
});

test('state: clean up list, and deleted photos stay deleted on the other device', () => {
  let s: State = emptyState();
  s = patchPhoto(s, 'r1', { verdict: 'reject', proof: 'p1' }, 1);
  s = patchPhoto(s, 'm1', { verdict: 'memory' }, 1);
  s = addTidy(s, 'sess', ['old-crop', null]);
  assert.deepEqual(cleanupList(s, 'sess', ['r1', 'm1']), ['r1', 'p1', 'old-crop']);
  const other = s;
  s = markGone(s, ['r1', 'p1', 'old-crop']);
  assert.deepEqual(cleanupList(s, 'sess', ['r1', 'm1']), []);
  const merged = mergeStates(other, s);
  assert.deepEqual(cleanupList(merged, 'sess', ['r1', 'm1']), []);
  assert.deepEqual(merged.tidy, {});
});

test('state: clean up everything takes rejects from any shoot plus every old crop, once each', () => {
  let s: State = emptyState();
  s = patchPhoto(s, 'r1', { verdict: 'reject', proof: 'p1' }, 1);
  s = patchPhoto(s, 'r2', { verdict: 'reject', proof: null }, 1);
  s = addTidy(s, 'a', ['old-1']);
  s = addTidy(s, 'b', ['old-2', 'old-1']);
  assert.deepEqual(cleanupAll(s, ['r1', 'r2', 'x']).sort(), ['old-1', 'old-2', 'p1', 'r1', 'r2']);
  s = markGone(s, ['r1', 'p1']);
  assert.deepEqual(cleanupAll(s, ['r1', 'r2']).sort(), ['old-1', 'old-2', 'r2']);
});

test('look: every number the app sends is one the Swift side knows', async () => {
  const { LOOK_TUNE } = await import('../src/look.ts');
  const { readFileSync } = await import('node:fs');
  const swift = readFileSync(new URL('../modules/frame-photos/ios/Look.swift', import.meta.url), 'utf8');
  for (const [name, p] of Object.entries(LOOK_TUNE.profiles)) {
    const line = swift.split('\n').find((l) => l.includes(`"${name}": P(`)) ?? '';
    for (const [k, v] of Object.entries(p)) {
      const m = line.match(new RegExp(`${k}: ([0-9.]+)`));
      assert.ok(m, `${name}.${k} in Look.swift`);
      assert.equal(typeof v, 'number', `${name}.${k}`);
    }
  }
  for (const [k, v] of Object.entries(LOOK_TUNE)) {
    if (k === 'profiles') continue;
    const m = swift.match(new RegExp(`n\\("${k}", ([0-9.]+)\\)`));
    assert.ok(m, `${k} in Look.swift`);
    assert.equal(typeof v, 'number', k);
  }
});

test('state: your place in Crop follows whichever device moved last, and survives reading back', () => {
  const work = { title: 'Maxima UnEdit', keys: ['a', 'b', 'c'], index: 1, id: 'album:1' };
  const ipad = patchProgress(emptyState(), work, { 'album:1': 'b' }, 100);
  const phone = patchProgress(emptyState(), { ...work, index: 2 }, { 'album:1': 'c' }, 200);
  assert.equal(mergeStates(ipad, phone).progress?.work?.index, 2);
  assert.equal(mergeStates(phone, ipad).progress?.work?.index, 2);
  assert.equal(mergeStates(ipad, emptyState()).progress?.places['album:1'], 'b');
  const back = readState(JSON.parse(JSON.stringify(phone)));
  assert.deepEqual(back?.progress?.work, { ...work, index: 2 });
  assert.equal(readState({ photos: {}, progress: { work: { title: 'x', keys: [] } } })?.progress?.work, null);
});

test('stamp: on a widget the corner date sits inside the rounded corner', () => {
  const plain = spotOf('br', 2280, 1154)!;
  const widget = spotOf('br', 2280, 1154, true)!;
  const r = 0.13 * 1154;
  assert.ok((1 - widget.at[0]) * 2280 >= r, 'right edge clear of the curve');
  assert.ok(widget.at[1] < plain.at[1]);
  assert.equal(spotOf('bm', 2280, 1154, true)!.align, 'center');
});

test('a reject note goes in the proof caption and survives a read', () => {
  const c = proofCaption({ t: Date.UTC(2026, 11, 20, 15), reason: 'Rejected', note: '  Glare on the hood ' });
  assert.ok(c.startsWith('Frame · Rejected · Glare on the hood · Rejected'));
  assert.ok(!proofCaption({ t: 0, reason: 'Rejected', note: '  ' }).includes('·  ·'));
  const s = readState({ ...emptyState(), photos: { a: { ...emptyRec(), verdict: 'reject', note: 'Glare' }, b: { ...emptyRec(), note: '   ' } } })!;
  assert.equal(s.photos.a.note, 'Glare');
  assert.equal(s.photos.b.note, null);
});

test('a shared crop is matched to its size by shape, and Desktop opens on iPad', () => {
  const p = { id: 'x', key: 'k', t: Date.UTC(2025, 8, 25, 14), w: 4032, h: 3024 } as any;
  const crop = (rect: number[]) => ({ rect, asset: 'a', file: null, look: false, stampAt: null, at: 1 });
  const rec = { ...emptyRec(), crops: { widget: crop([0, 0.2, 1, 0.66]), ipad: crop([0.1, 0.1, 0.8, 0.77]), desktop: crop([0.1, 0.1, 0.8, 0.6]) } } as any;
  const sizes = BUILT_IN;
  const widget = sizes.find((s) => s.id === 'widget')!;
  assert.equal(cropSizeOf(rec, p, sizes, widget.w ?? 2280, widget.h ?? 1154), 'widget');
  assert.equal(cropSizeOf(rec, p, sizes, 1920, 1080), 'ipad');
  assert.equal(cropSizeOf(rec, p, sizes, 4032, 3024), null);
  assert.equal(cropSizeOf(rec, p, sizes, 1000, 1000), null);
  assert.match(dayKey(Date.UTC(2025, 8, 25, 14)), /^2025-09-2[45]$/);
});
