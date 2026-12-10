import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCatalogue } from '../../../scripts/catalogue.mjs';
import generated from '../analytics/catalogue.gen.json' with { type: 'json' };

describe('analytics allowlist', () => {
  it('matches docs/event-catalogue.md (run `node scripts/catalogue-allowlist.mjs` after editing it)', () => {
    const md = readFileSync(new URL('../../../docs/event-catalogue.md', import.meta.url), 'utf8');
    expect(generated).toEqual(parseCatalogue(md));
  });

  it('holds the whole vocabulary', () => {
    expect(generated.places).toHaveLength(14);
    expect(generated.seekMethods).toHaveLength(8);
    for (const e of ['page_loaded', 'shoot_opening', 'shoot_scanned', 'shoot_opened', 'first_review', 'first_keep', 'save_dialog_opened', 'save_started', 'save_finished', 'action_summary', '$exception', '$web_vitals'])
      expect(generated.events).toContain(e);
    for (const a of ['keep', 'unkeep', 'archive_rest', 'undo', 'video_unmute_pill', 'source_link']) expect(generated.actions).toContain(a);
  });
});
