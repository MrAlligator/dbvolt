import { describe, expect, it } from 'vitest';
import { formatLiveDuration } from '../../src/renderer/src/components/LiveQueryTimer';

describe('formatLiveDuration', () => {
  it('formats sub-minute and multi-minute elapsed durations cleanly', () => {
    expect(formatLiveDuration(-50)).toBe('0.0s');
    expect(formatLiveDuration(450)).toBe('0.5s');
    expect(formatLiveDuration(12_340)).toBe('12.3s');
    expect(formatLiveDuration(65_200)).toBe('1m 05.2s');
  });
});
