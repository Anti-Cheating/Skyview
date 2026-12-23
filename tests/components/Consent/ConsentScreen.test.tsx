/**
 * The consent screen must show what the consent record stores.
 *
 * It did not. `body` and `version` were passed in and never destructured, so
 * the candidate read a hardcoded list while integrity_consent.text_snapshot
 * kept something else. That had already drifted: consent v1.1 added the live
 * webcam in October and this screen never mentioned a camera. Under GDPR
 * Art. 7(1) a snapshot that does not match the screen demonstrates nothing.
 *
 * These tests pin the property rather than the wording: whatever the active
 * consent text says, the candidate sees it.
 */
import { createRef } from 'react';
import { describe, test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expectNoAxeViolations } from '../../a11y';
import ConsentScreen, { parseConsentBody } from '../../../src/components/Consent/ConsentScreen';

// The live v1.2 text, as stored by 20261213130000_consent_text_diagnostics.
const V12 = [
  'This interview uses Trueyy integrity monitoring.',
  '',
  'For the duration of this interview session, we will record:',
  '',
  '  •  Your screen and the titles of applications you have open',
  '  •  Your microphone audio',
  '  •  Meeting audio played on your device',
  '  •  Keyboard activity metrics — timing and paste events, not the content of what you type outside this interview',
  '',
  'If your interviewer turns the camera on, we will also use your webcam:',
  '',
  '  •  Your interviewer sees your webcam live, with arrows showing where your eyes and head point',
  '  •  The arrows are worked out on your own device. The video is not recorded or stored, and it is not used to score you',
  '',
  'We also collect technical information about the Trueyy helper application running on your device, so we can tell whether it worked:',
  '',
  '  •  Events such as when it started and stopped, whether a permission was refused, and whether it stopped unexpectedly',
  '  •  Its diagnostic log for this session, sent when the interview ends and then deleted from your device',
  '',
  'This technical information describes the helper application, not you. It does not contain what you typed.',
  '',
  'This data is processed to assess interview integrity and is shared with the company that invited you.',
  '',
  'You may withdraw your consent at any time during the interview. Your interviewer will be notified immediately and recording will stop. Withdrawal does not affect data lawfully recorded before withdrawal.',
  '',
  "Data is retained according to the inviting company's retention policy.",
].join('\n');

describe('parseConsentBody', () => {
  test('splits the stored text into intro, bulleted sections and closing lines', () => {
    const { intro, sections, assurances } = parseConsentBody(V12);
    expect(intro).toEqual(['This interview uses Trueyy integrity monitoring.']);
    expect(sections).toHaveLength(3);
    expect(sections[0].items).toHaveLength(4);
    expect(sections[1].lead).toMatch(/camera on/);
    expect(sections[2].lead).toMatch(/technical information/);
    expect(assurances.length).toBeGreaterThanOrEqual(3);
  });

  test('every bullet in the stored text survives parsing', () => {
    const bullets = V12.split('\n').filter((l) => /^\s*•/.test(l)).length;
    const parsed = parseConsentBody(V12).sections.reduce((n, s) => n + s.items.length, 0);
    expect(parsed).toBe(bullets);
  });

  test('a clause added to the text needs no code change', () => {
    const withNew = V12.replace(
      '  •  Your microphone audio',
      '  •  Your microphone audio\n  •  Something nobody has written a tile for yet'
    );
    const { sections } = parseConsentBody(withNew);
    expect(sections[0].items).toContain('Something nobody has written a tile for yet');
  });

  test('tolerates an empty body rather than throwing', () => {
    expect(() => parseConsentBody('')).not.toThrow();
    expect(parseConsentBody('').sections).toEqual([]);
  });
});

describe('ConsentScreen', () => {
  const props = {
    body: V12,
    version: '1.2',
    companyName: 'Acme',
    onAgree: vi.fn(),
    onDecline: vi.fn(),
  };

  test('shows the webcam clause that v1.1 added and the old screen omitted', () => {
    render(<ConsentScreen {...props} />);
    expect(screen.getByText(/arrows showing where your eyes and head point/)).toBeInTheDocument();
  });

  test('shows the helper diagnostics clause that v1.2 added', () => {
    render(<ConsentScreen {...props} />);
    expect(screen.getByText(/diagnostic log for this session/)).toBeInTheDocument();
    expect(screen.getByText(/It does not contain what you typed\./)).toBeInTheDocument();
  });

  test('renders every bullet the stored text contains', () => {
    render(<ConsentScreen {...props} />);
    for (const line of V12.split('\n').filter((l) => /^\s*•/.test(l))) {
      const text = line.replace(/^\s*•\s+/, '').trim();
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  test('uses the company name in the lead sentence', () => {
    render(<ConsentScreen {...props} />);
    expect(screen.getByText(/^Acme uses Trueyy integrity monitoring\./)).toBeInTheDocument();
  });

  test('still renders with no company name', () => {
    render(<ConsentScreen {...props} companyName={null} />);
    expect(screen.getByText(/This interview uses Trueyy integrity monitoring\./)).toBeInTheDocument();
  });

  test('Agree and Decline fire their callbacks', async () => {
    const onAgree = vi.fn();
    const onDecline = vi.fn();
    render(<ConsentScreen {...props} onAgree={onAgree} onDecline={onDecline} />);
    await userEvent.click(screen.getByRole('button', { name: /agree & continue/i }));
    await userEvent.click(screen.getByRole('button', { name: /decline/i }));
    expect(onAgree).toHaveBeenCalledOnce();
    expect(onDecline).toHaveBeenCalledOnce();
  });

  test('buttons are disabled while busy', () => {
    render(<ConsentScreen {...props} busy />);
    expect(screen.getByRole('button', { name: /decline/i })).toBeDisabled();
  });

  test('has no axe violations', async () => {
    const { container } = render(<ConsentScreen {...props} />);
    await expectNoAxeViolations(container);
  });

  test('exposes its heading as a focus target for step changes', () => {
    const ref = createRef<HTMLHeadingElement>();
    render(<ConsentScreen {...props} headingRef={ref} />);
    ref.current?.focus();
    expect(screen.getByRole('heading', { level: 2, name: /review & agree to monitoring/i })).toHaveFocus();
  });
});
