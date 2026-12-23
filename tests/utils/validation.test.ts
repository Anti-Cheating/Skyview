import { describe, expect, test } from 'vitest';
import { isHttpsUrl, isSafeWebUrl } from '../../src/utils/validation';

/**
 * S-3 regression. The bug was not a missing check, it was the wrong one:
 * `new URL(x)` only asks "is this a URL", and javascript:/data: are URLs.
 */
describe('isSafeWebUrl', () => {
  test.each([
    'https://meet.google.com/abc-defg-hij',
    'http://localhost:3000/room',
    '  https://zoom.us/j/1  ',
  ])('accepts web URL %s', (u) => expect(isSafeWebUrl(u)).toBe(true));

  test.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    'notaurl',
    '',
  ])('rejects %s', (u) => expect(isSafeWebUrl(u)).toBe(false));

  test('rejects null and undefined', () => {
    expect(isSafeWebUrl(null)).toBe(false);
    expect(isSafeWebUrl(undefined)).toBe(false);
  });

  test('every rejected value would have passed the old new URL() check', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) {
      expect(() => new URL(u)).not.toThrow();   // the old check said "fine"
      expect(isSafeWebUrl(u)).toBe(false);      // the new one does not
    }
  });
});

describe('isHttpsUrl', () => {
  test('accepts https only', () => {
    expect(isHttpsUrl('https://meet.google.com/x')).toBe(true);
    expect(isHttpsUrl('http://meet.google.com/x')).toBe(false);
    expect(isHttpsUrl('javascript:alert(1)')).toBe(false);
  });
});
