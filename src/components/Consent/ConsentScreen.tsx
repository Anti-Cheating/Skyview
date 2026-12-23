import { Box } from '@mui/material';
import {
  ShieldOutlined as ShieldIcon,
  DesktopWindows as ScreenIcon,
  Mic as MicIcon,
  VolumeUp as AudioIcon,
  Keyboard as KeyboardIcon,
  Videocam as CameraIcon,
  Memory as HelperIcon,
  CheckCircle as CheckIcon,
} from '@mui/icons-material';
import type { ReactNode } from 'react';
import { TOKENS } from '../../theme';
import { CardTitle, Secondary, Caption } from '../layout/Typography';
import { ActionButton } from '../common/ActionButton';

interface Props {
  body: string;
  /** Stored on the consent record for evidence; not shown to the candidate. */
  version: string;
  companyName?: string | null;
  companyLogoUrl?: string | null;
  onAgree: () => void;
  onDecline: () => void;
  busy?: boolean;
  /** Focus target for step changes. */
  headingRef?: React.Ref<HTMLHeadingElement>;
}

const BRAND = TOKENS.brand;
const BRAND_BG = TOKENS.brandBg;
const LIGHT_BG = TOKENS.bgCard;
const LIGHT_BORDER = TOKENS.border;

/**
 * What the candidate reads is derived from `body` — the exact text stored on
 * their consent record as evidence.
 *
 * It used to be this file. `body` and `version` were passed in and dropped,
 * and the screen showed a hardcoded list, so the text kept as proof of
 * consent was not the text anyone had read. It had already drifted: consent
 * v1.1 added the live webcam in October and this screen never mentioned a
 * camera. Under GDPR Art. 7(1) a snapshot that does not match the screen
 * demonstrates nothing.
 *
 * Parsing the stored text keeps the tile design while making drift
 * impossible: a clause added to consent_texts appears here on its own.
 */
type Section = { lead: string; items: string[] };
type ParsedConsent = { intro: string[]; sections: Section[]; assurances: string[] };

const BULLET = /^\s*•\s+/;

export function parseConsentBody(body: string): ParsedConsent {
  const intro: string[] = [];
  const sections: Section[] = [];
  const assurances: string[] = [];

  let current: Section | null = null;
  let seenBullets = false;

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    if (BULLET.test(raw)) {
      seenBullets = true;
      if (!current) current = { lead: '', items: [] };
      current.items.push(line.replace(BULLET, '').trim());
      continue;
    }

    // A non-bullet line closes any open list.
    if (current) {
      sections.push(current);
      current = null;
    }
    // A line ending in ':' introduces the list that follows it.
    if (line.endsWith(':')) {
      current = { lead: line.replace(/:$/, ''), items: [] };
    } else if (seenBullets) {
      assurances.push(line);
    } else {
      intro.push(line);
    }
  }
  if (current) sections.push(current);

  return { intro, sections, assurances: assurances.filter((a) => a.length > 0) };
}

/** A short label for a bullet, so the tile keeps a heading. */
function labelFor(text: string): string {
  const t = text.toLowerCase();
  if (t.includes('screen')) return 'Screen & open apps';
  if (t.includes('microphone')) return 'Microphone';
  if (t.includes('meeting audio')) return 'Meeting audio';
  if (t.includes('keyboard')) return 'Keystroke metrics';
  if (t.includes('webcam live') || t.includes('eyes and head')) return 'Live webcam';
  if (t.includes('arrows are worked out')) return 'On your device';
  if (t.includes('events such as')) return 'Helper events';
  if (t.includes('diagnostic log')) return 'Diagnostic log';
  // Unknown clause: first few words, so a new bullet still reads as a tile
  // rather than losing its heading.
  const words = text.split(/\s+/).slice(0, 3).join(' ');
  return words.replace(/[,.;:]$/, '');
}

function iconFor(text: string): ReactNode {
  const t = text.toLowerCase();
  if (t.includes('screen')) return <ScreenIcon />;
  if (t.includes('microphone')) return <MicIcon />;
  if (t.includes('meeting audio') || t.includes('audio played')) return <AudioIcon />;
  if (t.includes('keyboard')) return <KeyboardIcon />;
  if (t.includes('webcam') || t.includes('camera') || t.includes('arrows')) return <CameraIcon />;
  if (t.includes('helper') || t.includes('diagnostic') || t.includes('events such as')) return <HelperIcon />;
  return <ShieldIcon />;
}

