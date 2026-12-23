import { useSearchParams } from 'react-router-dom';

/** Tab state kept in the URL (?key=value) so a page refresh stays on the same tab. */
export function useTabParam<T extends string | number>(key: string, initial: T): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(key);
  const value = (raw === null ? initial : typeof initial === 'number' ? Number(raw) : raw) as T;
  const setValue = (v: T) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v === initial) next.delete(key);
      else next.set(key, String(v));
      return next;
    }, { replace: true });
  return [value, setValue];
}
