import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ActionButton } from '../../../src/components/common/ActionButton';
import { expectNoAxeViolations } from '../../a11y';

describe('ActionButton a11y', () => {
  it('primary button has no axe violations', async () => {
    const { container } = render(<ActionButton>Agree &amp; continue</ActionButton>);
    await expectNoAxeViolations(container);
  });
  it('disabled button keeps its accessible name', () => {
    render(<ActionButton disabled>Agree &amp; continue</ActionButton>);
    expect(screen.getByRole('button', { name: /agree & continue/i })).toBeDisabled();
  });
});
