import { describe, expect, it } from 'vitest';
import { classifyToolbarDensity } from '../../src/renderer/src/utils/use-element-width';

describe('classifyToolbarDensity', () => {
  it('classifies container widths into wide, medium, and compact tiers', () => {
    expect(classifyToolbarDensity(1120)).toBe('wide');
    expect(classifyToolbarDensity(840)).toBe('wide');
    expect(classifyToolbarDensity(780)).toBe('medium');
    expect(classifyToolbarDensity(620)).toBe('medium');
    expect(classifyToolbarDensity(540)).toBe('compact');
  });

  it('supports custom component thresholds and treats unmeasured 0 width safely as wide', () => {
    expect(classifyToolbarDensity(0)).toBe('wide');
    expect(
      classifyToolbarDensity(910, { mediumBelow: 960, compactBelow: 740 })
    ).toBe('medium');
    expect(
      classifyToolbarDensity(680, { mediumBelow: 960, compactBelow: 740 })
    ).toBe('compact');
  });
});
