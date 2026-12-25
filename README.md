# Frame

Brian's photo app, the fourth in the suite after Commute, Lift and Den. Pick photos with Apple's picker, or open a
whole album, then work through them in Crop: crop for each size, Reject, Memory or Save, then Next. Crops go into
albums in Photos (inside a "Frame" folder) and into iCloud Drive › Frame, so the PC wallpaper slideshow can use
Frame › Desktop directly.

## Updating

- **Quick update** (app code only): `npx eas-cli@latest update --channel production --environment production --message "Round N"`
- **Full build** (Swift, the share extension, a new package, app.json, icons): GitHub › Actions › "iOS build → TestFlight" › Run workflow.
  Raise `version` in app.json first.

## Where things are

- `App.tsx`: pages and sheets. New pages go here.
- `src/frame.tsx`: everything that saves: marks, verdicts, crops, albums, iCloud sync, the share inbox.
- `src/screens/`: Start (Pick photos, Open an album), Crop (the review: marks, checks, Reject, Memory, Save), Reject, Setup, sizes, date stamp, look, find by date.
- `src/sizes.ts`, `src/checks.ts`, `src/sessions.ts`, `src/tracking.ts`, `src/stamp.ts`, `src/meta.ts`, `src/proof.ts`, `src/state.ts`:
  the rules, with tests in `tests/` (`npm test`).
- `modules/frame-photos`: the Swift side (Photos, saving HEIC/JPEG, the Frame look, following the car and boat, iCloud, background prep).
- `targets/frame-share`: the "Frame" button in the share sheet.

## Good to know

- Frame never deletes anything by itself. Clean up moves rejects, proofs and old crops to Recently Deleted, and iOS asks first.
- Photo ids differ between iPhone and iPad, so shared state is keyed by Apple's iCloud ids.
- The shared state merges per photo by `updatedAt` and keeps fields it doesn't know, so an older Frame can't erase what a newer one added.
  Never leave a field out: save `null` or an empty list.
- Built-in sizes can be hidden, not deleted. Desktop is made from the iPad crop.
- Apple only lets Frame write captions and keywords into files Frame saves, not into originals.
- This repo is public: no keys, tokens, signing files or personal photos. The pretend photos in `src/demo.ts` are drawn, not real.
