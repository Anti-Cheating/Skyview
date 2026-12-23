import { describe, test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectNoAxeViolations } from '../../a11y';
import PermissionRow from '../../../src/components/Consent/PermissionRow';

describe('PermissionRow', () => {
  test('exposes state and a specific Enable name, and announces the change', async () => {
    const fn = vi.fn();
    const { container, rerender } = render(<PermissionRow title="Camera" desc="d" done={false} onEnable={fn} />);
    expect(screen.getByText(/camera: not granted/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /enable camera/i })).toHaveTextContent('Enable');
    await expectNoAxeViolations(container);
    rerender(<PermissionRow title="Camera" desc="d" done onEnable={fn} />);
    expect(screen.getByRole('status')).toHaveTextContent(/camera: granted/i);
    expect(screen.queryByRole('button')).toBeNull();
    await expectNoAxeViolations(container);
  });

  test('multi-word titles give a lowercase button name', () => {
    render(<PermissionRow title="Screen Recording" desc="d" done={false} onEnable={() => {}} />);
    expect(screen.getByRole('button', { name: 'Enable screen recording' })).toBeInTheDocument();
  });
});
