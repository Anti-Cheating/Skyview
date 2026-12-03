import { describe, test, expect } from 'vitest';
import { consentCoversCamera } from '../../../src/components/Consent/consentVersion';

describe('consentCoversCamera', () => {
  test('compares versions numerically against 1.1', () => {
    expect(consentCoversCamera('1.0')).toBe(false);
    expect(consentCoversCamera('1.1')).toBe(true);
    expect(consentCoversCamera('1.10')).toBe(true);
    expect(consentCoversCamera('2.0')).toBe(true);
    expect(consentCoversCamera('1')).toBe(false);
    expect(consentCoversCamera('2')).toBe(true);
    expect(consentCoversCamera('1.1.0')).toBe(true);
  });

  test('malformed versions never cover the camera (matches the backend)', () => {
    for (const v of ['abc', '1.x', 'v1.1', '1.1-beta', '', '1..1']) {
      expect(consentCoversCamera(v)).toBe(false);
    }
  });
});