/** Consent step body — a card that slots under the page header + stepper.
 *  Renders structured, branded content (recorded-item tiles + assurances).
 *  The `body` prop remains the source of truth for what's stored as
 *  evidence; this is the human-friendly presentation of the same terms. */
export default function ConsentScreen({ body, companyName, onAgree, onDecline, busy, headingRef }: Props) {
  const { intro, sections, assurances } = parseConsentBody(body);

  return (
    <Box sx={{
      width: 600, maxWidth: '100%', bgcolor: LIGHT_BG,
      borderRadius: '16px', border: `1px solid ${LIGHT_BORDER}`,
      boxShadow: '0 4px 24px rgba(17, 24, 39, 0.06)', overflow: 'hidden',
    }}>
      {/* Card header row */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 3, md: 4 }, pt: 3, pb: 1 }}>
        <Box sx={{
          width: 38, height: 38, borderRadius: '10px', flexShrink: 0,
          bgcolor: BRAND_BG, color: BRAND, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <ShieldIcon sx={{ fontSize: 20 }} />
        </Box>
        <Box>
          <CardTitle component="h2" ref={headingRef} tabIndex={-1} sx={{ m: 0, fontWeight: 700, color: TOKENS.textPrimary }}>
            Review &amp; agree to monitoring
          </CardTitle>
          <Caption sx={{ color: TOKENS.textSecondary }}>Required before this interview can start</Caption>
        </Box>
      </Box>

      <Box sx={{ px: { xs: 3, md: 4 }, pt: 1.5, pb: 1 }}>
        {/* Lead-in. The company name is the only thing substituted; the
            sentence itself comes from the stored text. */}
        {intro.map((para, i) => (
          <Secondary key={para} sx={{ color: TOKENS.textSecondary, mb: i === intro.length - 1 ? 2 : 1.25 }}>
            {i === 0 && companyName
              ? para.replace(/^This interview uses/, `${companyName} uses`)
              : para}
          </Secondary>
        ))}

        {sections.map((section) => (
          <Box key={section.lead} sx={{ mb: 2.5 }}>
            {section.lead && (
              <Secondary sx={{ color: TOKENS.textSecondary, mb: 1.25 }}>{section.lead}:</Secondary>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
              {section.items.map((item) => (
                <Box key={item} sx={{
                  display: 'flex', gap: 1.25, alignItems: 'flex-start',
                  p: 1.5, borderRadius: '10px', bgcolor: '#FAFBFC', border: `1px solid ${LIGHT_BORDER}`,
                }}>
                  <Box sx={{
                    width: 32, height: 32, borderRadius: '8px', flexShrink: 0,
                    bgcolor: BRAND_BG, color: BRAND,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', '& svg': { fontSize: 18 },
                  }}>
                    <Box component="span" aria-hidden sx={{ display: 'flex' }}>{iconFor(item)}</Box>
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Secondary sx={{ fontWeight: 600, color: TOKENS.textPrimary, fontSize: '0.85rem' }}>
                      {labelFor(item)}
                    </Secondary>
                    <Caption sx={{ display: 'block', color: TOKENS.textSecondary, lineHeight: 1.45 }}>
                      {item}
                    </Caption>
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        ))}

        {/* Closing paragraphs — brand check rows */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, mb: 1 }}>
          {assurances.map((line) => (
            <AssuranceRow key={line}>{line}</AssuranceRow>
          ))}
        </Box>
      </Box>

      {/* Footer actions */}
      <Box sx={{
        display: 'flex', gap: 1.25, justifyContent: 'flex-end',
        px: { xs: 3, md: 4 }, py: 2.5, mt: 1,
        borderTop: `1px solid ${LIGHT_BORDER}`, bgcolor: '#FCFCFD',
      }}>
        <ActionButton variant="secondary" onClick={onDecline} disabled={busy}>Decline</ActionButton>
        <ActionButton onClick={onAgree} loading={busy}>Agree &amp; continue</ActionButton>
      </Box>
    </Box>
  );
}

function AssuranceRow({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
      <CheckIcon sx={{ color: BRAND, fontSize: 17, mt: '1px', flexShrink: 0 }} />
      <Caption sx={{ color: TOKENS.textSecondary, lineHeight: 1.5 }}>{children}</Caption>
    </Box>
  );
}
