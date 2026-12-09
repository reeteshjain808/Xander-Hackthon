/**
 * Custom (user-designed) themes. A custom theme starts from a preset theme ("base") and overrides some of its colours.
 * The overrides become CSS variables (the same design tokens the presets use), so every component, chart and the
 * sign-in page follow a custom theme exactly like a preset. Colours are always #rrggbb (also validated on the server).
 */

export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemePalette = 'aurora' | 'midnight' | 'ocean' | 'neural' | 'modern' | 'emerald';
export type BackgroundAnimation = 'aurora' | 'network' | 'calm' | 'none';

export type ThemeColorKey =
  | 'primary' | 'secondary' | 'accent' | 'background' | 'sidebar' | 'header' | 'card' | 'text' | 'button' | 'border' | 'gradientStart' | 'gradientEnd';

export interface CustomTheme {
  id: string;
  name: string;
  base: ThemePalette;
  appearance: ThemeMode;
  colors: Partial<Record<ThemeColorKey, string>>;
  /** Chart palette (up to 10). Empty = the base theme's chart colours. */
  chart: string[];
  animation: BackgroundAnimation;
  radius: number;
  updatedAt?: string | null;
}

export interface ColorField {
  key: ThemeColorKey;
  label: string;
  hint: string;
  /** Design token the base value is read from (for "reset" and the editor's defaults). */
  token: string;
}

export const COLOR_FIELDS: ColorField[] = [
  { key: 'primary', label: 'Primary', hint: 'Links, highlights, active items', token: '--rd-primary' },
  { key: 'secondary', label: 'Secondary', hint: 'Navigation highlight and glows', token: '--rd-brand-3' },
  { key: 'accent', label: 'Accent', hint: 'Secondary highlights', token: '--rd-accent' },
  { key: 'button', label: 'Buttons', hint: 'Filled buttons, toggles, focus', token: '--mat-sys-primary' },
  { key: 'background', label: 'Background', hint: 'Page background', token: '--rd-bg' },
  { key: 'card', label: 'Cards', hint: 'Cards, tables, dialogs', token: '--rd-surface' },
  { key: 'header', label: 'Header', hint: 'Top bar', token: '--rd-header' },
  { key: 'sidebar', label: 'Sidebar', hint: 'Navigation background', token: '--rd-sidebar' },
  { key: 'text', label: 'Text', hint: 'Main text colour', token: '--rd-text' },
  { key: 'border', label: 'Borders', hint: 'Card and table lines', token: '--rd-border' },
  { key: 'gradientStart', label: 'Gradient start', hint: 'Logo, avatars, sign-in glow', token: '--rd-brand-1' },
  { key: 'gradientEnd', label: 'Gradient end', hint: 'Logo, avatars, sign-in glow', token: '--rd-brand-2' },
];

export const CHART_SLOTS = 8;
export const BACKGROUND_ANIMATIONS: { id: BackgroundAnimation; name: string; description: string }[] = [
  { id: 'aurora', name: 'Aurora', description: 'Every layer: gradients, light ribbon, grid, data network.' },
  { id: 'network', name: 'Data network', description: 'Connected data points and grid, quieter gradients.' },
  { id: 'calm', name: 'Calm', description: 'Slow drifting gradients only.' },
  { id: 'none', name: 'Still', description: 'A still gradient, no motion.' },
];

