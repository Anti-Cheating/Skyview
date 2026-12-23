import { describe, test, expect } from 'vitest';
import { render } from '@testing-library/react';
import { useFocusOnChange } from '../../src/hooks/useFocusOnChange';

function Probe({ k }: { k: string | undefined }) {
  const ref = useFocusOnChange<HTMLHeadingElement>(k);
  return <h2 tabIndex={-1} ref={ref}>Title</h2>;
}

describe('useFocusOnChange', () => {
  test('does not focus on mount, focuses when key changes', () => {
    const { rerender, getByRole } = render(<Probe k="a" />);
    const h = getByRole('heading');
    expect(document.activeElement).not.toBe(h);
    rerender(<Probe k="a" />);
    expect(document.activeElement).not.toBe(h);
    rerender(<Probe k="b" />);
    expect(document.activeElement).toBe(h);
  });

  test('undefined key is not ready: first defined value does not focus', () => {
    const { rerender, getByRole } = render(<Probe k={undefined} />);
    rerender(<Probe k="a" />);
    expect(document.activeElement).not.toBe(getByRole('heading'));
    rerender(<Probe k="b" />);
    expect(document.activeElement).toBe(getByRole('heading'));
  });
});
