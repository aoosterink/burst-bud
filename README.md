# Burst Bud

Action photo review: sort through burst shots and keep the one.

Find the keepers in a shoot full of bursts. Runs entirely in the browser; files are never uploaded and originals are never changed (saved copies carry your rotations).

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
