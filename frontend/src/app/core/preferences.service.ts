import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemePalette = 'aurora' | 'midnight' | 'ocean' | 'neural' | 'modern' | 'emerald';
export type DateFormat = 'MM/dd/yyyy' | 'yyyy-MM-dd' | 'dd MMM yyyy';

export interface UserPreferences {
  /** Light/dark mode of the theme. Applied through ThemeService. */
  theme: ThemeMode;
  /** Colour palette of the theme. Applied through ThemeService. */
  palette: ThemePalette;
  density: 'comfortable' | 'compact';
  defaultPageSize: number;
  dateFormat: DateFormat;
  autoInsights: boolean;
  voiceLanguage: string;
  showRecommendations: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  palette: 'aurora',
  density: 'comfortable',
  defaultPageSize: 25,
  dateFormat: 'MM/dd/yyyy',
  autoInsights: true,
  voiceLanguage: 'en-US',
  showRecommendations: true,
};

const STORAGE_KEY = 'rd.preferences';

/**
 * Per-viewer UI preferences stored in the browser (theme, density, formats). Report column layouts are stored server-side.
 * Theme handling (dark mode, palette, OS preference) lives in ThemeService.
 */
@Injectable({ providedIn: 'root' })
export class PreferencesService {
  private readonly document = inject(DOCUMENT);

  readonly prefs = signal<UserPreferences>(this.load());

  constructor() {
    effect(() => this.document.documentElement.classList.toggle('density-compact', this.prefs().density === 'compact'));
  }

  update(patch: Partial<UserPreferences>): void {
    this.prefs.update((p) => ({ ...p, ...patch }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs()));
    } catch {
      /* storage unavailable (private mode) — preferences stay in memory */
    }
  }

  reset(): void {
    this.update({ ...DEFAULT_PREFERENCES });
  }

  private load(): UserPreferences {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) } : { ...DEFAULT_PREFERENCES };
    } catch {
      return { ...DEFAULT_PREFERENCES };
    }
  }
}
