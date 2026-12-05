export type ThemeMode = 'dark' | 'light' | 'custom';

export interface AppThemeConfig {
  mode: ThemeMode;
  pageBg: string;
  surfaceBg: string;
  spaceBg: string;
  inputBg: string;
  textColor: string;
  borderColor: string;
  accentColor: string;
}

const THEME_STORAGE_KEY = 'boq_app_theme_v1';

export const DARK_THEME_PRESET: AppThemeConfig = {
  mode: 'dark',
  pageBg: '#0b0f19',
  surfaceBg: '#111827',
  spaceBg: '#111827',
  inputBg: '#0b0f19',
  textColor: '#f8fafc',
  borderColor: '#1e293b',
  accentColor: '#10b981',
};

export const LIGHT_THEME_PRESET: AppThemeConfig = {
  mode: 'light',
  pageBg: '#e2e8f0',
  surfaceBg: '#ffffff',
  spaceBg: '#f8fafc',
  inputBg: '#f1f5f9',
  textColor: '#0f172a',
  borderColor: '#cbd5e1',
  accentColor: '#059669',
};

export function createDefaultCustomTheme(base?: AppThemeConfig): AppThemeConfig {
  const src = base || DARK_THEME_PRESET;
  return {
    ...src,
    mode: 'custom',
  };
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6 && clean.length !== 3) return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return [r, g, b];
}

function mixHexColors(hexA: string, hexB: string, weightA: number): string {
  const rgbA = parseHexRgb(hexA);
  const rgbB = parseHexRgb(hexB);
  if (!rgbA || !rgbB) return hexA;
  const wA = Math.min(1, Math.max(0, weightA));
  const wB = 1 - wA;
  const r = Math.round(rgbA[0] * wA + rgbB[0] * wB);
  const g = Math.round(rgbA[1] * wA + rgbB[1] * wB);
  const b = Math.round(rgbA[2] * wA + rgbB[2] * wB);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function isLightHexColor(hex: string): boolean {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  // Relative luminance (0..255 scale)
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance >= 145;
}

export function loadThemeConfig(): AppThemeConfig {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DARK_THEME_PRESET;
    const parsed = JSON.parse(raw) as Partial<AppThemeConfig>;
    if (!parsed || !parsed.mode) return DARK_THEME_PRESET;
    if (parsed.mode === 'light') return LIGHT_THEME_PRESET;
    if (parsed.mode === 'dark') return DARK_THEME_PRESET;
    return {
      ...DARK_THEME_PRESET,
      ...parsed,
      mode: 'custom',
    };
  } catch {
    return DARK_THEME_PRESET;
  }
}

export function saveThemeConfig(theme: AppThemeConfig): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
  } catch {
    // ignore storage errors
  }
}

export function applyThemeToDocument(theme: AppThemeConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effective =
    theme.mode === 'dark'
      ? DARK_THEME_PRESET
      : theme.mode === 'light'
      ? LIGHT_THEME_PRESET
      : theme;

  const surfaceIsLight = isLightHexColor(effective.surfaceBg);
  const pageIsLight = isLightHexColor(effective.pageBg);
  const inputIsLight = isLightHexColor(effective.inputBg);
  const spaceIsLight = isLightHexColor(effective.spaceBg);
  const uiIsLight = surfaceIsLight || pageIsLight;

  const elevatedBg = mixHexColors(effective.surfaceBg, effective.borderColor, 0.72);
  const hoverBg = mixHexColors(effective.surfaceBg, effective.accentColor, 0.88);
  const accentRgb = parseHexRgb(effective.accentColor);
  const accentSoft = accentRgb
    ? `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.15)`
    : 'rgba(16, 185, 129, 0.15)';

  root.dataset.themeMode = effective.mode;
  root.dataset.surfaceLight = uiIsLight ? 'true' : 'false';
  root.dataset.spaceLight = spaceIsLight ? 'true' : 'false';
  root.style.colorScheme = uiIsLight ? 'light' : 'dark';

  root.style.setProperty('--app-page-bg', effective.pageBg);
  root.style.setProperty('--app-surface-bg', effective.surfaceBg);
  root.style.setProperty('--app-elevated-bg', elevatedBg);
  root.style.setProperty('--app-hover-bg', hoverBg);
  root.style.setProperty('--app-space-bg', effective.spaceBg);
  root.style.setProperty('--app-input-bg', effective.inputBg);
  root.style.setProperty('--app-input-text', inputIsLight ? '#0f172a' : '#f8fafc');
  root.style.setProperty('--app-text', effective.textColor);
  root.style.setProperty(
    '--app-muted',
    uiIsLight || !isLightHexColor(effective.textColor) ? '#475569' : '#94a3b8'
  );
  root.style.setProperty('--app-border', effective.borderColor);
  root.style.setProperty('--app-accent', effective.accentColor);
  root.style.setProperty('--app-accent-soft', accentSoft);
}
