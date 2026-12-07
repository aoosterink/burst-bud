import { describe, expect, it } from 'vitest';
import { duration, stepGap } from '../format';

describe('duration', () => {
  it('shows short spans in seconds', () => {
    expect(duration(4200)).toBe('4.2 s');
    expect(duration(45_000)).toBe('45 s');
  });
  it('uses the two largest units', () => {
    expect(duration(12 * 60_000 + 5000)).toBe('12 m 5 s');
    expect(duration(45146_000)).toBe('12 h 32 m');
    expect(duration(2 * 86_400_000 + 4 * 3_600_000 + 59_000)).toBe('2 d 4 h');
  });
  it('drops a zero second unit', () => {
    expect(duration(3 * 3_600_000)).toBe('3 h');
    expect(duration(86_400_000 + 5 * 60_000)).toBe('1 d');
  });
});

describe('stepGap', () => {
  it('goes up to 30 minutes', () => {
    expect(stepGap(30_000, 1)).toBe(60_000);
    expect(stepGap(1_800_000, 1)).toBe(1_800_000);
  });
});
