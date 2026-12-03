import { Box } from '@mui/material';
import {
  ShieldOutlined as ShieldIcon,
  DesktopWindows as ScreenIcon,
  Mic as MicIcon,
  VolumeUp as AudioIcon,
  Keyboard as KeyboardIcon,
  Videocam as WebcamIcon,
  CheckCircle as CheckIcon,
} from '@mui/icons-material';
import { useId, type ReactNode } from 'react';
import { TOKENS } from '../../theme';
import { CardTitle, Secondary, Caption } from '../layout/Typography';
import { ActionButton } from '../common/ActionButton';
import { consentCoversCamera } from './consentVersion';

interface Props {
  body: string;
  /** Stored on the consent record for evidence. Not shown as text; it only
   *  decides whether the webcam item is listed (v1.1+). */
  version: string;
  companyName?: string | null;
  companyLogoUrl?: string | null;
  onAgree: () => void;
  onDecline: () => void;
  busy?: boolean;
  headingRef?: React.Ref<HTMLHeadingElement>;
}

const BRAND = TOKENS.brand;
const BRAND_BG = TOKENS.brandBg;
const LIGHT_BG = TOKENS.bgCard;
const LIGHT_BORDER = TOKENS.border;

// Always-recorded items, shown as branded tiles. v1.1+ adds WEBCAM_ITEM.
const RECORDED = [
  { icon: <ScreenIcon />, label: 'Screen & open apps', desc: 'Your screen and the titles of applications you have open' },
  { icon: <MicIcon />, label: 'Microphone', desc: 'Your microphone audio during the interview' },
  { icon: <AudioIcon />, label: 'Meeting audio', desc: 'Audio played on your device from the meeting' },
  { icon: <KeyboardIcon />, label: 'Keystroke metrics', desc: 'Timing and paste events — never the content you type' },
];

const WEBCAM_ITEM = {
  icon: <WebcamIcon />,
  label: 'Webcam',
  desc: 'Only if your interviewer turns it on: shown live, never recorded or stored',
};

const ASSURANCES = [
  'Used only to assess interview integrity, shared with the company that invited you',
  'You can withdraw consent at any time — your interviewer is notified and recording stops immediately',
  'Withdrawing does not affect data already recorded; data is kept per the company’s retention policy',
];

/** Consent step body — a card that slots under the page header + stepper.
 *  The tiles and assurances are a summary; the full stored `body` (the
 *  text the candidate agrees to) is shown below them in a scrollable
 *  region. */
export default function ConsentScreen({ body, version, companyName, onAgree, onDecline, busy, headingRef }: Props) {
  const recorded = consentCoversCamera(version) ? [...RECORDED, WEBCAM_ITEM] : RECORDED;
  const fullTextId = useId();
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
        <Secondary sx={{ color: TOKENS.textSecondary, mb: 2.5 }}>
          {companyName ? `${companyName} uses` : 'This interview uses'} Trueyy integrity
          monitoring. For the duration of this session we will record:
        </Secondary>

        {/* Recorded items — branded tiles */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25, mb: 3 }}>
          {recorded.map((item) => (
            <Box key={item.label} sx={{
              display: 'flex', gap: 1.25, alignItems: 'flex-start',
              p: 1.5, borderRadius: '10px', bgcolor: '#FAFBFC', border: `1px solid ${LIGHT_BORDER}`,
            }}>
              <Box sx={{
                width: 32, height: 32, borderRadius: '8px', flexShrink: 0,
                bgcolor: BRAND_BG, color: BRAND,
                display: 'flex', alignItems: 'center', justifyContent: 'center', '& svg': { fontSize: 18 },
              }}>
                <Box component="span" aria-hidden sx={{ display: 'flex' }}>{item.icon}</Box>
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Secondary sx={{ fontWeight: 600, color: TOKENS.textPrimary, fontSize: '0.85rem' }}>
                  {item.label}
                </Secondary>
                <Caption sx={{ display: 'block', color: TOKENS.textSecondary, lineHeight: 1.45 }}>
                  {item.desc}
                </Caption>
              </Box>
            </Box>
          ))}
        </Box>

        {/* Assurances — brand check rows */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, mb: 1 }}>
          {ASSURANCES.map((line) => (
            <AssuranceRow key={line}>{line}</AssuranceRow>
          ))}
        </Box>

        <Box component="h3" id={fullTextId} sx={{ m: 0, mt: 2.5, mb: 1, fontSize: '0.95rem', fontWeight: 700, color: TOKENS.textPrimary }}>
          Full consent text
        </Box>
        <Box
          role="region"
          aria-labelledby={fullTextId}
          tabIndex={0}
          sx={{
            maxHeight: 240, overflowY: 'auto', p: 1.5, mb: 1,
            border: `1px solid ${LIGHT_BORDER}`, borderRadius: '8px',
            color: TOKENS.textSecondary, fontSize: '0.8rem', lineHeight: 1.55,
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
            '&:focus-visible': { outline: `2px solid ${TOKENS.focusRing}`, outlineOffset: 2 },
          }}
        >
          {body}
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
