// Regenerates src/lib/analytics/catalogue.gen.json from docs/event-catalogue.md.
// Usage: node scripts/catalogue-allowlist.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCatalogue } from './catalogue.mjs';

const md = readFileSync(new URL('../docs/event-catalogue.md', import.meta.url), 'utf8');
const out = new URL('../src/lib/analytics/catalogue.gen.json', import.meta.url);
writeFileSync(out, `${JSON.stringify(parseCatalogue(md), null, 2)}\n`);
console.log(`Wrote ${out.pathname}`);
