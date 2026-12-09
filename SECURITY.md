# Security rules for Skyview

Read before writing a feature. Every rule exists because that mistake was
found in this repository during the December 2026 review.

The backend has its own list at `Cortex/SECURITY.md`; the two share a theme
worth stating once: **a guard that cannot run must refuse, not skip.**

---

## 1. Fail closed

```ts
// WRONG — accepts EVERY origin when the expected one cannot be derived
if (CORTEX_ORIGIN && e.origin !== CORTEX_ORIGIN) return;

// RIGHT
if (!CORTEX_ORIGIN || e.origin !== CORTEX_ORIGIN) return;
```

Found in both `postMessage` handlers (S-6). Ask what happens when the thing
you compare against is missing. If the answer is "it passes", the guard is
decorative.

## 2. `new URL()` is not scheme validation

```ts
new URL('javascript:alert(1)')        // parses fine
new URL('data:text/html,<script>')    // parses fine
```

Use `isSafeWebUrl` / `isHttpsUrl` from `utils/validation`. Check at the
**sink** as well as at input — `join_url` is set by an interviewer and opened
in the **candidate's** browser, and rows written before the check existed are
still in the database (S-3).

## 3. Never give the desktop helper the account token

`localStorage[ACCESS_TOKEN]` can call every Cortex API as that user. The
helper runs on the candidate's own machine, so whatever it holds is as
exposed as that machine.

Use `getHelperToken(sessionId)`. It is scoped to one session and expires with
the round. The same applies to the refresh path — `refreshHelperToken()`, not
`pushHelperToken(newAccess)`, or the scoping is undone on the first refresh.

## 4. A helper call must never be able to fail the user's session

A throw while talking to `127.0.0.1:48123` once turned a **successful**
token refresh into a `null` return, logging the user out because a local
daemon was unhappy. Wrap helper calls so nothing escapes:

```ts
try { void refreshHelperToken().catch(() => {}); } catch { /* best effort */ }
```

## 5. The CSP lives in `vercel.json`, not only in `index.html`

A `<meta>` CSP **cannot** express `frame-ancestors`, so the policy that
matters ships as a response header. Add directives there. The meta tag is a
dev-time fallback; both apply in production and a request must satisfy each.

`'unsafe-eval'` is present for exactly one reason — `camera.worker.ts` evals
mediapipe's wasm glue. `tests/config/security.test.ts` ties the two together,
so the day the eval goes, the test fails unless the directive goes too.
**Do not add anything else that needs it.**

## 6. A production build must fail loudly, not fall back quietly

`VITE_AUTH_API_URL` used to default to `localhost:4000` when missing, so a
production build shipped pointing at localhost and looked broken rather than
misconfigured — and quietly weakened `CORTEX_ORIGIN`, which is derived from
it. It now throws. Keep that shape for anything required in production.

---

## Before you open a PR

- [ ] Every guard fails **closed** when its input is missing
- [ ] No URL reaches `window.open` / `location` without a scheme check
- [ ] Nothing hands the account token to anything local
- [ ] No new CSP directive, especially nothing needing `unsafe-eval`
- [ ] A security claim in a comment has a test that fails without it
- [ ] You ran the app, not only the tests

That last one matters. During this review a change passed its tests, built
cleanly, and still broke the gaze worker in `vite dev` — caught only by
loading it in a browser.
