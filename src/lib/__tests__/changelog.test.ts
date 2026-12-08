import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION, CHANGELOG, compareVersions, releasesSince } from '../../changelog';

describe('changelog', () => {
  it('reports the package.json version, with the newest entry for that minor version or older', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
    expect(APP_VERSION).toBe(pkg.version);
    expect(compareVersions(CHANGELOG[0].version, APP_VERSION)).toBeLessThanOrEqual(0);
    // Only the patch number may run ahead of the changelog.
    expect(CHANGELOG[0].version.split('.').slice(0, 2)).toEqual(APP_VERSION.split('.').slice(0, 2));
  });

  it('lists releases newest first, each with changes', () => {
    for (let i = 1; i < CHANGELOG.length; i++) expect(compareVersions(CHANGELOG[i - 1].version, CHANGELOG[i].version)).toBe(1);
    for (const r of CHANGELOG) expect(r.changes.length).toBeGreaterThan(0);
  });

  it('compares versions by number, not text', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.4.0', '0.5.0')).toBe(-1);
  });

  it('shows only what came after the version last seen', () => {
    expect(releasesSince(APP_VERSION)).toEqual([]);
    expect(releasesSince('0.3.0').map((r) => r.version)).toEqual(CHANGELOG.filter((r) => compareVersions(r.version, '0.3.0') > 0).map((r) => r.version));
  });
});
