# Event catalogue

> Copy of [spec/event-catalogue.md](https://github.com/aoosterink/burst-bud-planning/blob/main/spec/event-catalogue.md) from the planning repo, plus an appendix with the names the build adds. The analytics allowlist (`src/lib/analytics/catalogue.gen.json`) is generated from this file with `node scripts/catalogue-allowlist.mjs`; a unit test fails when the two drift apart.

Decided in [Finalise the event catalogue](https://github.com/aoosterink/burst-bud-planning/issues/7). Tool and packaging: [Choose the analytics tool and event packaging](https://github.com/aoosterink/burst-bud-planning/issues/5). Failures: [Choose the failure backend, scrubbing and hang detection](https://github.com/aoosterink/burst-bud-planning/issues/6). Vocabulary: the map's glossary.

## Rules that apply to every event

- **Only explicit code emits events.** No autocapture of clicks, DOM, console or URLs: file names live in about 20 DOM places and attributes.
- **No names, ever.** No file, folder or path strings and no EXIF dates or GPS, in any property. Error messages are static strings.
- **Rounding:** every count and size is rounded to 2 significant figures (37 → 37, 1,234 → 1,200, 4.37 GB → 4.4 GB).
- **Common properties on every event:** `visit_id` (in-memory), `release` (commit SHA), `app_version`, `environment` (`prod` / `dev`), `internal` (dev options unlocked), and, once a Shoot is open, `shoot_state` (`new` / `resumed`).
- **Off switch or GPC / Do Not Track:** the Visit sends nothing (see the "When nothing is sent" section of the [build spec](https://github.com/aoosterink/burst-bud-planning/blob/main/spec/README.md)).
- **Environments:**
  - localhost and Vercel previews send nothing, unless the override is on (dev options switch, or `?analytics=on`); they then send as `environment: dev`.
  - PostHog's "Filter out internal and test users" excludes `environment = dev` and `internal = true` by default.
  - posthog-js debug logging is on in dev.
- **Dev-only actions** (dev panel, archive-one, slow motion, reset, forget everything) are never measured.

## Vocabulary

- **Places:** `import`, `stage` (the large photo), `strip` (thumbnails under the photo), `navigator` (filmstrip bar), `overview`, `topbar`, `focusbar`, `toast`, `settings`, `shortcuts`, `whatsnew`, `save-dialog`, `confirm-dialog`, `auto` (no user action).
- **Inputs:** `click`, `tap` and `pen` (from the pointer type); `hold`; `drag`; `wheel`; `pinch`; `dblclick`; `drop`; `key:<key>` (the actual key, e.g. `key:K`, `key:Space`, `key:/`, `key:ArrowRight`, `key:⌘Z`).

## Live events (sent as they happen)

### Funnel

| Event | Properties | Why |
|---|---|---|
| `page_loaded` | settings snapshot (below), capability flags (below) | Funnel entry; the visit baseline |
| `shoot_opening` | `route`: `picker` / `upload` / `drop` / `resume` / `auto-resume`; `drop_kind`: `handle` / `entries` / `loose`; `picker_blocked` (bool, fell back to upload) | Which import routes people use, and who gets the second-best route |
| `shoot_scanned` | the Shoot profile, or `result: nothing-found` | Drop-off between scanning and opening |
| `shoot_opened` | `shoot_state`; `gap_ms` | The visit reached review |
| `first_review` | `method`: the first seek or label method | Engaged with a burst |
| `first_keep` | `place`, `input` | First sign of value |
| `save_dialog_opened` | `mode`: `folder` / `zip`; `keepers` | Intent to save |
| `save_started` | `mode`; `include_raw`; `new_folder` (folder mode); `zip_parts` (ZIP mode) | Committed to saving |
| `save_finished` | `outcome`: `completed` / `stopped` / `refused` / `failed`; `copied` / `skipped` / `failed` counts; `mode` | **Success** = `completed` with copied ≥ 1 (ZIP: built and the download started, since browsers don't report when a download finishes) |

A Visit can save more than once; every save emits its own `save_*` events.

### Shoot profile (properties on `shoot_scanned`)

- **Size:** `files_total`, `photos`, `videos`, `size_total`.
- **File types:** `ext_counts` (map of lower-case extension → count); `skipped_counts` (extension → count) plus `skipped_reasons` (`unsupported` / `decode-failed` → count).
- **Pairs and EXIF:** `raw_jpg_pairs`, `no_exif`.
- **Folders:** `subfolders`, `include_subfolders` (bool).
- **Camera:** `cameras` (make + model → count), `lenses` (model → count). Needs extra EXIF fields to be read.
- **Image shape:** `megapixels_min` / `megapixels_max`, `portrait_share` (0–1, 2 decimals).
- **Bursts, at the gap used:** `gap_ms`, `bursts`, `burst_len_median`, `burst_len_max`, `frame_interval_median_ms` (effectively the users' camera fps).

### Timings

| Event | Properties |
|---|---|
| `timing_import` | `route`; `scan_ms` (choose → photos ready, scan + EXIF); `local_copy_ms` (upload/drop routes); `files_total`; `size_total` |
| `timing_resume` | `resume_ms`; `route`: `resume` / `auto-resume`; `files_total` |
| `timing_first_photo` | `ms` until the first photo is visible after `shoot_opened` |
| `timing_save` | `mode`; `ms`; `files`; `bytes`; `outcome` |
| Web Vitals | LCP, INP and CLS through PostHog's web-vitals capture |

### Failures

These are PostHog `$exception` events, per [Choose the failure backend, scrubbing and hang detection](https://github.com/aoosterink/burst-bud-planning/issues/6):
- `failure_kind`: `crash` / `handled` / `hang`
- `phase`: `boot` / `import` / `resume` / `review` / `save`
- a fingerprint
- at most 10 per Visit, one per fingerprint (counted after that)

Known handled-failure sites to wire up (from the code inventory):
- session load/save and permission timeouts;
- local copy (OPFS/quota) failures;
- resume/reopen failure;
- picker blocked or errored, and scan errors;
- save folder refused, ZIP build failed, per-file copy failures (counted, not one event each);
- fullscreen refused;
- settings, labels and theme storage read/write failures.

A file that won't decode is a skipped file in the Shoot profile, not a Failure.

### Settings snapshot and capabilities (on `page_loaded`)

- **Returning:** `days_since_last_visit`: `first` / `0` / `1` / `2-3` / `4-7` / `8-14` / `15-30` / `31-90` / `90+`, from the date stored in `burst:last-visit` (date only, no ID; not written, and deleted, when tracking is off or GPC/DNT is on).
- **Settings:** `theme` (system / light / dark), `autoplay`, `sound`, `rotate_one`, `focus_mode`, `last_view` (timeline / overview), `versions_behind` (unseen What's new entries).
- **Capabilities:** `fs_access`, `opfs`, `fullscreen`, `pointer` (coarse / fine), `dpr`, `cpu_cores`, `device_memory_gb` (rounded).
- **From PostHog:** browser, OS, device type, screen and viewport, language, and time zone (`$timezone`). No location: cookieless mode drops the IP before GeoIP runs, so there is no country, city or region.

## Action summary (batched)

Sent every ~2 minutes, on `save_finished`, and on `visibilitychange → hidden` / `pagehide` (via `sendBeacon`). It holds the counts since the previous summary.

- `actions`: `action·place·input` → `{ count, first_at_s }`, where `first_at_s` is the seconds into the Visit at which that combination was first used.
- `seek`: per method (`hold-slide`, `wheel`, `strip`, `sliver`, `keys`, `navigator-drag`, `navigator-click`, `navigator-wheel`) → `{ gestures, frames }`. A gesture is one press-slide-release, or a wheel run ending after 300 ms of rest.
- `previews`: What's new item id or shortcut id → count (hover, focus or click).
- `visit_end` (last summary only): `exit-confirmed` / `exit-stayed` / `closed-unsaved` / `closed`.

### Actions to instrument

Action names are fixed; each is recorded per place and input as found in the code inventory.

- **Import:** `choose_folder`, `change_folder`, `include_subfolders`, `open_timeline`, `resume`.
- **Gap:** `gap_shorter`, `gap_longer`, `gap_typed`, `gap_stepped` (↑/↓ in the field), `gap_reverted` (Esc). Each carries `from_ms`/`to_ms` rounded, aggregated as the last value.
- **Labels:**
  - `keep`, `unkeep`
  - `archive_rest` (archive the rest of the burst), `restore_burst`, `restore_mini`
  - `archive_group`, `unarchive_group` (overview)
  - `archive_all_open`, `archive_all_confirmed`, `archive_all_cancelled`
- **History:** `undo` (key or toast), `toast_dismiss` (click or auto).
- **Navigation:** `frame_step` (←/→, ⇧ for 5), `frame_home_end`, `burst_next`, `burst_prev` (keys or neighbour click), `navigator_jump`.
- **Views:** `view_timeline`, `view_overview`, `overview_open_tile`, `back_esc`, `kept_only_filter`.
- **Zoom:** `zoom_toggle` (Z or double-click), `zoom_pinch`, `zoom_wheel` (⌘/Ctrl-scroll), `zoom_pan`, `zoom_fit` (pill, Esc or Z).
- **Display:** `focus_mode_on`, `focus_mode_off`, `fullscreen_on`, `fullscreen_off`, `theme_cycle`.
- **Rotate:** `rotate_cw`, `rotate_ccw`, `rotate_one`, `rotate_menu_open`, `rotate_menu_item`.
- **Stage:** `copy_file_name`.
- **Video:** `video_play`, `video_pause`, `video_replay`, `video_mute`, `video_unmute`, `video_unmute_pill`, `video_seek_drag`, `video_seek_key`.
- **Settings:** `settings_open`, `setting_autoplay`, `setting_sound`, `setting_rotate_one`.
- **What's new:** `whats_new_open` (auto, import button, or settings), `whats_new_close`.
- **Shortcuts:** `shortcuts_open` (topbar or focusbar click, `/` tap, `/` hold = peek), `shortcuts_close`.
- **Save:** `save_open`, `save_include_raw`, `save_new_folder`, `save_folder_name_edit`, `save_stop`, `save_download_part`, `save_download_again`, `save_cancel`, `save_done`.
- **Exit:** `exit_open`, `exit_confirmed`, `exit_stayed` (button, Esc, backdrop or browser Back).
- **Links:** `source_link`.

## Volume check

There are about 9 funnel events, 1 `shoot_scanned`, 2–4 timings, about 3 Web Vitals and 1–5 Action summaries per Visit. That's about 15–20 events per engaged Visit (bounces are about 2–4). The free tier's 1M events a month holds roughly 50K–100K Visits.

## Appendix: names the build adds

Not part of the planning spec: the names the implementation needed that the catalogue above doesn't spell out. Everything here is allowlisted too.

- **Events:** `action_summary` (the Action summary), `$exception` (Failures), `$web_vitals` (Web Vitals).
- **Inputs:** `none` (only with the Place auto: nothing was pressed), `back` (the browser's Back button).
- **Action summary:** besides `actions`, `seek`, `previews` and `visit_end`, a summary can carry `skipped_counts` and `skipped_reasons` (`decode-failed`) for files that turned out not to decode while reviewing, after `shoot_scanned` was sent, and `failures_dropped`, the Failure reports over the Visit's limit.
- **Failures:** `$exception_list` (`type`, `value`, `mechanism`, `stacktrace` with scrubbed frames), `$exception_fingerprint`, `$exception_level`, `$exception_source`, `$exception_lineno`, `$exception_colno`, `$exception_handled`, plus `failure_kind` and `phase`.
- **Web Vitals:** `$web_vitals_LCP_value`, `$web_vitals_INP_value`, `$web_vitals_CLS_value`, `$web_vitals_LCP_event`, `$web_vitals_INP_event`, `$web_vitals_CLS_event`, `$web_vitals_enabled_server_side`, `$web_vitals_allowed_metrics`.
- **Added by PostHog to every event:** `token`, `distinct_id`, `$cookieless_mode`, `$process_person_profile`, `$is_identified`, `$lib`, `$lib_version`, `$lib_custom_api_host`, `$config_defaults`, `$insert_id`, `$time`, `$os`, `$os_version`, `$browser`, `$browser_version`, `$browser_language`, `$browser_language_prefix`, `$device`, `$device_type`, `$raw_user_agent`, `$screen_height`, `$screen_width`, `$viewport_height`, `$viewport_width`, `$timezone`, `$timezone_offset`, `$current_url`, `$host`, `$pathname`, `$referrer`, `$referring_domain`, `$configured_session_timeout_ms`, `$lib_rate_limit_remaining_tokens`. Its `$set` / `$set_once` person properties are always dropped.
- **Added by PostHog but dropped by the allowlist** (written without backticks so the allowlist generator skips them): $device_id, $browser_type, $sdk_dist_channel, $initialization_time, $sdk_debug_extensions_init_method, $sdk_debug_extensions_init_time_ms. $device_id would be a per-device ID, which cookieless mode exists to avoid; the rest is SDK bookkeeping that no dashboard needs. In dev the console names every dropped property.
