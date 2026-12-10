# Burst Bud

Action photo review: sort through burst shots and keep the one.

Find the keepers in a shoot full of bursts. Runs entirely in the browser; files are never uploaded and originals are never changed (saved copies carry your rotations).

**Privacy.** Your files never leave your browser. The app sends anonymous usage stats and error reports, never file names, to see what to fix. You can switch it off in Settings; the full details are in the app's privacy dialog. The totals are public: [what to support](https://eu.posthog.com/shared/dtra6aU5ULqNZsAJHVK05eHxNUkFpA).

## Run

```bash
npm install
npm run dev
```

Test data:

- `node scripts/make-test-folder.mjs <folder>`: a test shoot with tricky cases (close gaps, two camera bodies, RAW twins, no-EXIF photos, videos; needs `ffmpeg`).
- `node scripts/make-many-bursts.mjs <folder> 100`: a large shoot (~1,000 photos in 100 bursts) for performance checks.
- `node scripts/make-intro-surf.mjs <photo>`: rebuilds the intro background `public/assets/intro-surf.webp` with the keeper frame.

## How it works

- **Import**: pick a folder (Chrome/Edge/Arc use the File System Access picker; other browsers fall back to a folder upload input). Subfolders are walked recursively. JPG/PNG/WebP/AVIF/HEIC, RAW (a RAW with a same-named JPG is attached to it rather than shown twice) and videos.
- **Bursts**: photos are sorted by EXIF `DateTimeOriginal` + `SubSecTimeOriginal` (file date when missing). A new burst starts when the gap to the previous photo is greater than the burst gap, or when the folder changes. Videos are never grouped.
- **Review**: press and hold the photo and slide toward either edge to seek through the burst; release to stop. Also: drag the bar under the strip, scroll/trackpad, ← →.
- **Zoom**: Z or double-click goes to 100% (one photo pixel per screen pixel) around the pointer; pinch or ⌘/Ctrl-scroll zooms freely, drag or scroll pans, Z/Esc back to fit. Zoom stays put while stepping frames in a burst, to compare sharpness.
- **Room for the photo**: the frame takes the photo's own shape (portrait photos get a tall frame); Keep / Archive sit inside the photo and show on hover. F hides the top bar and filmstrip (remembered), ⇧F toggles browser full screen.
- **Videos**: start playing as soon as you get to one, with sound (muted with a hint when the browser won't allow it), and pick up where you left them. The controls are our own, so the keys keep working: ← → seek 5 s (⇧ for 1 s), P plays or pauses, M mutes (remembered), ↑ ↓ go to the next item. Settings (the sliders button in the top bar) turn autoplay and starting with sound on or off; they're kept in this browser.
- **Rotate**: R turns the burst a quarter turn clockwise, ⇧R the other way, ⌥R only this photo (or the ↻ button and its menu). Undoable, saved per folder. Saved copies carry the turn without touching the image data: JPEG and PNG through the EXIF orientation, MP4/MOV through the display matrix. WebP and WebM/MKV get a rotation tag many apps ignore (WebM/MKV only when the file has padding to hold it); other formats and RAW twins keep their original orientation. The save dialog lists those.
- **Labels**: Keep (K), archive the unkept rest of a burst (A), or archive every unkept photo in the shoot. Every action is undoable (⌘Z or the toast). Labels are saved in localStorage per folder.

## Code map

- `src/lib/scan.ts`: folder walking, RAW pairing, EXIF capture times
- `src/lib/group.ts`: burst grouping (tested in `src/lib/__tests__`)
- `src/lib/images.ts`: thumbnail and preview decoding with LIFO queues and an LRU of decoded previews
- `src/lib/store.ts`: review state, filters, rotations, undo, persistence
- `src/lib/rotate.ts`: lossless quarter turns per format (tested in `src/lib/__tests__`, video tests need `ffmpeg`)
- `src/lib/settings.ts`: the viewer's settings (autoplay, sound), kept in localStorage
- `src/lib/video.ts`: the video element pool (buffered neighbours, positions) and keyboard control
- `src/components/Stage.tsx`: the focus wave, hold-and-slide seeking, scrub strip
- `src/lib/analytics/`: anonymous usage stats and failure reports (PostHog, cookieless); `docs/event-catalogue.md` lists every event and property, and the build only lets those through
- `src/components/PrivacyDialog.tsx`: what is tracked and the switch to turn it off

## Analytics and failure reports

Nothing is sent without `VITE_POSTHOG_KEY`, from localhost or Vercel previews (unless the dev override is on: the "Send analytics" developer option or `?analytics=on`, which sends as `environment: dev` with debug logging in the console), when the Settings switch is off, or when the browser sends Global Privacy Control or Do Not Track. The event catalogue is in [`docs/event-catalogue.md`](docs/event-catalogue.md); setting up the PostHog project, dashboards and the leak alert is in [`docs/analytics-setup.md`](docs/analytics-setup.md).

Environment variables (set them in Vercel for Production; all are optional, and the app builds and runs without any of them):

| Variable | When | What |
|---|---|---|
| `VITE_POSTHOG_KEY` | build | The PostHog project API key (public, starts with `phc_`). Without it the analytics layer does nothing. |
| `VITE_POSTHOG_HOST` | build | Where events go. Default `/a`, the reverse proxy to PostHog EU in `vercel.json` (and in the Vite dev server). |
| `HOG_PERSONAL_API_KEY` | build | A PostHog personal API key with `error_tracking:write`, to upload source maps so failure reports show readable stack traces. |
| `HOG_PROJECT_ID` | build | The PostHog project ID for the upload. Set both `HOG_*` variables or neither: with neither the upload is skipped; with both, a failed upload fails the build. |
| `HOG_HOST` | build | PostHog's app host for the upload. Default `https://eu.posthog.com`. |
| `VERCEL_GIT_COMMIT_SHA`, `VERCEL_ENV` | build | Set by Vercel. The commit is the release name on every event and on the source maps; `VERCEL_ENV` tells production from previews. |

Checks: `npm run build` runs the analytics tests (the canary, allowlist and storage checks) before the Vite build. `npm run test:smoke` runs the Playwright smoke test (see `e2e/`), which imports a folder of canary file names and fails if any name, path or IP shows up in what would be sent.
