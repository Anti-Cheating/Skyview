/**
 * Single input for a second factor, accepting either a six-digit TOTP value
 * or a recovery code.
 *
 * One field rather than two, because asking "is this a code or a recovery
 * code?" pushes a distinction onto the user that the server can work out from
 * the shape. The field just widens its allowed characters once what has been
 * typed stops looking like digits.
 */
import { TextField, InputAdornment } from '@mui/material';
import { VpnKey as KeyIcon } from '@mui/icons-material';

export interface CodeFieldProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  placeholder?: string;
  helperText?: string;
  error?: boolean;
  onEnter?: () => void;
}

/** Allow digits for TOTP, plus the recovery alphabet and its separator. */
const ALLOWED = /[^0-9A-Za-z-]/g;

export function CodeField({
  value,
  onChange,
  disabled = false,
  autoFocus = false,
  label = 'Authentication code',
  placeholder = '123456',
  helperText,
  error = false,
  onEnter,
}: CodeFieldProps) {
  return (
    <TextField
      fullWidth
      value={value}
      autoFocus={autoFocus}
      disabled={disabled}
      label={label}
      error={error}
      helperText={helperText}
      placeholder={placeholder}
      // Lets a password manager or the iOS SMS-style suggestion fill it.
      autoComplete="one-time-code"
      inputProps={{
        inputMode: 'text',
        maxLength: 11, // XXXXX-XXXXX
        spellCheck: false,
        autoCapitalize: 'characters',
        style: { letterSpacing: '0.18em', fontVariantNumeric: 'tabular-nums' },
      }}
      InputProps={{
        startAdornment: (
          <InputAdornment position="start">
            <KeyIcon fontSize="small" />
          </InputAdornment>
        ),
      }}
      onChange={(e) => onChange(e.target.value.replace(ALLOWED, '').toUpperCase())}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onEnter) {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}
