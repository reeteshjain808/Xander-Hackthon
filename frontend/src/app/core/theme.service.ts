import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { ApiResponse } from './models';
import { PreferencesService } from './preferences.service';
import {
  BackgroundAnimation, CHART_SLOTS, COLOR_FIELDS, CustomTheme, ThemeColorKey, ThemeMode, ThemePalette, customThemeVars, toHex,
} from './theme-custom';

export type { BackgroundAnimation, CustomTheme, ThemeColorKey, ThemeMode, ThemePalette } from './theme-custom';

/** A preset theme id, or "custom" for one of the user's own themes. */
export type ThemeId = ThemePalette | 'custom';

/** The theme in use: a light/dark/system mode plus a preset theme or a custom theme. */
export interface ThemeSelection {
  mode: ThemeMode;
  palette: ThemeId;
  customId?: string | null;
}

export interface ThemeOption<T extends string> {
  id: T;
  name: string;
  description: string;
}

/** A preset theme. Every preset has a light and a dark variant; some are designed for one of them. */
export interface ThemePaletteOption extends ThemeOption<ThemePalette> {
  /** Appearance the theme is designed for. Choosing the theme in Settings switches to it (it can still be changed). */
  preferredMode?: 'light' | 'dark';
}

/** Theme settings as stored on the server for the signed-in user. */
export interface ThemePreferences {
  active: ThemeSelection;
  custom: CustomTheme[];
  saved?: boolean;
  updatedAt?: string | null;
}

export const DEFAULT_THEME: ThemeSelection = { mode: 'system', palette: 'aurora', customId: null };

export const THEME_MODES: (ThemeOption<ThemeMode> & { icon: string })[] = [
  { id: 'light', name: 'Light', icon: 'light_mode', description: 'Bright surfaces for well-lit rooms.' },
  { id: 'dark', name: 'Dark', icon: 'dark_mode', description: 'Dim surfaces that are easier on the eyes at night.' },
  { id: 'system', name: 'System default', icon: 'contrast', description: 'Follows your operating system’s light or dark setting.' },
];

/** Preset themes. Their colours live in styles.scss as CSS variables (data-palette="<id>"); this list only names them. */
export const THEME_PALETTES: ThemePaletteOption[] = [
  { id: 'aurora', name: 'AI Aurora', description: 'Blue, purple and cyan aurora gradients.' },
  { id: 'midnight', name: 'Midnight Intelligence', description: 'Premium near-black with electric-blue and gold glows.', preferredMode: 'dark' },
  { id: 'ocean', name: 'Ocean Flow', description: 'Flowing blues and teals.' },
  { id: 'neural', name: 'Neural Purple', description: 'Modern purple and indigo.' },
  { id: 'modern', name: 'Modern Light', description: 'Clean white and soft blue, with a light navigation bar.', preferredMode: 'light' },
  { id: 'emerald', name: 'Emerald Intelligence', description: 'Deep greens and teals.' },
];

/** Theme ids from earlier versions, mapped to their closest current theme. */
const LEGACY_PALETTES: Record<string, ThemePalette> = { violet: 'aurora', sunset: 'aurora' };
const MODE_IDS = new Set<string>(THEME_MODES.map((m) => m.id));
const PALETTE_IDS = new Set<string>(THEME_PALETTES.map((p) => p.id));
/** Last applied theme, so a refresh and the sign-in page show it before the server answers. */
export const THEME_CACHE_KEY = 'rd.theme.v2';

/** Returns a valid theme, replacing unknown (e.g. hand-edited, outdated or deleted) values with the defaults. */
export function normalizeTheme(value: Partial<Record<keyof ThemeSelection, unknown>> | null | undefined, custom: CustomTheme[] = []): ThemeSelection {
  const mode = typeof value?.mode === 'string' && MODE_IDS.has(value.mode) ? (value.mode as ThemeMode) : DEFAULT_THEME.mode;
  if (value?.palette === 'custom') {
    const id = typeof value.customId === 'string' ? value.customId : null;
    if (id && custom.some((t) => t.id === id)) return { mode, palette: 'custom', customId: id };
    return { mode, palette: DEFAULT_THEME.palette, customId: null };
  }
  const raw = typeof value?.palette === 'string' ? (LEGACY_PALETTES[value.palette] ?? value.palette) : '';
  const palette = PALETTE_IDS.has(raw) ? (raw as ThemePalette) : DEFAULT_THEME.palette;
  return { mode, palette, customId: null };
}

export function sameTheme(a: ThemeSelection, b: ThemeSelection): boolean {
  return a.mode === b.mode && a.palette === b.palette && (a.palette !== 'custom' || a.customId === b.customId);
}

