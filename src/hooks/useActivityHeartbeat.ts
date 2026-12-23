import { useEffect } from 'react';
import { SessionsService } from '../services/sessions.service';

const BEAT_MS = 60_000;
const INPUT_EVENTS = ['keydown', 'pointerdown', 'touchstart', 'wheel'] as const;

// One shared timer for every mounted instance, so a page that mounts the
// hook with alwaysActive on top of the app-wide one still sends one beat.
let mounted = 0;
let alwaysActiveCount = 0;
let inputSinceLastBeat = false;
let timer: ReturnType<typeof setInterval> | null = null;

function onInput() {
  inputSinceLastBeat = true;
}

function tick() {
  if (alwaysActiveCount > 0 || inputSinceLastBeat) {
    inputSinceLastBeat = false;
    SessionsService.heartbeat().catch(() => {
      /* a rejected session is handled by the request layer */
    });
  }
}

function start() {
  INPUT_EVENTS.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
  timer = setInterval(tick, BEAT_MS);
}

function stop() {
  INPUT_EVENTS.forEach((e) => window.removeEventListener(e, onInput));
  if (timer) clearInterval(timer);
  timer = null;
  inputSinceLastBeat = false;
}

/**
 * Keeps the server-side idle timer fresh. At most one beat per 60s, sent only
 * if the user gave input since the last one, unless `alwaysActive` (e.g. a
 * live interview view) which counts as active whether or not there is input.
 */
export function useActivityHeartbeat(opts: { alwaysActive?: boolean } = {}): void {
  const alwaysActive = !!opts.alwaysActive;
  useEffect(() => {
    if (mounted++ === 0) start();
    if (alwaysActive) alwaysActiveCount++;
    return () => {
      if (alwaysActive) alwaysActiveCount--;
      if (--mounted === 0) stop();
    };
  }, [alwaysActive]);
}