/** Professional starting points for a custom theme. */
export const COLOR_PRESETS: { id: string; name: string; appearance: ThemeMode; base: ThemePalette; colors: Record<ThemeColorKey, string>; chart: string[] }[] = [
  { id: 'corporate-navy', name: 'Corporate Navy', appearance: 'light', base: 'modern',
    colors: { primary: '#1d4ed8', secondary: '#38bdf8', accent: '#0891b2', button: '#1d4ed8', background: '#f4f6fa', card: '#ffffff', header: '#ffffff', sidebar: '#0f1e3d', text: '#13203a', border: '#dfe4ee', gradientStart: '#1d4ed8', gradientEnd: '#06b6d4' },
    chart: ['#1d4ed8', '#0891b2', '#f59e0b', '#e11d48', '#7c3aed', '#16a34a', '#ea580c', '#64748b'] },
  { id: 'graphite-gold', name: 'Graphite & Gold', appearance: 'dark', base: 'midnight',
    colors: { primary: '#f2c14e', secondary: '#f59e0b', accent: '#38bdf8', button: '#f2c14e', background: '#111316', card: '#1a1d22', header: '#1a1d22', sidebar: '#0b0c0e', text: '#ecedef', border: '#2c3038', gradientStart: '#f59e0b', gradientEnd: '#f2c14e' },
    chart: ['#f2c14e', '#38bdf8', '#a78bfa', '#f472b6', '#34d399', '#fb923c', '#60a5fa', '#94a3b8'] },
  { id: 'slate-teal', name: 'Slate & Teal', appearance: 'dark', base: 'ocean',
    colors: { primary: '#2dd4bf', secondary: '#5eead4', accent: '#60a5fa', button: '#2dd4bf', background: '#0f172a', card: '#162032', header: '#162032', sidebar: '#0b1220', text: '#e2e8f0', border: '#263247', gradientStart: '#14b8a6', gradientEnd: '#3b82f6' },
    chart: ['#2dd4bf', '#60a5fa', '#fbbf24', '#f87171', '#a78bfa', '#34d399', '#fb923c', '#94a3b8'] },
  { id: 'royal-indigo', name: 'Royal Indigo', appearance: 'dark', base: 'neural',
    colors: { primary: '#a5b4fc', secondary: '#c084fc', accent: '#f0abfc', button: '#818cf8', background: '#0e0b24', card: '#17133a', header: '#17133a', sidebar: '#0a0820', text: '#ecebff', border: '#2c2660', gradientStart: '#6366f1', gradientEnd: '#c026d3' },
    chart: ['#818cf8', '#c084fc', '#22d3ee', '#f472b6', '#fbbf24', '#34d399', '#fb7185', '#94a3b8'] },
  { id: 'forest', name: 'Forest', appearance: 'light', base: 'emerald',
    colors: { primary: '#166534', secondary: '#84cc16', accent: '#0f766e', button: '#15803d', background: '#f3f6f1', card: '#ffffff', header: '#ffffff', sidebar: '#12301f', text: '#132a1c', border: '#d7e3d6', gradientStart: '#16a34a', gradientEnd: '#0d9488' },
    chart: ['#15803d', '#0d9488', '#ca8a04', '#dc2626', '#7c3aed', '#0284c7', '#ea580c', '#64748b'] },
  { id: 'coral-sunrise', name: 'Coral Sunrise', appearance: 'light', base: 'modern',
    colors: { primary: '#c2410c', secondary: '#fb7185', accent: '#be123c', button: '#ea580c', background: '#fbf7f4', card: '#ffffff', header: '#ffffff', sidebar: '#2b1810', text: '#2a1a12', border: '#efe3da', gradientStart: '#f97316', gradientEnd: '#e11d48' },
    chart: ['#ea580c', '#0d9488', '#ca8a04', '#be123c', '#4f46e5', '#db2777', '#16a34a', '#64748b'] },
];

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

/** Converts any resolved CSS colour (rgb()/rgba()/color(srgb …)/#hex) to #rrggbb; alpha is ignored. */
export function toHex(color: string): string | null {
  const c = color.trim();
  if (HEX.test(c)) return c.toLowerCase();
  const srgb = c.match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/i);
  const rgb = c.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  const parts = srgb ? srgb.slice(1, 4).map((x) => Number(x) * 255) : rgb ? rgb.slice(1, 4).map(Number) : null;
  if (!parts || parts.some((x) => Number.isNaN(x))) return null;
  return '#' + parts.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
}

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const [r, g, b] = channels(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
}