export function themeLabel(t: ThemeSelection, custom: CustomTheme[] = []): string {
  const palette = t.palette === 'custom'
    ? (custom.find((c) => c.id === t.customId)?.name ?? 'Custom theme')
    : (THEME_PALETTES.find((p) => p.id === t.palette)?.name ?? t.palette);
  const mode = THEME_MODES.find((m) => m.id === t.mode)?.name ?? t.mode;
  return `${palette} · ${mode}`;
}

interface ThemeCache { active: ThemeSelection; custom: CustomTheme[]; base: ThemePalette; dark: boolean; vars: Record<string, string>; animation: BackgroundAnimation; }

/**
 * Central theme management. Theme settings belong to the signed-in user and are stored on the server
 * (GET/PUT /api/preferences/theme), so one user's themes never affect another's. The applied theme is written to <html>
 * as the `dark-theme` class, the `data-palette` attribute, `data-bg-anim` and — for custom themes — CSS variable
 * overrides; every colour in the app is a CSS variable, so a change takes effect everywhere at once without a reload.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly prefs = inject(PreferencesService);
  private readonly media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  private readonly baseCache = new Map<string, Partial<Record<ThemeColorKey, string>> & { chart: string[] }>();
  private appliedVars: string[] = [];
  private loadedFor: string | null = null;

  /** Whether the operating system currently prefers a dark theme. */
  readonly systemDark = signal(this.media?.matches ?? false);
  private readonly state = signal<ThemePreferences>(this.initialState());
  /** Increases every time theme colours are written to the page (lets canvas-based charts re-read them). */
  readonly version = signal(0);
  /** True while settings are being saved to the server. */
  readonly saving = signal(false);

  readonly customThemes = computed(() => this.state().custom);
  /** The theme in use. */
  readonly active = computed<ThemeSelection>(() => normalizeTheme(this.state().active, this.state().custom));
  readonly activeCustom = computed(() => (this.active().palette === 'custom' ? this.state().custom.find((t) => t.id === this.active().customId) ?? null : null));
  readonly isDark = computed(() => this.resolvesDark(this.active().mode));
  readonly isDefault = computed(() => sameTheme(this.active(), DEFAULT_THEME));
  readonly animation = computed<BackgroundAnimation>(() => this.activeCustom()?.animation ?? 'aurora');
  readonly label = computed(() => themeLabel(this.active(), this.state().custom));

  constructor() {
    this.media?.addEventListener?.('change', (e) => this.systemDark.set(e.matches));
    effect(() => this.writeToDocument(this.active(), this.isDark(), this.activeCustom()));
    // Each signed-in user gets their own theme settings from the server.
    effect(() => {
      const user = this.auth.user()?.userName ?? null;
      if (user && user !== this.loadedFor) untracked(() => void this.loadForUser(user));
      if (!user) this.loadedFor = null;
    });
  }

  /** Whether a mode shows dark surfaces right now (System default follows the OS). */
  resolvesDark(mode: ThemeMode): boolean {
    return mode === 'dark' || (mode === 'system' && this.systemDark());
  }

  /** Applies a theme and saves it for the signed-in user. */
  apply(theme: ThemeSelection): Promise<void> {
    const t = normalizeTheme(theme, this.state().custom);
    this.state.update((s) => ({ ...s, active: t }));
    // Write immediately as well, so anything that reads colours right after (charts) sees the new theme.
    this.writeToDocument(t, this.resolvesDark(t.mode), this.activeCustom());
    return this.persist();
  }

  reset(): Promise<void> {
    return this.apply(DEFAULT_THEME);
  }

  /** Header quick switch: flips between light and dark, keeping the theme. */
  toggleMode(): Promise<void> {
    return this.apply({ ...this.active(), mode: this.isDark() ? 'light' : 'dark' });
  }

  /** Adds or updates a custom theme (does not apply it). */
  saveCustom(theme: CustomTheme): Promise<void> {
    const t: CustomTheme = { ...theme, name: theme.name.trim(), chart: theme.chart.slice(0, 10) };
    this.state.update((s) => ({ ...s, custom: s.custom.some((c) => c.id === t.id) ? s.custom.map((c) => (c.id === t.id ? t : c)) : [...s.custom, t] }));
    if (this.active().palette === 'custom' && this.active().customId === t.id) this.writeToDocument(this.active(), this.isDark(), t);
    return this.persist();
  }

  /** Deletes a custom theme; if it was in use, its base theme takes over. */
  deleteCustom(id: string): Promise<void> {
    const removed = this.state().custom.find((c) => c.id === id);
    this.state.update((s) => {
      const custom = s.custom.filter((c) => c.id !== id);
      const active = s.active.palette === 'custom' && s.active.customId === id ? { mode: s.active.mode, palette: removed?.base ?? DEFAULT_THEME.palette, customId: null } : s.active;
      return { ...s, custom, active };
    });
    return this.persist();
  }

  /** The base theme's colours, as resolved from the CSS (used for defaults, resets and derived colours). */
  baseColors(palette: ThemePalette, dark: boolean): Partial<Record<ThemeColorKey, string>> & { chart: string[] } {
    const key = `${palette}:${dark}`;
    const cached = this.baseCache.get(key);
    if (cached) return cached;
    const out: Partial<Record<ThemeColorKey, string>> & { chart: string[] } = { chart: [] };
    const body = this.document.body;
    if (!body || typeof getComputedStyle === 'undefined') return out;
    const host = this.document.createElement('div');
    host.setAttribute('data-palette', palette);
    host.style.cssText = `position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;color-scheme:${dark ? 'dark' : 'light'}`;
    const probe = this.document.createElement('span');
    host.appendChild(probe);
    body.appendChild(host);
    const read = (token: string) => { probe.style.color = `var(${token})`; return toHex(getComputedStyle(probe).color) ?? undefined; };
    for (const f of COLOR_FIELDS) out[f.key] = read(f.token);
    for (let i = 1; i <= CHART_SLOTS; i++) out.chart.push(read(`--rd-chart-${i}`) ?? '#888888');
    host.remove();
    if (out.primary) this.baseCache.set(key, out);
    return out;
  }

  /** CSS variables of a custom theme (for <html>, or for a preview element). */
  varsFor(theme: CustomTheme, dark: boolean): Record<string, string> {
    return customThemeVars(theme, this.baseColors(theme.base, dark));
  }

  private async loadForUser(user: string): Promise<void> {
    this.loadedFor = user;
    try {
      const res = await firstValueFrom(this.http.get<ApiResponse<ThemePreferences>>('/api/preferences/theme'));
      if (this.auth.user()?.userName !== user) return;
      const p = res.data;
      const custom = p?.saved ? p.custom ?? [] : [];
      this.state.set({ active: p?.saved ? normalizeTheme(p.active, custom) : DEFAULT_THEME, custom, saved: !!p?.saved });
      this.writeCache();
    } catch {
      /* offline or server error: keep the theme already shown */
    }
  }

  private async persist(): Promise<void> {
    this.writeCache();
    if (!this.auth.user()) return;
    this.saving.set(true);
    try {
      const s = this.state();
      await firstValueFrom(this.http.put<ApiResponse<ThemePreferences>>('/api/preferences/theme', { active: this.active(), custom: s.custom }));
      this.state.update((x) => ({ ...x, saved: true }));
    } finally {
      this.saving.set(false);
    }
  }

  private initialState(): ThemePreferences {
    try {
      const raw = localStorage.getItem(THEME_CACHE_KEY);
      if (raw) {
        const c = JSON.parse(raw) as Partial<ThemeCache>;
        const custom = Array.isArray(c.custom) ? c.custom : [];
        return { active: normalizeTheme(c.active, custom), custom };
      }
    } catch { /* ignore unreadable cache */ }
    // Earlier versions kept the theme with the other display preferences.
    const p = this.prefs.prefs() as unknown as Record<string, unknown>;
    return { active: normalizeTheme({ mode: p['theme'], palette: p['palette'] }), custom: [] };
  }

  private writeCache(): void {
    const active = this.active();
    const custom = this.activeCustom();
    const cache: ThemeCache = {
      active, custom: custom ? [custom] : [],
      base: custom?.base ?? (active.palette as ThemePalette), dark: this.isDark(),
      vars: custom ? this.varsFor(custom, this.isDark()) : {}, animation: this.animation(),
    };
    try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(cache)); } catch { /* storage unavailable */ }
  }

  private writeToDocument(t: ThemeSelection, dark: boolean, custom: CustomTheme | null): void {
    const root = this.document.documentElement;
    root.classList.toggle('dark-theme', dark);
    root.setAttribute('data-palette', custom?.base ?? (t.palette === 'custom' ? DEFAULT_THEME.palette : t.palette));
    root.setAttribute('data-bg-anim', custom?.animation ?? 'aurora');
    for (const name of this.appliedVars) root.style.removeProperty(name);
    this.appliedVars = [];
    if (custom) {
      const vars = this.varsFor(custom, dark);
      for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
      this.appliedVars = Object.keys(vars);
    }
    this.version.update((v) => v + 1);
  }
}
