import { stampText } from './stamp';
import type { Look, Marks } from './types';

/**
 * The caption and keywords written into the files Frame saves, so crops and proofs stay easy to find
 * in Photos search and in iCloud Drive on your PC. (Apple doesn't let apps add these to photos that
 * are already in your library, only to new ones.)
 */

const LOOK: Record<string, string> = { sunset: 'Sunset look', haze: 'Haze look', clear: 'Clear look' };

export function cropCaption(o: { size: string; t: number; view: Marks['view'] | null }): string {
  return ['Frame', `${o.size} crop`, stampText(o.t, false), o.view ? `${o.view} view` : null].filter(Boolean).join(' · ');
}

export function cropKeywords(o: { size: string; view: Marks['view'] | null; boat: boolean; look: Look | null; derived: boolean }): string[] {
  return dedupe(['Frame', o.size, 'Wallpaper', o.view === 'front' ? 'Front view' : o.view === 'side' ? 'Side view' : null, o.boat ? 'Boat' : null, o.look ? LOOK[o.look.profile] : null, o.derived ? 'Made from iPad crop' : null]);
}

export function proofCaption(o: { t: number; reason: string; note?: string | null }): string {
  const note = o.note?.trim();
  return `Frame · Rejected · ${note ? `${note} · ` : ''}${o.reason} · ${stampText(o.t, false)}`;
}

export const proofKeywords = (): string[] => ['Frame', 'Rejected', 'Proof'];

/** The end of a saved file's name: "IMG_1479" + " Vertical". */
export const fileSuffix = (size: string) => ` ${size}`;
export const proofSuffix = ' Rejected proof';

const dedupe = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];
