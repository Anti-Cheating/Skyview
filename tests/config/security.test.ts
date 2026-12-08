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

  test("does not allow 'unsafe-eval' (S-1a)", () => {
    // It used to. src/services/gaze/camera.worker.ts ran (0, eval)(glue) to
    // load mediapipe's wasm loader, because tasks-vision uses importScripts
    // and that throws in a MODULE worker. One line in a web worker therefore
    // widened the policy for the entire app — the difference between an XSS
    // being contained and being a foothold. The worker is now created as a
    // classic worker, so importScripts works and the eval is gone.
    expect(csp).not.toContain("'unsafe-eval'");
  });

  test("still allows wasm compilation, which mediapipe genuinely needs", () => {
    // 'wasm-unsafe-eval' permits WebAssembly.compile, NOT eval() of a string.
    expect(csp).toContain("'wasm-unsafe-eval'");
  });

  test("the gaze worker no longer calls eval", () => {
    const worker = readFileSync(root('src/services/gaze/camera.worker.ts'), 'utf8');
    const code = worker
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))   // ignore the explanatory comment
      .join('\n');
    expect(code).not.toMatch(/\(\s*0\s*,\s*eval\s*\)/);
    expect(code).not.toMatch(/\beval\s*\(/);
  });

  test("the gaze worker is created as a classic worker", () => {
    // A module worker has no importScripts, which is what forced the eval.
    const hook = readFileSync(root('src/hooks/useBrowserCamera.ts'), 'utf8');
    const creation = hook.slice(hook.indexOf('new Worker('));
    expect(creation.slice(0, 200)).not.toContain("type: 'module'");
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
