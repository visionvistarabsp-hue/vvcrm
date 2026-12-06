export const CRM_THEME_IDS = ['purple', 'blue', 'green', 'orange', 'red'] as const;

export type CrmThemeId = (typeof CRM_THEME_IDS)[number];
type PrimaryShade = 25 | 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
type Rgb = [number, number, number];

export const DEFAULT_CRM_THEME: CrmThemeId = 'purple';

export const CRM_THEMES: ReadonlyArray<{ id: CrmThemeId; label: string; color: string }> = [
  { id: 'purple', label: 'Purple', color: '#6D4AFF' },
  { id: 'blue', label: 'Blue', color: '#1D63D8' },
  { id: 'green', label: 'Green', color: '#188352' },
  { id: 'orange', label: 'Orange', color: '#B45309' },
  { id: 'red', label: 'Red', color: '#C73748' },
];

const BASE_COLORS: Record<CrmThemeId, string> = {
  purple: '#6D4AFF',
  blue: '#1D63D8',
  green: '#188352',
  orange: '#B45309',
  red: '#C73748',
};

const PURPLE_RAMP: Record<PrimaryShade, string> = {
  25: '#FBFAFF',
  50: '#F5F2FF',
  100: '#EEE9FF',
  200: '#6F58D4',
  300: '#C4B2FF',
  400: '#9A83FF',
  500: '#6D4AFF',
  600: '#5837D8',
  700: '#4529B3',
  800: '#331E85',
  900: '#2E1A72',
};

const LIGHT_MIX: Record<25 | 50 | 100 | 200 | 300 | 400, number> = {
  25: 0.985,
  50: 0.96,
  100: 0.92,
  200: 0.84,
  300: 0.72,
  400: 0.5,
};

const DARK_MIX: Record<600 | 700 | 800 | 900, number> = {
  600: 0.18,
  700: 0.35,
  800: 0.52,
  900: 0.62,
};

function hexToRgb(hex: string): Rgb {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function blendRgb(from: Rgb, to: Rgb, amount: number): string {
  return from
    .map((channel, index) => Math.round(channel * (1 - amount) + to[index] * amount))
    .join(' ');
}

function hexToChannels(hex: string): string {
  return hexToRgb(hex).join(' ');
}

export function isCrmThemeId(value: unknown): value is CrmThemeId {
  return typeof value === 'string' && CRM_THEME_IDS.some((id) => id === value);
}

export function getPrimaryRamp(theme: CrmThemeId): Record<PrimaryShade, string> {
  if (theme === 'purple') {
    return Object.fromEntries(
      Object.entries(PURPLE_RAMP).map(([shade, hex]) => [shade, hexToChannels(hex)]),
    ) as Record<PrimaryShade, string>;
  }

  const base = hexToRgb(BASE_COLORS[theme]);
  const white: Rgb = [255, 255, 255];
  const black: Rgb = [0, 0, 0];

  return {
    25: blendRgb(base, white, LIGHT_MIX[25]),
    50: blendRgb(base, white, LIGHT_MIX[50]),
    100: blendRgb(base, white, LIGHT_MIX[100]),
    200: blendRgb(base, white, LIGHT_MIX[200]),
    300: blendRgb(base, white, LIGHT_MIX[300]),
    400: blendRgb(base, white, LIGHT_MIX[400]),
    500: base.join(' '),
    600: blendRgb(base, black, DARK_MIX[600]),
    700: blendRgb(base, black, DARK_MIX[700]),
    800: blendRgb(base, black, DARK_MIX[800]),
    900: blendRgb(base, black, DARK_MIX[900]),
  };
}

export function applyCrmTheme(theme: CrmThemeId): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const ramp = getPrimaryRamp(theme);

  for (const [shade, rgb] of Object.entries(ramp)) {
    root.style.setProperty(`--primary-${shade}-rgb`, rgb);
  }
}
