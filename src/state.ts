import { BUILT_IN, healSizes } from './sizes';
import type { Marks, PhotoRec, Progress, Settings, State, WorkSet } from './types';

/**
 * What Frame remembers, shared between iPhone and iPad through one file in iCloud.
 *
 * Both devices can change things at the same time, so nothing is ever "the newest copy wins" for the
 * whole file: each photo keeps whichever version was changed last, and settings go by their own time.
 * Anything this version doesn't know about (written by a newer Frame) stays in when it saves again.
 */

export function defaultSettings(): Settings {
  return {
    savedAt: 0,
    sizes: BUILT_IN.map((s) => ({ ...s })),
    boatOff: 5,
    boatFar: 7,
    carTurn: 3,
    look: { profile: 'auto', strength: 100, on: false },
    stamp: { on: true, time: false },
    keepPlace: true,
  };
}

export function emptyState(): State {
  return { v: 1, settings: defaultSettings(), photos: {}, made: [], tidy: {}, gone: [] };
}

export const emptyRec = (): PhotoRec => ({ updatedAt: 0, marks: null, verdict: null, reason: null, proof: null, crops: {}, skip: [] });

type Loose = Record<string, any>;
const isThing = (x: unknown): x is Loose => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function readSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isThing(raw)) return d;
  return {
    ...raw,
    savedAt: num(raw.savedAt, 0),
    sizes: healSizes(raw.sizes),
    boatOff: num(raw.boatOff, d.boatOff),
    boatFar: num(raw.boatFar, d.boatFar),
    carTurn: num(raw.carTurn, d.carTurn),
    look: { ...d.look, ...(isThing(raw.look) ? raw.look : null) },
    stamp: { ...d.stamp, ...(isThing(raw.stamp) ? raw.stamp : null) },
    keepPlace: typeof raw.keepPlace === 'boolean' ? raw.keepPlace : d.keepPlace,
  } as Settings;
}

function readRec(raw: unknown): PhotoRec | null {
  if (!isThing(raw)) return null;
  return {
    ...raw,
    updatedAt: num(raw.updatedAt, 0),
    marks: isThing(raw.marks) ? (raw.marks as Marks) : null,
    verdict: raw.verdict === 'memory' || raw.verdict === 'reject' ? raw.verdict : null,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    note: typeof raw.note === 'string' && raw.note.trim() ? raw.note : null,
    proof: typeof raw.proof === 'string' ? raw.proof : null,
    crops: isThing(raw.crops) ? raw.crops : {},
    skip: strings(raw.skip),
  } as PhotoRec;
}

function readWork(raw: unknown): WorkSet | null {
  if (!isThing(raw) || typeof raw.title !== 'string' || !Array.isArray(raw.keys)) return null;
  const keys = strings(raw.keys);
  if (!keys.length) return null;
  return { title: raw.title, keys, index: Math.max(0, Math.min(keys.length - 1, Math.round(num(raw.index, 0)))), id: typeof raw.id === 'string' ? raw.id : null };
}

function readProgress(raw: unknown): Progress | undefined {
  if (!isThing(raw)) return undefined;
  const places: Record<string, string> = {};
  if (isThing(raw.places)) for (const [k, v] of Object.entries(raw.places)) if (typeof v === 'string') places[k] = v;
  return { savedAt: num(raw.savedAt, 0), work: readWork(raw.work), places };
}

/** Reads a saved state, whatever version wrote it. Null when it isn't one. */
export function readState(raw: unknown): State | null {
  if (!isThing(raw) || !isThing(raw.photos)) return null;
  const photos: Record<string, PhotoRec> = {};
  for (const [k, v] of Object.entries(raw.photos)) {
    const r = readRec(v);
    if (r) photos[k] = r;
  }
  const tidy: Record<string, string[]> = {};
  if (isThing(raw.tidy)) for (const [k, v] of Object.entries(raw.tidy)) tidy[k] = strings(v);
  const progress = readProgress(raw.progress);
  return { ...raw, v: 1, settings: readSettings(raw.settings), photos, made: strings(raw.made), tidy, gone: strings(raw.gone), ...(progress ? { progress } : null) } as State;
}

/** How many deleted photos to remember (so the other device doesn't bring them back). */
const KEEP_GONE = 3000;

