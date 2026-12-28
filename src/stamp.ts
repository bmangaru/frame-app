import { clock } from './sessions';
import type { PhotoInfo, Pt, StampSpot } from './types';

/**
 * The date stamp: like the date old film cameras printed in the corner, so you can tell which
 * photo is on your wallpaper. White and quiet. It's drawn into the crop; the original never gets one.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "Oct 19, 2025", or "Oct 19, 2025 · 2:14 PM" with the time. */
export function stampText(t: number, time: boolean): string {
  const d = new Date(t);
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return time ? `${date} · ${clock(d)}` : date;
}

/** Where the stamp goes on a crop of this size: its anchor point (0–1) and which way the text runs from it. */
export type Spot = { at: Pt; align: 'left' | 'center' | 'right' };

/**
 * Bottom right on landscape crops. On Vertical (the iPhone) it sits in the middle, just above the
 * white swipe-up bar, clear of the flashlight and camera buttons. `at` is the bottom of the text.
 */
export function spotOf(spot: StampSpot, w: number, h: number, rounded = false): Spot | null {
  if (spot === 'off') return null;
  const m = 0.03 * Math.min(w, h);
  // A widget's rounded corners (about 13% of its height) would cut a corner date off, and the widget
  // can trim the edges a little too: tuck it in past the curve.
  const mx = rounded ? 0.17 * h : m;
  const my = rounded ? 0.07 * h : m;
  if (spot === 'bm') return { at: [0.5, h > w ? 0.968 : 1 - my / h], align: 'center' };
  if (spot === 'bl') return { at: [mx / w, 1 - my / h], align: 'left' };
  return { at: [1 - mx / w, 1 - my / h], align: 'right' };
}

/** A stamp you dragged: its middle sits where you let go. */
export const draggedSpot = (at: Pt): Spot => ({ at, align: 'center' });

/** Text height in pixels for a crop this size: about what the date looks like on that screen. */
export function stampPx(w: number, h: number): number {
  if (h > w * 1.1) return Math.round(0.033 * w);
  if (w > h * 1.1) return Math.round(0.019 * h);
  return Math.round(0.022 * w);
}

/**
 * Finds photos by what you read on a stamp: "Oct 19, 2025", "oct 19 2025 2:14 pm", "10/19/2025",
 * "2025-10-19" or just "Oct 19". With a time, only photos from that minute.
 */
export function findByStamp(query: string, photos: PhotoInfo[]): PhotoInfo[] {
  const q = query.trim().toLowerCase().replace(/[·,]/g, ' ').replace(/\s+/g, ' ');
  if (!q) return [];
  let month = -1;
  let day = -1;
  let year = -1;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(q);
  if (m) [year, month, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(q))) [month, day, year] = [Number(m[1]) - 1, Number(m[2]), m[3] ? Number(m[3]) : -1];
  else if ((m = /^([a-z]{3,9})\.? (\d{1,2})(?: (\d{4}))?/.exec(q))) {
    month = MONTHS_LONG.findIndex((x) => x.startsWith(m![1].slice(0, 3)));
    day = Number(m[2]);
    year = m[3] ? Number(m[3]) : -1;
  }
  if (month < 0 || month > 11 || day < 1 || day > 31) return [];
  if (year >= 0 && year < 100) year += 2000;
  const tm = /(\d{1,2}):(\d{2}) ?(am|pm)?/.exec(q.slice(m ? m[0].length : 0));
  let hour = -1;
  let minute = -1;
  if (tm) {
    hour = Number(tm[1]);
    if (tm[3] === 'pm' && hour < 12) hour += 12;
    if (tm[3] === 'am' && hour === 12) hour = 0;
    minute = Number(tm[2]);
  }
  return photos
    .filter((p) => {
      const d = new Date(p.t);
      if (d.getMonth() !== month || d.getDate() !== day) return false;
      if (year >= 0 && d.getFullYear() !== year) return false;
      if (hour >= 0 && (d.getHours() !== hour || d.getMinutes() !== minute)) return false;
      return true;
    })
    .sort((a, b) => b.t - a.t);
}
