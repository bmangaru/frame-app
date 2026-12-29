/** A point on a photo: 0–1 across and 0–1 down, on the photo the right way up. */
export type Pt = [number, number];
/** A box on a photo, 0–1: left, top, width, height. */
export type Rect = [number, number, number, number];

/** One photo in your library, as the Swift side lists it. */
export type PhotoInfo = {
  /** This device's id for the photo (different on your iPhone and iPad). */
  id: string;
  /** The same on every device (iCloud's id), so iPhone and iPad can share what you did. */
  key: string;
  /** When it was taken, in ms. */
  t: number;
  w: number;
  h: number;
  lat: number | null;
  lon: number | null;
};

/** Side view: the car's two ends. Front view: left headlight, right headlight, badge. */
export type View = 'side' | 'front';
/** Where the car goes in a crop: low center (on the bridge), or a lower corner. */
export type Place = 'center' | 'left' | 'right';

export type Marks = {
  view: View;
  /** Side: [front end, back end]. Front: [left light, right light, badge]. */
  car: Pt[] | null;
  /** The boat's two ends. */
  boat: Pt[] | null;
  place: Place;
  /** 'hand': you tapped them. 'track': followed from the first photo of the session. */
  by: 'hand' | 'track';
  /** Tracking lost the car or boat on this photo: it needs a look. */
  lost: boolean;
  /** Two points on the ridge or river edge, to line it up at your favorite height. */
  ridge?: Pt[] | null;
  /** The highest and lowest points to keep in the crop (top of the building, bottom of the car), for spacing. */
  span?: Pt[] | null;
  /** The bottom of the car (where the tires meet the road), to keep a set gap below it. (Before Measure.) */
  ground?: Pt[] | null;
  /** Measure: up to two points (say the bottom of the car and its right end); each shows its gap to the nearest edges. */
  measure?: Pt[] | null;
  /** Front shots: the side mirror, lined up on the corner spot (like the old cropper). Wins over the badge when set. */
  mirror?: Pt[] | null;
};

/** A crop you saved for one size. */
export type CropRec = {
  /** Which part of the photo, 0–1. */
  rect: Rect;
  /** The saved photo in Photos (its key), so a redo can tidy the old one. */
  asset: string | null;
  /** Its file name in iCloud Drive › Frame › <size>. */
  file: string | null;
  look: Look | null;
  /** Where the date stamp sits, 0–1 on the crop (null = the size's default spot). */
  stampAt: Pt | null;
  at: number;
};

export type Verdict = 'memory' | 'reject' | null;

/** Everything Frame remembers about one photo. Shared between iPhone and iPad by `key`. */
export type PhotoRec = {
  updatedAt: number;
  marks: Marks | null;
  verdict: Verdict;
  /** Why it was rejected, in words ("Boat too far · 4% wide, limit 7%"). */
  reason: string | null;
  /** Your own words on why you rejected it, typed on the Reject screen. */
  note?: string | null;
  /** The marked-up proof copy (its key). */
  proof: string | null;
  crops: Record<string, CropRec>;
  /** Sizes you said this photo isn't for. */
  skip: string[];
};

export type Profile = 'sunset' | 'haze' | 'clear';
export type Look = { profile: Profile; strength: number };

/** Where the date stamp goes on a size. bm = bottom middle, just above the swipe bar. */
export type StampSpot = 'br' | 'bl' | 'bm' | 'off';

export type Size = {
  id: string;
  name: string;
  /** Exact pixels, or null for "largest the photo allows" (then ratio is used). */
  w: number | null;
  h: number | null;
  /** Width ÷ height. */
  ratio: number;
  builtIn: boolean;
  hidden: boolean;
  /** The lock screen layout drawn over the crop, if any. */
  guide: 'vertical' | 'ipad' | 'widget' | null;
  /** Made automatically from another size's crop (Desktop from iPad). */
  from: string | null;
  stamp: StampSpot;
};

export type Settings = {
  savedAt: number;
  sizes: Size[];
  /** Reject when the boat is off the car's middle by more than this, % of the photo's width. */
  boatOff: number;
  /** Front shots: reject when the boat is narrower than this, % of the photo's width. */
  boatFar: number;
  /** Front shots: reject when the badge is this far off the middle of the headlights, % of the headlight gap. */
  carTurn: number;
  /** The Frame look on new crops. 'auto' picks sunset, haze or clear for each photo. */
  look: { profile: Profile | 'auto'; strength: number; on: boolean };
  stamp: { on: boolean; time: boolean };
  keepPlace: boolean;
  /** What Save does next: stay on the photo, go to the next size, or the next photo that needs this size. */
  /** Save a marked-up proof copy next to a rejected photo. Off: the proof showed up in your Photos timeline. */
  proofCopy?: boolean;
  afterSave?: 'stay' | 'size' | 'photo';
  /** One-time changes already made (so they happen once, on whichever device opens first). */
  migrated?: string[];
  /** Where the ridge line snaps to in each size, 0–1 from the top (43% if not set). */
  ridgeAt?: Record<string, number>;
  /** Room to leave above and below the top and bottom marks in each size, 0–1 of the crop's height. */
  fit?: Record<string, { top: number; bottom: number }>;
  /** Top + bottom: the same room above and below (instead of more road). */
  fitEven?: boolean;
  /** Room below the car's bottom in each size, 0–1 of the crop's height (12% if not set). */
  groundGap?: Record<string, number>;
  /** Measure: the gaps you chose for each size, one per point, to the edge nearest it. */
  measureGaps?: Record<string, Gap[]>;
};

/** What iPhone and iPad share through iCloud. */
export type State = {
  v: 1;
  settings: Settings;
  photos: Record<string, PhotoRec>;
  /** Photos Frame made (crops and proofs), so they never show up as photos to sort. */
  made: string[];
  /** Old crops and proofs waiting for Clean up, by the session they belong to. */
  tidy: Record<string, string[]>;
  /** Photos Clean up moved to Recently Deleted, so the other device doesn't bring them back. */
  gone: string[];
  /** Where you are in Crop (the set you're working through, and your place in each album), shared so the other device picks up there. */
  progress?: Progress;
};

/** A set of photos you're working through in Crop: picked, an album, a filter or a shoot. */
export type WorkSet = { title: string; keys: string[]; index: number; id?: string | null };

/** A measured point's gaps: how far it sits from its nearest side edge and its nearest top/bottom edge, 0–1 of the crop. */
export type Gap = { side: 'left' | 'right'; sideGap: number; end: 'top' | 'bottom'; endGap: number };

export type Progress = { savedAt: number; work: WorkSet | null; places: Record<string, string> };

export type Session = {
  /** The first photo's key. */
  id: string;
  photos: PhotoInfo[];
  start: number;
  end: number;
};
