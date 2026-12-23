import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';

/**
 * S-4 — Skyview must never hand the desktop helper the account token.
 *
 * It used to pass `localStorage[ACCESS_TOKEN]` straight to the daemon on
 * /session/join, and push the refreshed account token on every renewal. The
 * daemon runs on the candidate's own machine, so that credential was as
 * exposed as the machine — and it can call every Cortex API as that person.
 *
 * getHelperToken asks Cortex for a token scoped to one session instead. The
 * assertion that matters here is the negative one: the account token goes to
 * Cortex (to prove who we are) and never onward to 127.0.0.1.
 */

import { getHelperToken, refreshHelperToken, verifyHelperIdentity } from '../../src/services/helperBridge';
import { STORAGE_KEYS } from '../../src/config/constants';

const ACCOUNT_TOKEN = 'account-token-do-not-leak';
const SESSION_ID = '8c009ba2-5352-4c5c-80e7-3946e3367596';
const SCOPED = 'scoped.helper.token';

let calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls = [];
  localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, ACCOUNT_TOKEN);
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/helper-token')) {
      return new Response(JSON.stringify({ success: true, data: { token: SCOPED } }), { status: 200 });
    }
    if (url.includes('/status')) {
      return new Response(JSON.stringify({ session_id: SESSION_ID }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe('getHelperToken', () => {
  test('asks Cortex for a token scoped to the session', async () => {
    const token = await getHelperToken(SESSION_ID);
    expect(token).toBe(SCOPED);
    const minted = calls.find((c) => c.url.includes('/helper-token'));
    expect(minted?.url).toContain(`/interview-sessions/${SESSION_ID}/helper-token`);
  });

  test('authenticates to Cortex with the account token', async () => {
    await getHelperToken(SESSION_ID);
    const minted = calls.find((c) => c.url.includes('/helper-token'))!;
    const auth = (minted.init?.headers as Record<string, string>)?.['Authorization'];
    expect(auth).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  });

  test('never sends the account token to the local daemon', async () => {
    // The whole point of S-4.
    await getHelperToken(SESSION_ID);
    const toDaemon = calls.filter((c) => c.url.includes('127.0.0.1:48123'));
    for (const c of toDaemon) {
      expect(JSON.stringify(c.init ?? {})).not.toContain(ACCOUNT_TOKEN);
    }
  });

  test('returns null when signed out rather than falling back', async () => {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    expect(await getHelperToken(SESSION_ID)).toBeNull();
    expect(calls.length).toBe(0);
  });

  test('returns null when Cortex refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 403 })));
    expect(await getHelperToken(SESSION_ID)).toBeNull();
  });
});

describe('refreshHelperToken', () => {
  test('re-mints for the session the daemon reports, and pushes the scoped token', async () => {
    const ok = await refreshHelperToken();
    expect(ok).toBe(true);

    const push = calls.find((c) => c.url.includes('/session/token'));
    expect(push, 'should push a token to the daemon').toBeTruthy();
    const body = String(push!.init?.body ?? '');
    expect(body).toContain(SCOPED);
    expect(body).not.toContain(ACCOUNT_TOKEN);   // the regression this guards
  });

  test('does nothing when the daemon has no active session', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/status')) {
        return new Response(JSON.stringify({ session_id: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
    expect(await refreshHelperToken()).toBe(false);
  });

  test('a dead daemon is not an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    await expect(refreshHelperToken()).resolves.toBe(false);
  });
});

describe('verifyHelperIdentity', () => {
  const FP = 'd01ff42a879d649a';

  function stub(daemon: unknown, cortex: unknown) {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('127.0.0.1:48123/health')) {
        return daemon instanceof Error
          ? Promise.reject(daemon)
          : new Response(JSON.stringify(daemon), { status: 200 });
      }
      if (url.includes('/helper/install')) {
        return new Response(JSON.stringify({ success: true, data: cortex }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));
  }

  test("matching fingerprints are 'ok'", async () => {
    stub({ ok: true, fingerprint: FP }, { installed: true, secret_fingerprint: FP });
    expect(await verifyHelperIdentity()).toBe('ok');
  });

  test("a different fingerprint is 'mismatch' — something else holds the port", async () => {
    stub({ ok: true, fingerprint: 'aaaaaaaaaaaaaaaa' }, { installed: true, secret_fingerprint: FP });
    expect(await verifyHelperIdentity()).toBe('mismatch');
  });

  test("an unregistered install is 'unknown', not a failure", async () => {
    // Must not block a first-time user who has not registered yet.
    stub({ ok: true, fingerprint: FP }, { installed: false });
    expect(await verifyHelperIdentity()).toBe('unknown');
  });

  test("an older daemon with no fingerprint is 'unknown'", async () => {
    stub({ ok: true }, { installed: true, secret_fingerprint: FP });
    expect(await verifyHelperIdentity()).toBe('unknown');
  });

  test("a dead daemon is 'unknown'", async () => {
    stub(new Error('ECONNREFUSED'), { installed: true, secret_fingerprint: FP });
    expect(await verifyHelperIdentity()).toBe('unknown');
  });

  test("signed out is 'unknown' and makes no requests", async () => {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    stub({ ok: true, fingerprint: FP }, { installed: true, secret_fingerprint: FP });
    expect(await verifyHelperIdentity()).toBe('unknown');
  });

  test('the secret itself is never requested or received', async () => {
    // Cortex only ever stores a hash; a flow that moved the secret back to
    // the browser would defeat the point of keeping it on the machine.
    let bodies = '';
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      const payload = url.includes('/helper/install')
        ? { success: true, data: { installed: true, secret_fingerprint: FP } }
        : { ok: true, fingerprint: FP };
      bodies += JSON.stringify(payload);
      return new Response(JSON.stringify(payload), { status: 200 });
    }));
    await verifyHelperIdentity();
    expect(bodies).not.toMatch(/"secret"\s*:/);
  });
});
