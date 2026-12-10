# Setting up PostHog for Burst Bud

The code is done; these steps happen in PostHog, Vercel and GitHub by hand. Until `VITE_POSTHOG_KEY` is set in Vercel, the app sends nothing. The event catalogue is in [`event-catalogue.md`](event-catalogue.md).

## 1. The PostHog project

- [ ] Sign up for **PostHog Cloud EU** (eu.posthog.com), free plan. **Never add a payment card**: over the limit, ingestion pauses instead of billing.
- [ ] Create a project "Burst Bud".
- [ ] Project settings:
  - [ ] *Discard client IP data*: on.
  - [ ] *Enable cookieless tracking*: on (the app inits with `cookieless_mode: "always"` and sends nothing until this is on).
  - [ ] GeoIP: keep country only, drop city and region (the "GeoIP" transformation, with city/subdivision/postal/lat-long properties removed).
  - [ ] Session replay: off. Heatmaps, surveys, autocapture, exception autocapture in the project: off (the app doesn't use them; off on the server side too).
  - [ ] Web analytics / Web Vitals: on (the app sends `$web_vitals` itself).
  - [ ] Data retention: one year, as the privacy dialog says. Check what the plan keeps; if it's longer, note it in the disclosure or shorten it.
  - [ ] *Filter out internal and test users*: add filters `environment = dev` and `internal = true`, and make it the default for new insights.
- [ ] Copy the project API key (`phc_…`) and the project ID.
- [ ] Create a personal API key with only `error_tracking:write`, scoped to this project.

## 2. Vercel environment variables (Production)

- [ ] `VITE_POSTHOG_KEY` = the project API key.
- [ ] `HOG_PERSONAL_API_KEY` = the personal API key, and `HOG_PROJECT_ID` = the project ID. Set both or neither: with both, a failed source-map upload fails the build.
- [ ] `HOG_HOST` only if not `https://eu.posthog.com`. `VITE_POSTHOG_HOST` stays unset (default `/a`, the rewrite in `vercel.json`).
- [ ] Deploy, then check in PostHog's activity view that `page_loaded` arrives with `environment = prod`, and that a Failure shows a readable stack trace (the release is the commit SHA).
- [ ] In the browser's network tab, events go to `/a/…` on the app's own domain, never to posthog.com.

## 3. The leak alert

- [ ] A saved SQL insight "Leak check" that counts events of the last day whose property values look like a path (`/` or `\` followed by a name), a file name (`.jpg`, `.jpeg`, `.png`, `.heic`, `.cr3`, `.cr2`, `.nef`, `.arw`, `.dng`, `.raf`, `.orf`, `.rw2`, `.mov`, `.mp4`, `.xmp`, case-insensitive) or an IPv4/IPv6 address. Skip `$current_url`, `$host`, `$pathname`, `$lib*` and `$web_vitals_*_event` (URLs of the app itself).
- [ ] An alert on it: **email when the count is above 0**, checked daily (the free plan has up to 5 alerts).
- [ ] Test it once: temporarily add a pattern that does match (for example the `release` value of today's events), check that the insight counts them and the alert emails, then revert the query.

## 4. Dashboards

Insights read `environment = prod` only (the internal filter above handles that).

- [ ] **Health** (private):
  - Visits and estimated uniques per day (`page_loaded`; uniques from the cookieless hash).
  - Funnel: `shoot_opening` → `shoot_opened` → `save_dialog_opened` → `save_started` → `save_finished` (`outcome = completed`), split by `shoot_state` (new vs resumed; `shoot_scanned` sits between the first two for new Shoots only); the success rate as its own trend.
  - Failures (`$exception`) by `failure_kind`, `phase` and browser.
  - Import and save speed against shoot size (`timing_import`, `timing_save`, against their size properties).
  - Returning visitors (`days_since_last_visit` on `page_loaded`).
- [ ] **What to support** (public shared link): file types and skipped types, cameras and lenses, frame interval, gap used, browsers and capabilities. Build each as an SQL insight that shows a value only when it occurs **5 times or more** and groups the rest as "other". Then share the dashboard publicly.
- [ ] **Feature use** (private): Actions by place and input (from `action_summary.actions`), seek methods, shortcuts vs clicks, settings changed, previews.

## 5. Disclosure, before launch

- [ ] Put the public "What to support" link in the privacy dialog and the README.
- [ ] The rest of the disclosure doc's "Open before launch" list: Alec's full name, the right-to-complain line, the last-visit line.

## 6. The smoke test in GitHub Actions

- [ ] `.github/workflows/smoke.yml` runs `npm run test:smoke` on every push to `main`. It needs no secrets (it uses a fake key and a local stand-in for PostHog). Turn on GitHub's email notifications for failed workflow runs; don't make it a required check.
