import type { PhotoInfo } from './types';

/**
 * A pretend photo library, only for looking at Frame in a browser on a computer. Never used on a phone.
 * No real photos: each pretend photo is drawn from a few numbers (where the boat is, how big, the light).
 */
export type DemoScene = {
  /** Front view (car facing you in the lower right) or side view (car across the middle). */
  view: 'front' | 'side';
  /** The boat's left edge and width, 0–1 of the photo. */
  boatX: number;
  boatW: number;
  /** The car's badge, 0–1 across (front views). */
  badge: number;
  sky: string;
  hills: string;
};

const T = new Date();
const today = (h: number, m: number, s = 0) => new Date(T.getFullYear(), T.getMonth(), T.getDate(), h, m, s).getTime();
const back = (days: number, h: number, m: number) => new Date(T.getFullYear(), T.getMonth(), T.getDate() - days, h, m).getTime();

export const DEMO_SCENES: Record<string, DemoScene> = {};
export const DEMO_PHOTOS: PhotoInfo[] = [];

function add(id: string, t: number, scene: DemoScene, w = 4032, h = 2268) {
  DEMO_SCENES[id] = scene;
  DEMO_PHOTOS.push({ id, key: `cloud-${id}`, t, w, h, lat: 41.7, lon: -73.94 });
}

// Today: 20 front shots of a ship going down the river, like Brian's shoot. Close and big in 1–10,
// far by the bend in 11–20.
for (let i = 0; i < 20; i++) {
  const close = i < 10;
  const boatW = close ? 0.15 - i * 0.003 : 0.045 - (i - 10) * 0.001;
  const boatX = close ? 0.05 + i * 0.022 : 0.43 + (i - 10) * 0.004;
  add(`front-${i + 1}`, today(12, 5, i * 3), { view: 'front', boatX, boatW, badge: i === 14 ? 0.762 : 0.78, sky: '#6F9FD6', hills: '#3F5A35' });
}
// Yesterday at sunset: side views with a boat lining up behind the car.
for (let i = 0; i < 6; i++) add(`side-${i + 1}`, back(1, 18, 40) + i * 4000, { view: 'side', boatX: 0.3 + i * 0.035, boatW: 0.1, badge: 0.5, sky: '#E8A86A', hills: '#4A3524' });
// Last month: a hazy afternoon.
for (let i = 0; i < 4; i++) add(`haze-${i + 1}`, back(30, 15, 10) + i * 5000, { view: 'side', boatX: 0.6, boatW: 0.08, badge: 0.5, sky: '#B9C3CC', hills: '#7C7B6E' });
