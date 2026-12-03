import { Box } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import {
  CheckCircle as CheckIcon,
  Schedule as PendingIcon,
} from '@mui/icons-material';
import { ActionButton } from '../common/ActionButton';
import { Secondary, Caption } from '../layout/Typography';
import { TOKENS } from '../../theme';

interface PermissionRowProps {
  title: string;
  desc: string;
  done: boolean;
  onEnable: () => void;
}

export default function PermissionRow({ title, desc, done, onEnable }: PermissionRowProps) {
  return (
    <Box sx={{
      display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 1, mt: 0.75,
      borderRadius: '8px',
      bgcolor: done ? 'rgba(76, 217, 100, 0.06)' : TOKENS.bg,
      border: `1px solid ${done ? 'rgba(76, 217, 100, 0.3)' : TOKENS.border}`,
    }}>
      <Box aria-hidden="true" sx={{
        width: 22, height: 22, borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        bgcolor: done ? TOKENS.brand : TOKENS.border,
        color: done ? TOKENS.onBrand : TOKENS.textSecondary,
        flexShrink: 0,
      }}>
        {done ? <CheckIcon sx={{ fontSize: 14 }} /> : <PendingIcon sx={{ fontSize: 14 }} />}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Secondary sx={{ fontWeight: 600, color: done ? TOKENS.successText : TOKENS.textPrimary }}>
          {title}
        </Secondary>
        <Caption sx={{ display: 'block', color: TOKENS.textSecondary }}>
          {done ? 'Granted to Trueyy Helper' : desc}
        </Caption>
        <Box component="span" role="status" sx={visuallyHidden}>
          {`${title}: ${done ? 'granted' : 'not granted'}`}
        </Box>
      </Box>
      {!done && (
        <ActionButton
          onClick={onEnable}
          aria-label={`Enable ${title.toLowerCase()}`}
          sx={{ px: 1.25, py: 0.25, fontSize: '0.688rem', flexShrink: 0 }}
        >
          Enable
        </ActionButton>
      )}
    </Box>
  );
}
