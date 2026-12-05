import { describe, test, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expectNoAxeViolations } from '../../a11y';
import ConsentScreen from '../../../src/components/Consent/ConsentScreen';

const baseProps = {
  body: 'stored consent text (evidence)',
  version: '1.0',
  companyName: 'Demo Corp',
  companyLogoUrl: null,
  onAgree: vi.fn(),
  onDecline: vi.fn(),
};

describe('ConsentScreen', () => {
  test('renders the four recorded-item tiles', () => {
    render(<ConsentScreen {...baseProps} />);
    expect(screen.getByText('Screen & open apps')).toBeInTheDocument();
    expect(screen.getByText('Microphone')).toBeInTheDocument();
    expect(screen.getByText('Meeting audio')).toBeInTheDocument();
    expect(screen.getByText('Keystroke metrics')).toBeInTheDocument();
  });

  test('names the hosting company', () => {
    render(<ConsentScreen {...baseProps} />);
    expect(screen.getByText(/Demo Corp uses/)).toBeInTheDocument();
  });

  test('does not display the internal version number', () => {
    render(<ConsentScreen {...baseProps} />);
    expect(screen.queryByText(/version 1\.0/i)).not.toBeInTheDocument();
  });

  test('Agree fires onAgree', async () => {
    const onAgree = vi.fn();
    render(<ConsentScreen {...baseProps} onAgree={onAgree} />);
    await userEvent.click(screen.getByRole('button', { name: /agree & continue/i }));
    expect(onAgree).toHaveBeenCalledOnce();
  });

  test('Decline fires onDecline', async () => {
    const onDecline = vi.fn();
    render(<ConsentScreen {...baseProps} onDecline={onDecline} />);
    await userEvent.click(screen.getByRole('button', { name: /decline/i }));
    expect(onDecline).toHaveBeenCalledOnce();
  });

  test('buttons are disabled while busy', () => {
    render(<ConsentScreen {...baseProps} busy />);
    expect(screen.getByRole('button', { name: /decline/i })).toBeDisabled();
  });

  test('shows the full stored consent text in a keyboard-scrollable region', () => {
    render(<ConsentScreen {...baseProps} body={'Line A\n\nLine B'} version="1.1" />);
    const region = screen.getByRole('region', { name: /full consent text/i });
    expect(region).toHaveAttribute('tabindex', '0');
    // Named by its visible h3, not a duplicate aria-label.
    const heading = screen.getByRole('heading', { level: 3, name: 'Full consent text' });
    expect(region).not.toHaveAttribute('aria-label');
    expect(region).toHaveAttribute('aria-labelledby', heading.id);
    expect(within(region).getByText(/Line A/)).toBeInTheDocument();
    expect(screen.getByText('Webcam')).toBeInTheDocument();
  });

  test('v1.0 has no webcam item', () => {
    render(<ConsentScreen {...baseProps} version="1.0" />);
    expect(screen.queryByText('Webcam')).not.toBeInTheDocument();
  });

  test('has no axe violations', async () => {
    const { container } = render(<ConsentScreen {...baseProps} version="1.1" />);
    await expectNoAxeViolations(container);
  });
});
