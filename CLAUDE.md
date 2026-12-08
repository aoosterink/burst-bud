# Burst Bud

## Changelog and version
- `src/changelog.ts` is the version log. The app version comes from `package.json`; the top changelog entry has the same minor version (a test checks), and only the patch number may be ahead of it.
- After every user-facing feature, add a line to the top entry: short and generic, written for the person using the app. Small tweaks don't get their own line; they fall under "Small UX fixes and polish".
- Once a production deploy has shipped the top entry, the next change starts a new entry (bump the minor version in both places) and the deploy gets a git tag `v<version>`.
- A release with nothing to announce (polish, fixes, changes to What's new itself) bumps only the patch version in `package.json` and adds no entry, so nobody gets a popup.
- People who used an earlier version see the entries they missed once, in the "What's new" dialog; Settings → "What's new" shows the whole log.

## Checks
- Typecheck with `npx tsc -b` (what `npm run build` runs). `npx tsc -p .` checks nothing here.
- Tests: `npx vitest run`.
- Don't run prettier: the repo has no config and it rewrites the quote style.
