import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { DEMO_PHOTOS, DEMO_SCENES } from '../../src/demo';
import type { PhotoInfo, Profile } from '../../src/types';

type Sub = { remove(): void };
export type Access = 'full' | 'limited' | 'denied' | 'ask';
export type Saved = { id: string; key: string; file: string; look?: { profile: Profile; strength: number } };
export type RawTrack = { car?: number[]; boat?: number[]; carSure?: number; boatSure?: number };
export type RawPhoto = Omit<PhotoInfo, 'lat' | 'lon'> & { lat?: number; lon?: number };
export type RawAlbum = { id: string; name: string; count: number; cover?: string | null };
export type InboxItem = { t: number; w: number; h: number };

/** Frame's native side (modules/frame-photos/ios). */
export type NativeFrame = {
  addListener(event: 'onLibrary', fn: () => void): Sub;
  access(): Access;
  askAccess(): Promise<Access>;
  pickMore(): Promise<void>;
  photos(sinceMs: number): Promise<RawPhoto[]>;
  /** Apple's photo picker. Resolves with what you picked (empty if you cancelled). */
  pickPhotos(): Promise<RawPhoto[]>;
  /** Your albums (and Favorites), with how many photos each has. */
  albums(): Promise<RawAlbum[]>;
  /** Every photo in an album, oldest first. */
  albumPhotos(id: string): Promise<RawPhoto[]>;
  localIds(keys: string[]): Promise<Record<string, string>>;
  addToAlbum(album: string, ids: string[]): Promise<void>;
  removeFromAlbum(album: string, ids: string[]): Promise<void>;
  renameSize(old: string, name: string): Promise<void>;
  deletePhotos(ids: string[]): Promise<boolean>;
  render(json: string): Promise<Saved>;
  /** Renames one of Frame's albums only if it exists and the new name is free. Missing on builds before 1.0.3. */
  renameIfFree?(oldName: string, newName: string): Promise<boolean>;
  /** The Frame look's numbers (src/look.ts). Missing on builds before 1.0.2. */
  setLook?(json: string): void;
  lookPreview(id: string, profile: string, strength: number, maxPx: number): Promise<string>;
  autoLook(id: string, key: string): Promise<Profile>;
  track(json: string): Promise<RawTrack[]>;
  cloudOn(): boolean;
  readState(): Promise<string>;
  writeState(text: string): Promise<void>;
  deleteDrive(folder: string, name: string): Promise<void>;
  takeInbox(): string;
};

/** A pretend library, only for looking at Frame in a browser on a computer. Never used on a phone. */
function demoModule(): NativeFrame {
  let n = 0;
  let cloud = '';
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  return {
    addListener: () => ({ remove() {} }),
    access: () => 'full',
    askAccess: async () => 'full',
    pickMore: async () => {},
    photos: async (since) => DEMO_PHOTOS.filter((p) => p.t > since).map((p) => ({ ...p, lat: p.lat ?? undefined, lon: p.lon ?? undefined })),
    pickPhotos: async () => (await wait(300), DEMO_PHOTOS.slice(0, 6).map((p) => ({ ...p, lat: p.lat ?? undefined, lon: p.lon ?? undefined }))),
    albums: async () => [
      { id: 'river', name: 'River', count: DEMO_PHOTOS.length, cover: DEMO_PHOTOS[0]?.id ?? null },
      { id: 'fav', name: 'Favorites', count: 4, cover: DEMO_PHOTOS[3]?.id ?? null },
    ],
    albumPhotos: async (id) => (id === 'fav' ? DEMO_PHOTOS.slice(0, 4) : DEMO_PHOTOS).map((p) => ({ ...p, lat: p.lat ?? undefined, lon: p.lon ?? undefined })),
    localIds: async (keys) => Object.fromEntries(keys.map((k) => [k, k.replace(/^cloud-/, '')])),
    addToAlbum: async () => {},
    removeFromAlbum: async () => {},
    renameSize: async () => {},
    deletePhotos: async () => (await wait(300), true),
    render: async (json) => {
      await wait(400);
      const job = JSON.parse(json);
      n++;
      return { id: `made-${n}`, key: `cloud-made-${n}`, file: job.driveFolder ? `IMG_${1478 + n}${job.suffix}.jpg` : '', look: job.look ? { profile: job.lookAuto ? 'clear' : job.look.profile, strength: job.look.strength } : undefined };
    },
    setLook: () => {},
    renameIfFree: async () => false,
    lookPreview: async () => '',
    autoLook: async (id) => (DEMO_SCENES[id]?.sky === '#E8A86A' ? 'sunset' : DEMO_SCENES[id]?.sky === '#B9C3CC' ? 'haze' : 'clear'),
    // Pretend tracking: finds the boat where the pretend photo drew it.
    track: async (json) => {
      const job = JSON.parse(json) as { ids: string[]; car: number[] | null; boat: number[] | null };
      await wait(500);
      return job.ids.map((id, i) => {
        const s = DEMO_SCENES[id];
        const r: RawTrack = {};
        if (job.car) {
          r.car = job.car;
          r.carSure = 1;
        }
        if (job.boat && s) {
          const h = job.boat[3] * (s.boatW / Math.max(0.001, job.boat[2]));
          r.boat = i === 0 ? job.boat : [s.boatX, job.boat[1] + (job.boat[3] - h) / 2, s.boatW, h];
          r.boatSure = 0.9;
        }
        return r;
      });
    },
    cloudOn: () => true,
    readState: async () => cloud,
    writeState: async (text) => {
      cloud = text;
    },
    deleteDrive: async () => {},
    takeInbox: () => '[]',
  };
}

const Native = requireOptionalNativeModule<NativeFrame>('FramePhotos') ?? (Platform.OS === 'web' ? demoModule() : null);

export default Native;
