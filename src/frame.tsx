import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { cropSizeOf } from './find';
import { AppState } from 'react-native';
import Native, { type Access } from '../modules/frame-photos';
import { rejectReason } from './checks';
import { LOOK_TUNE } from './look';
import * as haptic from './haptics';
import { cropCaption, cropKeywords, fileSuffix, proofCaption, proofKeywords, proofSuffix } from './meta';
import { proofShapes } from './proof';
import { groupSessions } from './sessions';
import { derivedRect, madeFrom, outputSize } from './sizes';
import { draggedSpot, spotOf, stampPx, stampText } from './stamp';
import { addMade, addTidy, cleanupAll, cleanupList, emptyRec, emptyState, markGone, mergeStates, parse, patchPhoto, patchProgress, patchSettings, readState } from './state';
import { applyTrack, trackJobs, type TrackResult } from './tracking';
import type { CropRec, Look, Marks, PhotoInfo, PhotoRec, Place, Profile, Pt, Rect, Session, Settings, Size, State } from './types';
import type { WorkSet } from './types';

const STATE_KEY = 'frame.state';
const PHOTOS_KEY = 'frame.photos';
const LOCAL_KEY = 'frame.local';
/** Old crops and proofs you took back wait here (inside the Frame folder) until Clean up. */
/** Frame's album of untouched originals: every photo you've cropped, as it came off the camera (no crop, look or date). */
export const RAW_ALBUM = 'Raw photos';
/** The album earlier versions kept replaced crops in. It becomes Raw photos (see the move at start). */
export const OLD_ALBUM = 'Old crops';
/** The saved date stamp: fully white, with a soft dark shadow so it shows on pale ground too. */
export const STAMP_WHITE = 1;
export const STAMP_SHADOW = 0.65;

export type Notice = { id: number; text: string; undo?: () => void };
/** The photos you're working through in Crop: picked, an album, or one shoot. */
export type Work = WorkSet;
export type AlbumInfo = { id: string; name: string; count: number; cover: string | null };
type Local = {
  session: string | null;
  looks: Record<string, Profile>;
  work?: Work | null;
  extra?: PhotoInfo[];
  size?: string | null;
  hideLock?: boolean;
  only?: boolean;
  places?: Record<string, string>;
  progressAt?: number;
  onlyMissing?: boolean;
};

type Ctx = {
  ready: boolean;
  access: Access;
  state: State;
  settings: Settings;
  photos: PhotoInfo[];
  sessions: Session[];
  byKey: Map<string, PhotoInfo>;
  rec: (key: string) => PhotoRec;
  /** The shoot you're looking at (the newest one until you pick another). */
  session: Session | null;
  pickSession: (id: string) => void;
  /** Photos being tracked right now, by session id. */
  tracking: Record<string, boolean>;
  busy: string | null;
  notice: Notice | null;
  say: (text: string, undo?: () => void) => void;
  clearNotice: () => void;
  askAccess: () => Promise<void>;
  refresh: () => Promise<void>;
  mark: (p: PhotoInfo, marks: Marks | null) => void;
  /** Where the car goes in crops of this photo (low center or a corner). Doesn't change the marks. */
  setPlace: (p: PhotoInfo, place: Place) => void;
  keep: (p: PhotoInfo) => Promise<void>;
  memory: (p: PhotoInfo) => Promise<void>;
  /** Reject a photo. With `trash`, it goes straight to Photos' Recently Deleted instead of the Rejected album. */
  reject: (p: PhotoInfo, note?: string, trash?: boolean) => Promise<void>;
  /** Change the note on a photo you already rejected. */
  setNote: (p: PhotoInfo, note: string) => void;
  saveCrop: (p: PhotoInfo, size: Size, rect: Rect, o: { stampAt: Pt | null; look: boolean }) => Promise<void>;
  removeCrop: (p: PhotoInfo, size: Size) => Promise<void>;
  skipSize: (p: PhotoInfo, size: Size, skip: boolean) => void;
  cleanup: (session: Session) => Promise<number>;
  cleanupCount: (session: Session) => number;
  setSettings: (patch: Partial<Settings>) => void;
  renameSize: (size: Size, name: string) => void;
  lookFor: (p: PhotoInfo) => Promise<Look | null>;
  /** What you're working through in Crop, and its photos in order. */
  work: Work | null;
  workPhotos: PhotoInfo[];
  /**
   * Opens photos to work through. Resolves false if there was nothing to open. With an id (an album's),
   * it picks up at the photo you were on last time.
   */
  openWork: (title: string, list: PhotoInfo[], startKey?: string, id?: string) => boolean;
  /** Crop: the lock screen overlay hidden (just the photo, frame and thirds). */
  hideLock: boolean;
  setHideLock: (on: boolean) => void;
  /** Crop on iPad: a Desktop-only crop instead of iPad + Desktop. */
  desktopOnly: boolean;
  setDesktopOnly: (on: boolean) => void;
  setWorkIndex: (n: number) => void;
  /** The crop size you last picked in Crop. The next photo opens on it too. */
  lastSize: string | null;
  setLastSize: (id: string) => void;
  /** The next photo in the set; says so when you reach the end. */
  /** The next photo. With a size and "Only missing" on, the next one that still needs that size. */
  next: (sizeId?: string) => void;
  /** Next skips photos that already have the size (or were skipped, rejected or kept as a Memory). */
  onlyMissing: boolean;
  setOnlyMissing: (on: boolean) => void;
  /** Whether a photo still needs a crop for this size. */
  needs: (key: string, sizeId: string) => boolean;
  closeWork: () => void;
  /** Apple's photo picker. Resolves with the photos you picked (oldest first). */
  pickPhotos: () => Promise<PhotoInfo[]>;
  albums: () => Promise<AlbumInfo[]>;
  albumPhotos: (album: AlbumInfo) => Promise<PhotoInfo[]>;
  cleanupAllCount: number;
  cleanupEverything: () => Promise<number>;
  /** A photo sent from the share button, to open. */
  opened: PhotoInfo | null;
  clearOpened: () => void;
  cloud: 'off' | 'on' | 'waiting';
};

