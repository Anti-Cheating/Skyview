import { describe, it, expect } from 'vitest';
import { contrastRatio } from '../../src/theme/contrast';
import { TOKENS } from '../../src/theme';

describe('contrast tokens', () => {
  it('documents the old white-on-brand failure', () => {
    expect(contrastRatio('#FFFFFF', '#4CD964')).toBe(1.84);
  });
  it('meets WCAG AA for text and UI colours', () => {
    expect(contrastRatio(TOKENS.onBrand, TOKENS.brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.onBrand, TOKENS.brandHover)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.brandText, TOKENS.bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.brandText, TOKENS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.focusRing, TOKENS.bgCard)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(TOKENS.textSecondary, TOKENS.bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.textSecondary, TOKENS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.successText, TOKENS.bgCard)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TOKENS.errorText, TOKENS.bgCard)).toBeGreaterThanOrEqual(4.5);
  });
});