/** Puts two copies together: the newer version of each photo, the newer settings, everything made or deleted on either. */
export function mergeStates(a: State, b: State): State {
  const photos: Record<string, PhotoRec> = { ...a.photos };
  for (const [k, r] of Object.entries(b.photos)) {
    const mine = photos[k];
    if (!mine || r.updatedAt > mine.updatedAt) photos[k] = r;
  }
  const gone = [...new Set([...goneOf(a), ...goneOf(b)])].slice(-KEEP_GONE);
  const dead = new Set(gone);
  const tidy: Record<string, string[]> = {};
  for (const src of [a.tidy, b.tidy])
    for (const [k, v] of Object.entries(src)) {
      const list = [...new Set([...(tidy[k] ?? []), ...v])].filter((x) => !dead.has(x));
      if (list.length) tidy[k] = list;
    }
  const settings = b.settings.savedAt > a.settings.savedAt ? b.settings : a.settings;
  // Where you are in Crop: whichever device moved last.
  const progress = (b.progress?.savedAt ?? -1) > (a.progress?.savedAt ?? -1) ? b.progress : a.progress;
  return { ...b, ...a, v: 1, settings, photos, made: [...new Set([...a.made, ...b.made])], tidy, gone, ...(progress ? { progress } : null) } as State;
}

export const goneOf = (s: State): string[] => s.gone ?? [];

/** Changes one photo's record. */
export function patchPhoto(s: State, key: string, patch: Partial<PhotoRec>, now: number): State {
  const rec = { ...emptyRec(), ...s.photos[key], ...patch, updatedAt: Math.max(now, (s.photos[key]?.updatedAt ?? 0) + 1) };
  return { ...s, photos: { ...s.photos, [key]: rec } };
}

export function patchSettings(s: State, patch: Partial<Settings>, now: number): State {
  return { ...s, settings: { ...s.settings, ...patch, savedAt: Math.max(now, s.settings.savedAt + 1) } };
}

/** Where you are in Crop, for the other device. */
export function patchProgress(s: State, work: WorkSet | null, places: Record<string, string>, now: number): State {
  return { ...s, progress: { savedAt: Math.max(now, (s.progress?.savedAt ?? 0) + 1), work, places } };
}

/** Photos Frame made are remembered so they never show up as photos to sort. */
export const addMade = (s: State, keys: string[]): State => ({ ...s, made: [...new Set([...s.made, ...keys.filter(Boolean)])] });

/** An old crop or proof, kept for Clean up at the end of its session. */
export function addTidy(s: State, session: string, keys: (string | null | undefined)[]): State {
  const add = keys.filter((k): k is string => !!k);
  if (!add.length) return s;
  return { ...s, tidy: { ...s.tidy, [session]: [...new Set([...(s.tidy[session] ?? []), ...add])] } };
}

/** After Clean up: those photos are gone, on both devices. */
export function markGone(s: State, keys: string[]): State {
  const dead = new Set(keys);
  const tidy: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.tidy)) {
    const list = v.filter((x) => !dead.has(x));
    if (list.length) tidy[k] = list;
  }
  return { ...s, tidy, gone: [...new Set([...goneOf(s), ...keys])].slice(-KEEP_GONE) };
}

/** What Clean up would move to Recently Deleted for a session: rejected originals, their proofs, and old crops. */
export function cleanupList(s: State, session: string, keys: string[]): string[] {
  const dead = new Set(goneOf(s));
  const out: string[] = [];
  for (const k of keys) {
    const r = s.photos[k];
    if (r?.verdict !== 'reject') continue;
    out.push(k);
    if (r.proof) out.push(r.proof);
  }
  out.push(...(s.tidy[session] ?? []));
  return [...new Set(out)].filter((k) => !dead.has(k));
}

/** Everything Clean up would take, across all your shoots: rejects and their proofs, plus old crops. */
export function cleanupAll(s: State, keys: string[]): string[] {
  const out = new Set<string>();
  for (const id of Object.keys(s.tidy)) for (const k of cleanupList(s, id, [])) out.add(k);
  for (const k of cleanupList(s, '', keys)) out.add(k);
  return [...out];
}

export const parse = (text: string | null): unknown => {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
