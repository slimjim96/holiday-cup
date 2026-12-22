import { THEME_ORDER, THEMES } from '../themes/themes';
import type { ThemeId } from '../types/protocol';

interface ThemePickerProps {
  value: ThemeId;
  onChange: (theme: ThemeId) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function ThemePicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: ThemePickerProps) {
  return (
    <div className={`theme-picker-grid ${compact ? 'compact' : ''}`}>
      {THEME_ORDER.map((id) => {
        const t = THEMES[id];
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            className={`theme-chip ${active ? 'active' : ''}`}
            disabled={disabled}
            onClick={() => onChange(id)}
            title={`${t.label} — ${t.tagline}`}
          >
            <span className="theme-chip-swatches" aria-hidden="true">
              <span className="theme-swatch-dot" style={{ background: t.accentPrimary }} />
              <span className="theme-swatch-dot" style={{ background: t.accentSecondary }} />
            </span>
            <span className="theme-chip-label">{t.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
