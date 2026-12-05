import { useEffect, useRef } from 'react';

/**
 * Returns a ref; focuses that element whenever `key` changes after its
 * first defined value. Never focuses on mount. While `key` is undefined
 * the hook is "not ready" and neither focuses nor records a baseline, so
 * a flow that resolves asynchronously doesn't steal focus on load.
 * The target should have tabIndex={-1} if it is not natively focusable.
 */
export function useFocusOnChange<T extends HTMLElement>(key: unknown): React.RefObject<T> {
  const ref = useRef<T>(null) as React.RefObject<T>;
  const prev = useRef<unknown>(undefined);
  useEffect(() => {
    if (key === undefined) return;
    if (prev.current === undefined) { prev.current = key; return; }
    if (prev.current !== key) {
      prev.current = key;
      ref.current?.focus();
    }
  }, [key]);
  return ref;
}
