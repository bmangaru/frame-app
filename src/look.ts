/**
 * The Frame look's numbers. The Swift side uses these when it grades a crop, so changing them here
 * ships as a quick update (no new build). Anything left out falls back to the built-in value.
 *
 * Each profile: shadows (lift), highlights (pull down), contrast, clarity (soft local contrast),
 * vib (vibrance), sat (1 = none), warm (1 = none, higher is warmer), cool (takes grey-blue out of hazy skies).
 * The ...Scale numbers multiply every profile at once. Strength 100 in Setup is "as written here".
 */
export const LOOK_TUNE = {
  profiles: {
    sunset: { shadows: 0.38, highlights: 0.3, contrast: 0.2, clarity: 0.2, vib: 0.3, sat: 1.1, warm: 1.2, cool: 0 },
    haze: { shadows: 0.18, highlights: 0.22, contrast: 0.22, clarity: 0.3, vib: 0.35, sat: 1.14, warm: 1.0, cool: 2.5 },
    clear: { shadows: 0.26, highlights: 0.22, contrast: 0.18, clarity: 0.18, vib: 0.28, sat: 1.08, warm: 1.0, cool: 0 },
  },
  shadowsScale: 1.4,
  highlightsScale: 0.9,
  shadowRadius: 0.01,
  clarityRadius: 0.012,
  clarityScale: 0.9,
  contrastScale: 0.35,
  brightness: 0,
  vibScale: 1.1,
  warmKelvin: 2500,
  coolKelvin: 120,
  // Off: sharpening made the car look unnatural (Dec 27). Raise it a little (0.1–0.2) to bring some back.
  sharpen: 0,
  sharpenRadius: 1.2,
  // How Auto picks a profile from the sky (average color of the top half, 0–255).
  sunsetRedOverBlue: 1.08,
  sunsetRedMin: 90,
  hazeSatMax: 0.18,
  hazeLightMin: 120,
};
