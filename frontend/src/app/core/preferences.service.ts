import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark' | 'system';
export type DateFormat = 'MM/dd/yyyy' | 'yyyy-MM-dd' | 'dd MMM yyyy';

export interface UserPreferences {
  theme: ThemeMode;
  density: 'comfortable' | 'compact';
  defaultPageSize: number;
  dateFormat: DateFormat;
  autoInsights: boolean;
  voiceLanguage: string;
  showRecommendations: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  density: 'comfortable',
  defaultPageSize: 25,
  dateFormat: 'MM/dd/yyyy',
  autoInsights: true,
  voiceLanguage: 'en-US',
  showRecommendations: true,
};

const STORAGE_KEY = 'rd.preferences';

/** Per-viewer UI preferences stored in the browser (theme, density, formats). Report column layouts are stored server-side. */
@Injectable({ providedIn: 'root' })
export class PreferencesService {
  private readonly document = inject(DOCUMENT);
  private readonly media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly prefs = signal<UserPreferences>(this.load());
  readonly isDark = computed(() => {
    const t = this.prefs().theme;
    return t === 'dark' || (t === 'system' && this.systemDark());
  });

  constructor() {
    this.media?.addEventListener?.('change', (e) => this.systemDark.set(e.matches));
    effect(() => {
      const root = this.document.documentElement;
      root.classList.toggle('dark-theme', this.isDark());
      root.classList.toggle('density-compact', this.prefs().density === 'compact');
    });
  }

  update(patch: Partial<UserPreferences>): void {
    this.prefs.update((p) => ({ ...p, ...patch }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs()));
    } catch {
      /* storage unavailable (private mode) — preferences stay in memory */
    }
  }

  toggleTheme(): void {
    this.update({ theme: this.isDark() ? 'light' : 'dark' });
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
