import { describe, expect, it } from 'vitest';
import { CHANGELOG } from '../../changelog';
import { previewFor } from '../../components/WhatsNew';

describe('changelog previews', () => {
  it('every preview a line names exists', () => {
    for (const r of CHANGELOG)
      for (const c of r.changes) if (typeof c !== 'string' && c.preview) expect(previewFor(c.preview), `${r.version}: ${c.preview}`).toBeDefined();
  });
});
