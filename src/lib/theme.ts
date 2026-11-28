export type ThemeMode = 'light' | 'dark';

export interface AccentOption {
  key: string;
  label: string;
  hex: string;
  hover: string;
  soft: string;
  softBorder: string;
  lightText: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  {
    key: 'indigo',
    label: 'Indigo',
    hex: '#4338ca',
    hover: '#3730a3',
    soft: '#eef2ff',
    softBorder: '#c7d2fe',
    lightText: '#a5b4fc',
  },
  {
    key: 'royal',
    label: 'Royal Blue',
    hex: '#2563eb',
    hover: '#1d4ed8',
    soft: '#eff6ff',
    softBorder: '#bfdbfe',
    lightText: '#93c5fd',
  },
  {
    key: 'navy',
    label: 'Navy Blue',
    hex: '#1e40af',
    hover: '#1e3a8a',
    soft: '#eff6ff',
    softBorder: '#93c5fd',
    lightText: '#93c5fd',
  },
  {
    key: 'sky',
    label: 'Sky Blue',
    hex: '#0284c7',
    hover: '#0369a1',
    soft: '#f0f9ff',
    softBorder: '#bae6fd',
    lightText: '#7dd3fc',
  },
  {
    key: 'cyan',
    label: 'Cyan',
    hex: '#0891b2',
    hover: '#0e7490',
    soft: '#ecfeff',
    softBorder: '#a5f3fc',
    lightText: '#67e8f9',
  },
  {
    key: 'teal',
    label: 'Teal',
    hex: '#0f766e',
    hover: '#115e59',
    soft: '#f0fdfa',
    softBorder: '#99f6e4',
    lightText: '#5eead4',
  },
  {
    key: 'emerald',
    label: 'Emerald',
    hex: '#047857',
    hover: '#065f46',
    soft: '#ecfdf5',
    softBorder: '#a7f3d0',
    lightText: '#6ee7b7',
  },
  {
    key: 'green',
    label: 'Green',
    hex: '#15803d',
    hover: '#166534',
    soft: '#f0fdf4',
    softBorder: '#bbf7d0',
    lightText: '#86efac',
  },
  {
    key: 'lime',
    label: 'Olive Green',
    hex: '#4d7c0f',
    hover: '#3f6212',
    soft: '#f7fee7',
    softBorder: '#d9f99d',
    lightText: '#bef264',
  },
  {
    key: 'amber',
    label: 'Amber Gold',
    hex: '#b45309',
    hover: '#92400e',
    soft: '#fffbeb',
    softBorder: '#fde68a',
    lightText: '#fcd34d',
  },
  {
    key: 'orange',
    label: 'Orange',
    hex: '#c2410c',
    hover: '#9a3412',
    soft: '#fff7ed',
    softBorder: '#fed7aa',
    lightText: '#fdba74',
  },
  {
    key: 'red',
    label: 'Crimson Red',
    hex: '#b91c1c',
    hover: '#991b1b',
    soft: '#fef2f2',
    softBorder: '#fecaca',
    lightText: '#fca5a5',
  },
  {
    key: 'rose',
    label: 'Rose',
    hex: '#be123c',
    hover: '#9f1239',
    soft: '#fff1f2',
    softBorder: '#fecdd3',
    lightText: '#fda4af',
  },
  {
    key: 'pink',
    label: 'Pink',
    hex: '#be185d',
    hover: '#9d174d',
    soft: '#fdf2f8',
    softBorder: '#fbcfe8',
    lightText: '#f9a8d4',
  },
  {
    key: 'fuchsia',
    label: 'Magenta',
    hex: '#a21caf',
    hover: '#86198f',
    soft: '#fdf4ff',
    softBorder: '#f5d0fe',
    lightText: '#f0abfc',
  },
  {
    key: 'purple',
    label: 'Purple',
    hex: '#7e22ce',
    hover: '#6b21a8',
    soft: '#faf5ff',
    softBorder: '#e9d5ff',
    lightText: '#d8b4fe',
  },
  {
    key: 'violet',
    label: 'Violet',
    hex: '#6d28d9',
    hover: '#5b21b6',
    soft: '#f5f3ff',
    softBorder: '#ddd6fe',
    lightText: '#c4b5fd',
  },
  {
    key: 'slate',
    label: 'Slate',
    hex: '#334155',
    hover: '#1e293b',
    soft: '#f1f5f9',
    softBorder: '#cbd5e1',
    lightText: '#cbd5e1',
  },
];

const THEME_MODE_KEY = 'unpos_theme_mode';
const ACCENT_KEY = 'unpos_accent_key';

export interface AppearancePrefs {
  themeMode: ThemeMode;
  accentKey: string;
}

export function getSavedAppearance(): AppearancePrefs {
  try {
    const rawMode = localStorage.getItem(THEME_MODE_KEY);
    const themeMode: ThemeMode = rawMode === 'dark' ? 'dark' : 'light';
    const rawAccent = localStorage.getItem(ACCENT_KEY) || 'indigo';
    const validAccent = ACCENT_OPTIONS.some((a) => a.key === rawAccent) ? rawAccent : 'indigo';
    return { themeMode, accentKey: validAccent };
  } catch {
    return { themeMode: 'light', accentKey: 'indigo' };
  }
}

export function saveAppearance(prefs: AppearancePrefs): void {
  try {
    localStorage.setItem(THEME_MODE_KEY, prefs.themeMode);
    localStorage.setItem(ACCENT_KEY, prefs.accentKey);
  } catch {
    // ignore storage quota errors
  }
}

export function applyAppearanceToDocument(prefs: AppearancePrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = prefs.themeMode === 'dark';
  const accent = ACCENT_OPTIONS.find((a) => a.key === prefs.accentKey) || ACCENT_OPTIONS[0];

  root.classList.toggle('dark', isDark);
  root.setAttribute('data-accent', accent.key);

  root.style.setProperty('--app-accent', accent.hex);
  root.style.setProperty('--app-accent-hover', accent.hover);
  root.style.setProperty('--app-accent-light-text', accent.lightText);

  if (isDark) {
    root.style.setProperty('--app-accent-soft', `color-mix(in srgb, ${accent.hex} 20%, #131c2e)`);
    root.style.setProperty('--app-accent-soft-border', `color-mix(in srgb, ${accent.hex} 45%, #334155)`);
    root.style.setProperty('--app-accent-text', accent.lightText);
  } else {
    root.style.setProperty('--app-accent-soft', accent.soft);
    root.style.setProperty('--app-accent-soft-border', accent.softBorder);
    root.style.setProperty('--app-accent-text', accent.hex);
  }
}
