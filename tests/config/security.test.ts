import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// vitest runs from the project root; import.meta.url is not a file: URL
// under the jsdom environment, so resolve from cwd instead.
const root = (p: string) => resolve(process.cwd(), p);

/**
 * S-2 / S-6 / S-7 regressions.
 *
 * All three were one-liners, which is exactly what gets undone in a merge
 * without anyone noticing. The CSP in particular lives in a JSON file no
 * test ever read.
 */

// ── S-2: the real policy ships as an HTTP header, not a <meta> tag ────────

describe('S-2: security response headers', () => {
  const vercel = JSON.parse(readFileSync(root('vercel.json'), 'utf8'));
  const headers: Record<string, string> = Object.fromEntries(
    vercel.headers[0].headers.map((h: { key: string; value: string }) => [h.key.toLowerCase(), h.value]),
  );
  const csp = headers['content-security-policy'] ?? '';

  test('ships a CSP as a response header', () => {
    expect(csp.length).toBeGreaterThan(0);
  });

  test.each([
    // frame-ancestors is the whole reason the policy had to move out of
    // <meta>: a meta CSP cannot express it, so nothing stopped the dashboard
    // being framed and an interviewer clickjacked into a settings change.
    ["frame-ancestors 'none'"],
    ["base-uri 'self'"],      // neither of these falls back to default-src
    ["form-action 'self'"],
    ["object-src 'none'"],
  ])('CSP contains %s', (directive) => {
    expect(csp).toContain(directive);
  });

  test.each([
    ['x-frame-options', 'DENY'],
    ['x-content-type-options', 'nosniff'],
    ['referrer-policy', 'strict-origin-when-cross-origin'],
  ])('sends %s', (key, value) => {
    expect(headers[key]).toBe(value);
  });

  test('sends HSTS', () => {
    expect(headers['strict-transport-security']).toMatch(/max-age=\d{7,}/);
  });

  test('does not allowlist retired Railway hosts', () => {
    expect(csp).not.toContain('railway.app');
  });

  test("still allows the helper daemon's loopback port", () => {
    expect(csp).toContain('http://127.0.0.1:48123');
  });

  test("'unsafe-eval' is present, and only because the gaze worker still needs it", () => {
    // Not an oversight, and not permanent. camera.worker.ts runs
    // (0, eval)(glue) to load mediapipe's wasm loader, because tasks-vision
    // uses importScripts and that throws in a MODULE worker.
    //
    // A classic worker WAS tried, which would have removed both. Vite serves
    // worker source as an ES module in dev, so the classic worker died on the
    // first import with "Cannot use import statement outside a module" —
    // breaking the gaze feature for anyone running `vite dev`. Found by
    // loading the worker headlessly, not by reasoning about it.
    //
    // This test ties the two together: the day the eval goes, this fails and
    // whoever removed it has to take 'unsafe-eval' out of the CSP as well.
    const worker = readFileSync(root('src/services/gaze/camera.worker.ts'), 'utf8');
    const code = worker
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    const stillEvals = /\(\s*0\s*,\s*eval\s*\)/.test(code);
    expect(csp.includes("'unsafe-eval'")).toBe(stillEvals);
  });

  test("still allows wasm compilation, which mediapipe genuinely needs", () => {
    expect(csp).toContain("'wasm-unsafe-eval'");
  });

});

// ── S-7: a production build must not silently point at localhost ──────────

describe('S-7: required API URL', () => {
  const ORIGINAL = { ...import.meta.env };
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    Object.assign(import.meta.env, ORIGINAL);
    vi.unstubAllEnvs();
  });

  test('throws in a production build when VITE_AUTH_API_URL is missing', async () => {
    vi.stubEnv('VITE_AUTH_API_URL', '');
    vi.stubEnv('PROD', true as unknown as string);
    vi.stubEnv('DEV', false as unknown as string);
    await expect(import('../../src/config/env')).rejects.toThrow(/VITE_AUTH_API_URL is not set/);
  });

  test('falls back to localhost in dev, where that is convenient', async () => {
    vi.stubEnv('VITE_AUTH_API_URL', '');
    vi.stubEnv('PROD', false as unknown as string);
    vi.stubEnv('DEV', true as unknown as string);
    const { ENV } = await import('../../src/config/env');
    expect(ENV.AUTH_API_URL).toBe('http://localhost:4000');
  });

  test('uses the configured URL when it is set', async () => {
    vi.stubEnv('VITE_AUTH_API_URL', 'https://api.trueyy.com');
    const { ENV } = await import('../../src/config/env');
    expect(ENV.AUTH_API_URL).toBe('https://api.trueyy.com');
  });
});

// ── S-6: the postMessage guard must fail closed ───────────────────────────

describe('S-6: postMessage origin guard fails closed', () => {
  test('both handlers reject when the expected origin cannot be derived', () => {
    // The bug was `if (CORTEX_ORIGIN && e.origin !== CORTEX_ORIGIN) return;`
    // — an empty CORTEX_ORIGIN made the left side falsy and accepted EVERY
    // origin, disabling the check exactly when it could not be performed.
    for (const file of [
      'src/components/common/MeetingLinkField.tsx',
      'src/components/AppLayout/CalendarImportDialog.tsx',
    ]) {
      const src = readFileSync(root(file), 'utf8');
      expect(src, `${file} still has the fail-open form`)
        .not.toMatch(/if\s*\(\s*CORTEX_ORIGIN\s*&&/);
      expect(src, `${file} is missing the fail-closed guard`)
        .toMatch(/if\s*\(\s*!CORTEX_ORIGIN\s*\|\|/);
    }
  });
});
