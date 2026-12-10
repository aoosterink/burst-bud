// Reads docs/event-catalogue.md and returns the analytics allowlist: which events, properties,
// Actions, Places, Inputs and seek methods may leave the browser. Used by
// scripts/catalogue-allowlist.mjs (writes src/lib/analytics/catalogue.gen.json) and by the unit
// test that checks the generated file still matches the catalogue.

const tokens = (line) => [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const IDENT = /^\$?[A-Za-z][A-Za-z0-9_]*$/;
const SLUG = /^[a-z][a-z0-9-]*$/;
const sorted = (set) => [...set].sort();

/** @param {string} markdown */
export function parseCatalogue(markdown) {
  const lines = markdown.split('\n');
  const events = new Set();
  const props = new Set();
  const actions = new Set();
  const places = new Set();
  const inputs = new Set();
  const seekMethods = new Set();
  const visitEnd = new Set();

  let section = '';
  for (const line of lines) {
    if (line.startsWith('#')) section = line.replace(/^#+\s*/, '').trim();

    // Every identifier in backticks may be a property name (values such as `picker` too: harmless).
    for (const t of tokens(line)) if (IDENT.test(t)) props.add(t);

    // Event tables: the first column holds the event name.
    const row = line.match(/^\|\s*`([^`]+)`\s*\|/);
    if (row && IDENT.test(row[1])) events.add(row[1]);

    if (line.includes('**Places:**')) for (const t of tokens(line)) places.add(t);
    if (line.includes('**Inputs:**')) for (const t of tokens(line)) inputs.add(t.startsWith('key:') ? 'key:' : t);
    if (line.includes('**Events:**')) for (const t of tokens(line)) if (IDENT.test(t)) events.add(t);

    if (/^- `seek`:/.test(line)) for (const t of tokens(line).slice(1)) if (SLUG.test(t)) seekMethods.add(t);
    if (/^- `visit_end`/.test(line)) for (const t of tokens(line).slice(1)) if (SLUG.test(t)) visitEnd.add(t);

    if (section === 'Actions to instrument' && /^\s*- /.test(line)) {
      for (const t of tokens(line)) if (/^[a-z][a-z0-9_]*$/.test(t) && !t.endsWith('_ms')) actions.add(t);
    }
  }

  return {
    events: sorted(events),
    props: sorted(props),
    actions: sorted(actions),
    places: sorted(places),
    inputs: sorted(inputs),
    seekMethods: sorted(seekMethods),
    visitEnd: sorted(visitEnd),
  };
}