const FrameContext = createContext<Ctx | null>(null);
export const useFrame = () => {
  const c = useContext(FrameContext);
  if (!c) throw new Error('useFrame outside FrameProvider');
  return c;
};

export function FrameProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  // True once the first iCloud read is done (one-time changes wait for it).
  const [synced, setSynced] = useState(false);
  const [access, setAccess] = useState<Access>(() => Native?.access() ?? 'denied');
  const [state, setStateRaw] = useState<State>(emptyState);
  const [photos, setPhotos] = useState<PhotoInfo[]>([]);
  const [local, setLocalRaw] = useState<Local>({ session: null, looks: {} });
  const [tracking, setTracking] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [opened, setOpened] = useState<PhotoInfo | null>(null);
  const [cloud, setCloud] = useState<Ctx['cloud']>('off');

  const stateRef = useRef(state);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const localRef = useRef(local);
  const saveLater = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const trackLater = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // ---------------- Saving: on this device right away, to iCloud a moment later ----------------

  const pushCloud = useCallback(async () => {
    if (!Native?.cloudOn()) return setCloud('off');
    try {
      // Take in the other device's changes first, so neither side loses anything.
      const theirs = readState(parse(await Native.readState()));
      const merged = theirs ? mergeStates(stateRef.current, theirs) : stateRef.current;
      if (merged !== stateRef.current) {
        stateRef.current = merged;
        setStateRaw(merged);
        AsyncStorage.setItem(STATE_KEY, JSON.stringify(merged)).catch(() => {});
      }
      await Native.writeState(JSON.stringify(merged));
      setCloud('on');
    } catch {
      setCloud('waiting');
    }
  }, []);

  const setState = useCallback(
    (fn: (s: State) => State) => {
      const next = fn(stateRef.current);
      if (next === stateRef.current) return;
      stateRef.current = next;
      setStateRaw(next);
      AsyncStorage.setItem(STATE_KEY, JSON.stringify(next)).catch(() => {});
      clearTimeout(saveLater.current);
      saveLater.current = setTimeout(pushCloud, 1500);
    },
    [pushCloud],
  );

  const setLocal = useCallback((fn: (l: Local) => Local) => {
    localRef.current = fn(localRef.current);
    setLocalRaw(localRef.current);
    AsyncStorage.setItem(LOCAL_KEY, JSON.stringify(localRef.current)).catch(() => {});
  }, []);

  const say = useCallback((text: string, undo?: () => void) => setNotice({ id: Date.now(), text, undo }), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.undo ? 7000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // ---------------- Your photos ----------------

  const made = useMemo(() => new Set([...state.made, ...state.gone]), [state.made, state.gone]);
  const madeRef = useRef(made);
  madeRef.current = made;
  const visible = useMemo(() => photos.filter((p) => !made.has(p.key)), [photos, made]);
  const sessions = useMemo(() => groupSessions(visible), [visible]);
  const extra = local.extra;
  const byKey = useMemo(() => new Map([...(extra ?? []), ...photos].map((p) => [p.key, p])), [photos, extra]);
  const byKeyRef = useRef(byKey);
  byKeyRef.current = byKey;
  const session = useMemo(() => sessions.find((s) => s.id === local.session) ?? sessions[0] ?? null, [sessions, local.session]);

  const refresh = useCallback(async () => {
    if (!Native) return;
    const a = Native.access();
    setAccess(a);
    if (a !== 'full' && a !== 'limited') return;
    try {
      const raw = await Native.photos(0);
      const list: PhotoInfo[] = raw.map((p) => ({ ...p, lat: p.lat ?? null, lon: p.lon ?? null }));
      photosRef.current = list;
      setPhotos(list);
      AsyncStorage.setItem(PHOTOS_KEY, JSON.stringify(list)).catch(() => {});
    } catch {}
  }, []);

  const askAccess = useCallback(async () => {
    if (!Native) return;
    const a = await Native.askAccess();
    setAccess(a);
    if (a === 'full' || a === 'limited') await refresh();
  }, [refresh]);

  // ---------------- Starting up, and coming back ----------------

  const takeInbox = useCallback(() => {
    let items: { t: number; w: number; h: number }[] = [];
    try {
      items = JSON.parse(Native?.takeInbox() || '[]');
    } catch {}
    const last = items[items.length - 1];
    if (!last) return;
    const found = photosRef.current.filter((p) => Math.abs(p.t - last.t) < 1500).sort((a, b) => Math.abs(a.t - last.t) - Math.abs(b.t - last.t));
    // One of Frame's own crops (a widget photo, say) keeps its original's date: open that original, on that size.
    const st = stateRef.current;
    const asCrop = found.map((p) => ({ p, size: cropSizeOf(st.photos[p.key], p, st.settings.sizes, last.w, last.h) })).find((x) => x.size);
    const match = asCrop?.p ?? found.find((p) => (p.w === last.w && p.h === last.h) || (p.w === last.h && p.h === last.w)) ?? found[0];
    if (asCrop?.size) {
      const id = asCrop.size;
      setLocal((l) => ({ ...l, size: id }));
      const name = st.settings.sizes.find((z) => z.id === id)?.name ?? 'saved';
      say(`Opened the original of this ${name} crop. Adjust it and tap Save ${name} to replace it.`);
    }
    if (match) setOpened(match);
    else say("Couldn't find that photo in your library. If it's new, give iCloud a moment and try again.");
  }, [say, setLocal]);

  useEffect(() => {
    let gone = false;
    (async () => {
      const [rawState, rawPhotos, rawLocal] = await Promise.all([AsyncStorage.getItem(STATE_KEY), AsyncStorage.getItem(PHOTOS_KEY), AsyncStorage.getItem(LOCAL_KEY)]).catch(() => [null, null, null]);
      if (gone) return;
      const saved = readState(parse(rawState));
      if (saved) {
        stateRef.current = saved;
        setStateRaw(saved);
      }
      const cached = parse(rawPhotos);
      if (Array.isArray(cached)) {
        photosRef.current = cached as PhotoInfo[];
        setPhotos(cached as PhotoInfo[]);
      }
      const l = parse(rawLocal);
      if (l && typeof l === 'object') {
        localRef.current = { ...localRef.current, ...(l as Local) };
        setLocalRaw(localRef.current);
      }
      // The grade's numbers, so the Swift side uses the latest ones (they change with quick updates).
      try {
        Native?.setLook?.(JSON.stringify(LOOK_TUNE));
      } catch {}
      setReady(true);
      await pushCloud();
      setSynced(true);
      await refresh();
      takeInbox();
    })();
    const lib = Native?.addListener('onLibrary', () => refresh());
    const app = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      pushCloud();
      refresh().then(takeInbox);
    });
    return () => {
      gone = true;
      lib?.remove();
      app.remove();
    };
  }, [pushCloud, refresh, takeInbox]);

  // ---------------- One-time changes ----------------

  // Round 9: no effects by default (the Frame look stays off unless you turn it on for a crop), and the old
  // "Old crops" album becomes "Raw photos": its replaced crops leave it, and every photo you've cropped goes in.
  // Runs once iCloud has been read, so it happens on one device only (whichever opens first).
  useEffect(() => {
    if (!synced) return;
    const done = stateRef.current.settings.migrated ?? [];
    const add: string[] = [];
    if (!done.includes('look-off')) add.push('look-off');
    const raw = !!Native?.renameIfFree && !done.includes('raw-album');
    if (raw) add.push('raw-album');
    if (!add.length) return;
    setSettings({ ...(add.includes('look-off') ? { look: { ...stateRef.current.settings.look, on: false } } : null), migrated: [...done, ...add] });
    if (!raw || !Native?.renameIfFree) return;
    const N = Native;
    (async () => {
      const st = stateRef.current;
      // Replaced crops leave the old album (Clean up still has them), then it's renamed if Raw photos isn't there yet.
      const oldIds = await ids(Object.values(st.tidy).flat()).catch(() => [] as string[]);
      if (oldIds.length) await N.removeFromAlbum(OLD_ALBUM, oldIds).catch(() => {});
      await N.renameIfFree?.(OLD_ALBUM, RAW_ALBUM).catch(() => false);
      // Every original you've cropped goes in.
      const cropped = Object.entries(st.photos)
        .filter(([, r]) => r.crops && Object.keys(r.crops).length)
        .map(([k]) => k);
      const rawIds = cropped.length ? await ids(cropped).catch(() => [] as string[]) : [];
      if (rawIds.length) await N.addToAlbum(RAW_ALBUM, rawIds).catch(() => {});
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synced]);

  // ---------------- Marks and tracking ----------------

  const rec = useCallback((key: string) => state.photos[key] ?? emptyRec(), [state.photos]);

  const sessionOf = useCallback((key: string) => sessions.find((s) => s.photos.some((p) => p.key === key)) ?? null, [sessions]);

  const retrack = useCallback(
    async (s: Session) => {
      if (!Native) return;
      const jobs = trackJobs(s.photos, stateRef.current.photos);
      if (!jobs.length) return;
      setTracking((t) => ({ ...t, [s.id]: true }));
      try {
        for (const job of jobs) {
          const raw = await Native.track(JSON.stringify({ ids: job.ids, car: job.car, boat: job.boat }));
          const results: (TrackResult | null)[] = raw.map((r) => (r && (r.car || r.boat) ? { car: (r.car as Rect) ?? null, boat: (r.boat as Rect) ?? null, carSure: r.carSure ?? 0, boatSure: r.boatSure ?? 0 } : null));
          const found = applyTrack(job, results, stateRef.current.photos);
          const now = Date.now();
          setState((st) => Object.entries(found).reduce((acc, [k, m]) => (acc.photos[k]?.marks?.by === 'hand' ? acc : patchPhoto(acc, k, { marks: m }, now)), st));
        }
      } catch {
        say("Couldn't follow the car and boat through this shoot. You can still mark each photo yourself.");
      } finally {
        setTracking((t) => ({ ...t, [s.id]: false }));
      }
    },
    [setState, say],
  );

  const mark = useCallback(
    (p: PhotoInfo, marks: Marks | null) => {
      setState((s) => patchPhoto(s, p.key, { marks: marks ? { ...marks, by: 'hand', lost: false } : null }, Date.now()));
      const s = sessionOf(p.key);
      if (!s || s.photos.length < 2) return;
      clearTimeout(trackLater.current[s.id]);
      trackLater.current[s.id] = setTimeout(() => retrack(s), 600);
    },
    [setState, sessionOf, retrack],
  );

  const setPlace = useCallback(
    (p: PhotoInfo, place: Place) =>
      setState((s) => {
        const m = s.photos[p.key]?.marks;
        return m ? patchPhoto(s, p.key, { marks: { ...m, place } }, Date.now()) : s;
      }),
    [setState],
  );

  // ---------------- Keep, Memory, Reject ----------------

  const ids = useCallback(async (keys: string[]) => {
    const want = keys.filter(Boolean);
    if (!want.length || !Native) return [] as string[];
    const map = await Native.localIds(want).catch(() => ({}) as Record<string, string>);
    return want.map((k) => map[k]).filter((x): x is string => !!x);
  }, []);

  /** Back to undecided: out of Memories or Rejected (its proof waits for Clean up). */
  const keep = useCallback(
    async (p: PhotoInfo) => {
      const r = stateRef.current.photos[p.key];
      if (!r?.verdict || !Native) return;
      try {
        if (r.verdict === 'memory') await Native.removeFromAlbum('Memories', [p.id]);
        if (r.verdict === 'reject') {
          await Native.removeFromAlbum('Rejected', [p.id]);
          const proof = await ids([r.proof ?? '']);
          if (proof.length) await Native.removeFromAlbum('Rejected', proof);
        }
      } catch {}
      const s = sessionOf(p.key);
      setState((st) => addTidy(patchPhoto(st, p.key, { verdict: null, reason: null, proof: null }, Date.now()), s?.id ?? 'loose', [r.proof]));
    },
    [ids, sessionOf, setState],
  );

  const memory = useCallback(
    async (p: PhotoInfo) => {
      if (!Native) return;
      const was = stateRef.current.photos[p.key]?.verdict;
      if (was === 'memory') return keep(p);
      if (was === 'reject') await keep(p);
      try {
        await Native.addToAlbum('Memories', [p.id]);
      } catch {
        return say("Couldn't add it to Memories in Photos.");
      }
      setState((s) => patchPhoto(s, p.key, { verdict: 'memory' }, Date.now()));
      haptic.success();
    },
    [keep, setState, say],
  );

  const setNote = useCallback((p: PhotoInfo, note: string) => setState((s) => patchPhoto(s, p.key, { note: note.trim() || null }, Date.now())), [setState]);

  const reject = useCallback(
    async (p: PhotoInfo, note?: string, trash?: boolean) => {
      if (!Native) return;
      const st = stateRef.current;
      const why = note?.trim() || null;
      if (st.photos[p.key]?.verdict === 'memory') await keep(p);
      const m = st.photos[p.key]?.marks ?? null;
      const reason = rejectReason(m, st.settings);
      if (trash) {
        // iOS asks "Allow Frame to delete this photo?". If you say no, it's rejected the usual way instead.
        const ok = await Native.deletePhotos([p.id]).catch(() => false);
        if (ok) {
          setState((s) => markGone(patchPhoto(s, p.key, { verdict: 'reject', reason, note: why, proof: null }, Date.now()), [p.key]));
          haptic.thud();
          say('Moved to Recently Deleted. You can get it back for 30 days.');
          refresh();
          return;
        }
      }
      setBusy(st.settings.proofCopy ? 'Saving the proof copy…' : 'Rejecting…');
      try {
        // The original goes in first, so its proof lands right after it in the album.
        await Native.addToAlbum('Rejected', [p.id]);
        if (!st.settings.proofCopy) {
          setState((s) => patchPhoto(s, p.key, { verdict: 'reject', reason, note: why, proof: null }, Date.now()));
          haptic.thud();
          return;
        }
        const saved = await Native.render(
          JSON.stringify({
            id: p.id,
            rect: null,
            shapes: proofShapes(m, st.settings, p.w / p.h),
            keepPlace: st.settings.keepPlace,
            caption: proofCaption({ t: p.t, reason, note: why }),
            keywords: proofKeywords(),
            album: 'Rejected',
            suffix: proofSuffix,
          }),
        );
        setState((s) => addMade(patchPhoto(s, p.key, { verdict: 'reject', reason, note: why, proof: saved.key }, Date.now()), [saved.key]));
        haptic.thud();
      } catch (e) {
        say(`Couldn't reject it: ${e instanceof Error ? e.message : 'something went wrong'}`);
      } finally {
        setBusy(null);
      }
    },
    [keep, setState, say, refresh],
  );

  // ---------------- Crops ----------------

  const lookFor = useCallback(
    async (p: PhotoInfo): Promise<Look | null> => {
      // Only asked for when the Frame look switch is on for this crop.
      const l = stateRef.current.settings.look;
      if (l.profile !== 'auto') return { profile: l.profile, strength: l.strength };
      const known = localRef.current.looks[p.key];
      if (known) return { profile: known, strength: l.strength };
      const picked = (await Native?.autoLook(p.id, p.key).catch(() => 'clear' as Profile)) ?? 'clear';
      setLocal((x) => ({ ...x, looks: { ...x.looks, [p.key]: picked } }));
      return { profile: picked, strength: l.strength };
    },
    [setLocal],
  );

  /** Takes an old crop out of its album and its iCloud Drive file away. Clean up removes the photo later. */
  const retire = useCallback(
    async (old: CropRec | undefined, size: Size, sessionId: string, replacedFile: string | null) => {
      if (!old || !Native) return;
      const [oldId] = await ids([old.asset ?? '']);
      if (oldId) await Native.removeFromAlbum(size.name, [oldId]).catch(() => {});
      if (old.file && old.file !== replacedFile) await Native.deleteDrive(size.name, old.file).catch(() => {});
      setState((s) => addTidy(s, sessionId, [old.asset]));
    },
    [ids, setState],
  );

  const saveCrop = useCallback(
    async (p: PhotoInfo, size: Size, rect: Rect, o: { stampAt: Pt | null; look: boolean }) => {
      if (!Native) return;
      const st = stateRef.current;
      const s = st.settings;
      const m = st.photos[p.key]?.marks ?? null;
      const sessionId = sessionOf(p.key)?.id ?? 'loose';
      const look = o.look ? await lookFor(p) : null;
      // This size, plus any made from it (Desktop from iPad).
      const plan: { size: Size; rect: Rect; derived: boolean }[] = [{ size, rect, derived: false }];
      for (const d of madeFrom(s.sizes, size.id)) plan.push({ size: d, rect: derivedRect(p, rect, d.ratio), derived: true });
      setBusy(plan.length > 1 ? `Saving ${plan.map((x) => x.size.name).join(' and ')}…` : `Saving ${size.name}…`);
      try {
        for (const step of plan) {
          const [w, h] = outputSize(step.size, p, step.rect);
          const spot = s.stamp.on ? (step.derived || !o.stampAt ? spotOf(step.size.stamp, w, h, step.size.guide === 'widget') : draggedSpot(o.stampAt)) : null;
          const stamp = spot ? { text: stampText(p.t, s.stamp.time), at: spot.at, align: spot.align, px: stampPx(w, h), anchor: !step.derived && o.stampAt ? 'middle' : 'bottom', white: STAMP_WHITE, shadow: STAMP_SHADOW } : null;
          const saved = await Native.render(
            JSON.stringify({
              id: p.id,
              rect: step.rect,
              outW: w,
              outH: h,
              look,
              lookAuto: false,
              stamp,
              shapes: [],
              keepPlace: s.keepPlace,
              caption: cropCaption({ size: step.size.name, t: p.t, view: m?.view ?? null }),
              keywords: cropKeywords({ size: step.size.name, view: m?.view ?? null, boat: !!m?.boat, look, derived: step.derived }),
              album: step.size.name,
              suffix: fileSuffix(step.size.name),
              driveFolder: step.size.name,
              // The Photos widget gets a plain JPEG; everything else full-quality HEIC.
              format: step.size.guide === 'widget' ? 'jpeg' : 'heic',
            }),
          );
          const old = stateRef.current.photos[p.key]?.crops[step.size.id];
          await retire(old, step.size, sessionId, saved.file || null);
          const crop: CropRec = { rect: step.rect, asset: saved.key, file: saved.file || null, look: saved.look ?? look, stampAt: step.derived ? null : o.stampAt, at: Date.now() };
          setState((x) => {
            const r = x.photos[p.key] ?? emptyRec();
            return addMade(patchPhoto(x, p.key, { crops: { ...r.crops, [step.size.id]: crop }, skip: r.skip.filter((k) => k !== step.size.id) }, Date.now()), [saved.key]);
          });
        }
        // The untouched original goes in Raw photos, so you can always find it again (builds that know the album).
        if (Native.renameIfFree) await Native.addToAlbum(RAW_ALBUM, [p.id]).catch(() => {});
        haptic.success();
      } catch (e) {
        say(`Couldn't save the crop: ${e instanceof Error ? e.message : 'something went wrong'}`);
      } finally {
        setBusy(null);
      }
    },
    [lookFor, retire, sessionOf, setState, say],
  );

  const removeCrop = useCallback(
    async (p: PhotoInfo, size: Size) => {
      const st = stateRef.current;
      const sessionId = sessionOf(p.key)?.id ?? 'loose';
      const list = [size, ...madeFrom(st.settings.sizes, size.id)];
      for (const sz of list) {
        const old = stateRef.current.photos[p.key]?.crops[sz.id];
        if (!old) continue;
        await retire(old, sz, sessionId, null);
        setState((x) => {
          const crops = { ...(x.photos[p.key]?.crops ?? {}) };
          delete crops[sz.id];
          return patchPhoto(x, p.key, { crops }, Date.now());
        });
      }
      haptic.thud();
      say(`Removed the ${list.map((x) => x.name).join(' and ')} crop. It goes to Recently Deleted with Clean up.`);
    },
    [retire, sessionOf, setState, say],
  );

  const skipSize = useCallback(
    (p: PhotoInfo, size: Size, skip: boolean) =>
      setState((s) => {
        const r = s.photos[p.key] ?? emptyRec();
        const next = skip ? [...new Set([...r.skip, size.id])] : r.skip.filter((k) => k !== size.id);
        return patchPhoto(s, p.key, { skip: next }, Date.now());
      }),
    [setState],
  );

  // ---------------- Clean up ----------------

  const cleanupCount = useCallback(
    (s: Session) =>
      cleanupList(
        state,
        s.id,
        s.photos.map((p) => p.key),
      ).length,
    [state],
  );

  const cleanup = useCallback(
    async (s: Session) => {
      if (!Native) return 0;
      const keys = cleanupList(
        stateRef.current,
        s.id,
        s.photos.map((p) => p.key),
      );
      if (!keys.length) return 0;
      const local = await ids(keys);
      // iOS shows its own "Allow Frame to delete…?" here.
      const ok = local.length ? await Native.deletePhotos(local).catch(() => false) : true;
      if (!ok) return 0;
      setState((st) => markGone(st, keys));
      haptic.thud();
      say(`Moved ${keys.length} to Recently Deleted. You can get them back for 30 days.`);
      refresh();
      return keys.length;
    },
    [ids, setState, say, refresh],
  );

  const cleanupAllCount = useMemo(() => cleanupAll(state, [...byKey.keys()]).length, [state, byKey]);

  const cleanupEverything = useCallback(async () => {
    if (!Native) return 0;
    const keys = cleanupAll(stateRef.current, [...photosRef.current.map((p) => p.key), ...(localRef.current.extra ?? []).map((p) => p.key)]);
    if (!keys.length) return 0;
    const local = await ids(keys);
    // iOS shows its own "Allow Frame to delete…?" here.
    const ok = local.length ? await Native.deletePhotos(local).catch(() => false) : true;
    if (!ok) return 0;
    setState((st) => markGone(st, keys));
    haptic.thud();
    say(`Moved ${keys.length} to Recently Deleted. You can get them back for 30 days.`);
    refresh();
    return keys.length;
  }, [ids, setState, say, refresh]);

  // ---------------- Working through photos in Crop ----------------

  const toInfo = (raw: { id: string; key: string; t: number; w: number; h: number; lat?: number | null; lon?: number | null }): PhotoInfo => ({ ...raw, lat: raw.lat ?? null, lon: raw.lon ?? null });

  const openWork = useCallback(
    (title: string, list: PhotoInfo[], startKey?: string, id?: string) => {
      if (!list.length) return false;
      const known = new Set(photosRef.current.map((p) => p.key));
      const more = list.filter((p) => !known.has(p.key));
      // An album you've opened before picks up at the photo you were on.
      const want = startKey ?? (id ? localRef.current.places?.[id] : undefined);
      const at = want
        ? Math.max(
            0,
            list.findIndex((p) => p.key === want),
          )
        : 0;
      setLocal((l) => ({ ...l, work: { title, keys: list.map((p) => p.key), index: at, id: id ?? null }, extra: more.length ? more : [] }));
      return true;
    },
    [setLocal],
  );

  // Your place in Crop follows you between iPhone and iPad (through the shared iCloud file).
  // Theirs is newer: pick it up here.
  useEffect(() => {
    const pr = state.progress;
    if (!pr || pr.savedAt <= (localRef.current.progressAt ?? 0)) return;
    setLocal((l) => ({ ...l, work: pr.work, places: pr.places, progressAt: pr.savedAt }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.progress]);
  // Mine changed: share it (a moment later, so flicking through photos doesn't save on every tap).
  useEffect(() => {
    const pr = stateRef.current.progress;
    const mine = JSON.stringify({ w: local.work ?? null, p: local.places ?? {} });
    if (pr && mine === JSON.stringify({ w: pr.work, p: pr.places })) return;
    if (pr && pr.savedAt > (local.progressAt ?? 0)) return;
    const t = setTimeout(() => {
      const now = Date.now();
      setState((s) => patchProgress(s, localRef.current.work ?? null, localRef.current.places ?? {}, now));
      setLocal((l) => ({ ...l, progressAt: Math.max(now, l.progressAt ?? 0) }));
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local.work, local.places]);

  const work = local.work ?? null;
  const workPhotos = useMemo(() => (work ? work.keys.map((k) => byKey.get(k)).filter((p): p is PhotoInfo => !!p && !made.has(p.key)) : []), [work, byKey, made]);

  /** Moves to photo n, and remembers it for this album (so Open all picks up here next time). */
  const moveTo = (l: Local, n: number): Local => {
    if (!l.work) return l;
    const index = Math.max(0, Math.min(n, l.work.keys.length - 1));
    const key = l.work.keys[index];
    const places = l.work.id && key ? { ...(l.places ?? {}), [l.work.id]: key } : l.places;
    return { ...l, work: { ...l.work, index }, places };
  };
  const setWorkIndex = useCallback((n: number) => setLocal((l) => moveTo(l, n)), [setLocal]);

  const needs = useCallback((key: string, sizeId: string) => {
    const r = stateRef.current.photos[key];
    return !r || (!r.crops?.[sizeId] && !r.skip?.includes(sizeId) && !r.verdict);
  }, []);

  const next = useCallback(
    (sizeId?: string) => {
      const w = localRef.current.work;
      if (!w) return;
      if (sizeId && localRef.current.onlyMissing !== false) {
        const made = madeRef.current;
        for (let j = w.index + 1; j < w.keys.length; j++) {
          const k = w.keys[j];
          if (!made.has(k) && byKeyRef.current.has(k) && needs(k, sizeId)) return setLocal((l) => moveTo(l, j));
        }
        return say('No more photos after this one need this size.');
      }
      if (w.index >= w.keys.length - 1) return say('That was the last one.');
      setLocal((l) => (l.work ? moveTo(l, l.work.index + 1) : l));
    },
    [setLocal, say, needs],
  );

  const closeWork = useCallback(() => setLocal((l) => ({ ...l, work: null })), [setLocal]);

  const pickPhotos = useCallback(async () => {
    if (!Native) return [];
    const raw = await Native.pickPhotos().catch(() => []);
    return raw.map(toInfo).sort((a, b) => a.t - b.t);
  }, []);

  const albums = useCallback(async (): Promise<AlbumInfo[]> => (Native ? (await Native.albums().catch(() => [])).map((a) => ({ ...a, cover: a.cover ?? null })) : []), []);

  const albumPhotos = useCallback(async (a: AlbumInfo) => {
    if (!Native) return [];
    const raw = await Native.albumPhotos(a.id).catch(() => []);
    return raw.map(toInfo);
  }, []);

  // ---------------- Settings ----------------

  const setSettings = useCallback((patch: Partial<Settings>) => setState((s) => patchSettings(s, patch, Date.now())), [setState]);

  const renameSize = useCallback(
    (size: Size, name: string) => {
      const old = size.name;
      setState((s) => patchSettings(s, { sizes: s.settings.sizes.map((x) => (x.id === size.id ? { ...x, name } : x)) }, Date.now()));
      Native?.renameSize(old, name).catch(() => {});
    },
    [setState],
  );

  const value: Ctx = {
    ready,
    access,
    state,
    settings: state.settings,
    photos: visible,
    sessions,
    byKey,
    rec,
    session,
    pickSession: (id) => setLocal((l) => ({ ...l, session: id })),
    tracking,
    busy,
    notice,
    say,
    clearNotice,
    askAccess,
    refresh,
    mark,
    setPlace,
    keep,
    memory,
    reject,
    setNote,
    saveCrop,
    removeCrop,
    skipSize,
    cleanup,
    cleanupCount,
    setSettings,
    renameSize,
    lookFor,
    work,
    workPhotos,
    openWork,
    setWorkIndex,
    onlyMissing: local.onlyMissing !== false,
    setOnlyMissing: (on) => setLocal((l) => ({ ...l, onlyMissing: on })),
    needs,
    hideLock: !!local.hideLock,
    setHideLock: (on) => setLocal((l) => ({ ...l, hideLock: on })),
    desktopOnly: !!local.only,
    setDesktopOnly: (on) => setLocal((l) => ({ ...l, only: on })),
    lastSize: local.size ?? null,
    setLastSize: (id) => setLocal((l) => (l.size === id ? l : { ...l, size: id })),
    next,
    closeWork,
    pickPhotos,
    albums,
    albumPhotos,
    cleanupAllCount,
    cleanupEverything,
    opened,
    clearOpened: () => setOpened(null),
    cloud,
  };
  return <FrameContext.Provider value={value}>{children}</FrameContext.Provider>;
}
