import type { PhotoInfo, Session } from './types';

/** A new session starts after a gap this long… */
export const GAP_MS = 10 * 60_000;
/** …or this far away (km), when both photos know where they were taken. */
export const AWAY_KM = 0.4;

export function km(a: Pick<PhotoInfo, 'lat' | 'lon'>, b: Pick<PhotoInfo, 'lat' | 'lon'>): number | null {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return null;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/**
 * Groups photos into shoots: photos taken within 10 minutes of the one before, at the same spot.
 * Newest shoot first; photos inside a shoot oldest first, the order you took them.
 */
export function groupSessions(photos: PhotoInfo[]): Session[] {
  const list = photos.slice().sort((a, b) => a.t - b.t);
  const out: Session[] = [];
  let cur: PhotoInfo[] = [];
  for (const p of list) {
    const last = cur[cur.length - 1];
    const far = last ? km(last, p) : null;
    if (last && (p.t - last.t > GAP_MS || (far != null && far > AWAY_KM))) {
      out.push(make(cur));
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) out.push(make(cur));
  return out.reverse();
}

const make = (photos: PhotoInfo[]): Session => ({ id: photos[0].key, photos, start: photos[0].t, end: photos[photos.length - 1].t });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today 12:05 PM", "Yesterday 6:40 PM", "Oct 19, 2025 2:14 PM". */
export function sessionTitle(start: number, now: number): string {
  const d = new Date(start);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  const time = clock(d);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Yesterday ${time}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${time}`;
}

export function clock(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