/** Black or white, whichever reads better on the colour. */
export const readableOn = (hex: string) => (contrastRatio(hex, '#ffffff') >= contrastRatio(hex, '#10131f') ? '#ffffff' : '#10131f');
export const isDarkColor = (hex: string) => luminance(hex) < 0.18;

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/** Moves a colour towards white by the given amount (0–1), as #rrggbb. */
function lighten(hex: string, amount: number): string {
  return '#' + channels(hex).map((v) => Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0')).join('');
}

/** Effective colour for a key: the user's value, else the base theme's (as read from the CSS). */
export function effectiveColor(theme: CustomTheme, key: ThemeColorKey, base: Partial<Record<ThemeColorKey, string>>): string | undefined {
  return theme.colors[key] ?? base[key];
}

/**
 * CSS variables for a custom theme. Only what the user changed is overridden (plus the tokens derived from it), so the
 * base theme supplies everything else. `base` holds the base theme's resolved colours (needed for derived tokens).
 */
export function customThemeVars(theme: CustomTheme, base: Partial<Record<ThemeColorKey, string>>): Record<string, string> {
  const v: Record<string, string> = {};
  const c = theme.colors;
  if (c.primary) { v['--rd-primary'] = c.primary; v['--rd-primary-soft'] = mix(c.primary, 15, 'var(--rd-surface)'); v['--rd-on-primary'] = readableOn(c.primary); }
  if (c.secondary) { v['--rd-brand-3'] = c.secondary; v['--rd-sidebar-accent'] = c.secondary; }
  if (c.accent) v['--rd-accent'] = c.accent;
  if (c.button) {
    v['--mat-sys-primary'] = c.button; v['--mat-sys-on-primary'] = readableOn(c.button);
    v['--mat-sys-primary-container'] = mix(c.button, 22, 'var(--rd-surface)');
  }
  if (c.background) { v['--rd-bg'] = c.background; v['--rd-surface-2'] = mix(c.background, 55, 'var(--rd-surface)'); }
  if (c.card) {
    v['--rd-surface'] = c.card; v['--mat-sys-surface'] = c.card; v['--mat-sys-surface-container'] = c.card;
    // Tooltips: dark on light cards, a lighter shade on dark cards; the text is always readable on it.
    const tip = isDarkColor(c.card) ? lighten(c.card, 0.18) : '#1b2133';
    v['--rd-chart-tooltip'] = tip;
    v['--rd-chart-tooltip-text'] = readableOn(tip);
  }
  if (c.header) v['--rd-header'] = c.header;
  if (c.text) {
    v['--rd-text'] = c.text; v['--rd-muted'] = mix(c.text, 64, 'var(--rd-surface)'); v['--rd-chart-text'] = mix(c.text, 70, 'var(--rd-surface)');
    v['--mat-sys-on-surface'] = c.text;
  }
  if (c.border) { v['--rd-border'] = c.border; v['--rd-chart-grid'] = mix(c.border, 55, 'transparent'); }
  if (c.gradientStart) v['--rd-brand-1'] = c.gradientStart;
  if (c.gradientEnd) v['--rd-brand-2'] = c.gradientEnd;
  if (c.sidebar) {
    const dark = isDarkColor(c.sidebar);
    v['--rd-sidebar'] = c.sidebar;
    v['--rd-sidebar-top'] = mix(c.sidebar, 90, dark ? '#ffffff' : '#000000');
    v['--rd-sidebar-bottom'] = mix(c.sidebar, 92, '#000000');
    v['--rd-sidebar-text'] = dark ? '#cdd2e6' : '#3f4a5e';
    v['--rd-sidebar-strong'] = dark ? '#ffffff' : '#0f172a';
    v['--rd-sidebar-hover'] = dark ? 'rgba(255, 255, 255, .07)' : 'rgba(15, 23, 42, .06)';
    v['--rd-sidebar-warn'] = dark ? '#fcd34d' : '#a1530a';
    v['--rd-sidebar-good'] = dark ? '#86efac' : '#15803d';
    if (!c.secondary) v['--rd-sidebar-accent'] = dark ? '#c7d2fe' : (c.primary ?? base.primary ?? '#2563eb');
  }
  theme.chart.slice(0, 10).forEach((col, i) => { if (isHex(col)) v[`--rd-chart-${i + 1}`] = col; });
  v['--rd-radius'] = `${Math.max(4, Math.min(24, theme.radius || 14))}px`;

  // Sign-in background, derived from the gradient and background colours when either was customised.
  if (c.background || c.gradientStart || c.gradientEnd || c.secondary) {
    const bg = effectiveColor(theme, 'background', base) ?? '#0b0f1f';
    const g1 = effectiveColor(theme, 'gradientStart', base) ?? '#6d5cff';
    const g2 = effectiveColor(theme, 'gradientEnd', base) ?? '#22d3ee';
    const g3 = effectiveColor(theme, 'secondary', base) ?? g2;
    if (isDarkColor(bg)) {
      Object.assign(v, {
        '--rd-bd-1': mix(bg, 70, '#000000'), '--rd-bd-2': mix(g1, 24, mix(bg, 70, '#000000')), '--rd-bd-3': mix(g2, 20, mix(bg, 70, '#000000')),
        '--rd-bd-blob-1': g1, '--rd-bd-blob-2': g2, '--rd-bd-blob-3': g3, '--rd-bd-particle': mix(g2, 60, '#ffffff'),
        '--rd-bd-text': '#f1f3fb', '--rd-bd-muted': '#b9bfd6', '--rd-bd-good': '#6ee7b7',
        '--rd-bd-glass': 'rgba(255, 255, 255, .07)', '--rd-bd-glass-border': 'rgba(255, 255, 255, .14)', '--rd-bd-panel': 'rgba(4, 6, 18, .5)',
        '--rd-bd-line': 'rgba(255, 255, 255, .08)', '--rd-bd-sweep': 'rgba(255, 255, 255, .07)', '--rd-bd-shadow': 'rgba(0, 0, 0, .55)',
      });
    } else {
      const text = effectiveColor(theme, 'text', base) ?? '#142033';
      Object.assign(v, {
        '--rd-bd-1': mix(bg, 92, g1), '--rd-bd-2': mix(g1, 16, bg), '--rd-bd-3': mix(g2, 16, bg),
        '--rd-bd-blob-1': mix(g1, 45, '#ffffff'), '--rd-bd-blob-2': mix(g2, 45, '#ffffff'), '--rd-bd-blob-3': mix(g3, 40, '#ffffff'), '--rd-bd-particle': g1,
        '--rd-bd-text': text, '--rd-bd-muted': mix(text, 72, bg), '--rd-bd-good': '#047857',
        '--rd-bd-glass': 'rgba(255, 255, 255, .62)', '--rd-bd-glass-border': mix(g1, 20, 'transparent'), '--rd-bd-panel': 'rgba(255, 255, 255, .78)',
        '--rd-bd-line': mix(g1, 14, 'transparent'), '--rd-bd-sweep': 'rgba(255, 255, 255, .55)', '--rd-bd-shadow': mix(g1, 16, 'transparent'),
      });
    }
  }
  return v;
}

/** Readability problems in a custom theme (text that would be hard to read). */
export function contrastWarnings(theme: CustomTheme, base: Partial<Record<ThemeColorKey, string>>): string[] {
  const get = (k: ThemeColorKey) => effectiveColor(theme, k, base);
  const out: string[] = [];
  const check = (fg: string | undefined, bg: string | undefined, what: string, min = 4.5) => {
    if (fg && bg && isHex(fg) && isHex(bg) && contrastRatio(fg, bg) < min) out.push(`${what} has low contrast (${contrastRatio(fg, bg)}:1, aim for ${min}:1).`);
  };
  check(get('text'), get('card'), 'Text on cards');
  check(get('text'), get('background'), 'Text on the page background');
  check(get('primary'), get('card'), 'Primary colour on cards', 3);
  return out;
}

let counter = 0;
/** A short unique id for a new custom theme (letters, digits and dashes only). */
export function newThemeId(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'theme';
  return `${slug}-${Date.now().toString(36)}${(counter++).toString(36)}`.slice(0, 40);
}
