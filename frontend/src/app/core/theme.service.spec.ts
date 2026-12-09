import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { CustomTheme } from './theme-custom';
import { DEFAULT_THEME, THEME_CACHE_KEY, THEME_PALETTES, ThemeService, normalizeTheme, themeLabel } from './theme.service';

const html = () => document.documentElement;
const cache = () => JSON.parse(localStorage.getItem(THEME_CACHE_KEY) ?? '{}');
const brand: CustomTheme = { id: 'brand-1', name: 'Brand', base: 'ocean', appearance: 'dark', colors: { primary: '#aa3355', card: '#101820' }, chart: ['#ff0000'], animation: 'calm', radius: 20 };

describe('ThemeService', () => {
  let user: ReturnType<typeof signal<{ userName: string } | null>>;
  let http: HttpTestingController;

  function setup() {
    user = signal<{ userName: string } | null>(null);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { user } }],
    });
    http = TestBed.inject(HttpTestingController);
    const theme = TestBed.inject(ThemeService);
    TestBed.tick();
    return theme;
  }
  /** Answers the theme PUT sent for a signed-in user and returns its body. */
  const flushSave = () => { const req = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/preferences/theme'); req.flush({ success: true, data: req.request.body }); return req.request.body; };
  const flushLoad = async (data: unknown) => { http.expectOne('/api/preferences/theme').flush({ success: true, data }); await Promise.resolve(); await Promise.resolve(); };

  beforeEach(() => {
    localStorage.clear();
    html().classList.remove('dark-theme');
    html().removeAttribute('data-palette');
    html().removeAttribute('style');
    TestBed.resetTestingModule();
  });
  afterEach(() => http?.verify());

  it('starts on the default theme (AI Aurora, System default) and writes it to <html>', () => {
    const theme = setup();
    expect(theme.active()).toEqual(DEFAULT_THEME);
    expect(theme.isDefault()).toBe(true);
    expect(html().getAttribute('data-palette')).toBe('aurora');
    expect(html().getAttribute('data-bg-anim')).toBe('aurora');
  });

  it('applies every preset and mode to <html> immediately and remembers the last one locally', async () => {
    const theme = setup();
    for (const p of THEME_PALETTES) {
      await theme.apply({ mode: 'dark', palette: p.id });
      expect(html().getAttribute('data-palette')).toBe(p.id);
      expect(html().classList.contains('dark-theme')).toBe(true);
      expect(cache().active).toMatchObject({ mode: 'dark', palette: p.id });
    }
    await theme.apply({ mode: 'light', palette: 'ocean' });
    expect(html().classList.contains('dark-theme')).toBe(false);
  });

  it('loads each signed-in user’s own theme and never shows one user’s theme to another', async () => {
    const theme = setup();
    user.set({ userName: 'demo.admin' });
    TestBed.tick();
    await flushLoad({ saved: true, active: { mode: 'dark', palette: 'custom', customId: 'brand-1' }, custom: [brand] });
    TestBed.tick();
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'custom', customId: 'brand-1' });
    expect(html().getAttribute('data-palette')).toBe('ocean');
    expect(html().style.getPropertyValue('--rd-primary')).toBe('#aa3355');
    expect(html().getAttribute('data-bg-anim')).toBe('calm');

    // Another user without saved settings gets the default theme, not the previous user's.
    user.set(null);
    TestBed.tick();
    user.set({ userName: 'demo.user' });
    TestBed.tick();
    await flushLoad({ saved: false, active: { mode: 'system', palette: 'aurora' }, custom: [] });
    TestBed.tick();
    expect(theme.active()).toEqual(DEFAULT_THEME);
    expect(theme.customThemes()).toEqual([]);
    expect(html().style.getPropertyValue('--rd-primary')).toBe('');
  });

  it('saves custom themes and the active theme to the server for the signed-in user', async () => {
    const theme = setup();
    user.set({ userName: 'demo.admin' });
    TestBed.tick();
    await flushLoad({ saved: false, active: DEFAULT_THEME, custom: [] });

    const saving = theme.saveCustom(brand);
    expect(flushSave()).toMatchObject({ custom: [expect.objectContaining({ id: 'brand-1', name: 'Brand' })] });
    await saving;
    const applying = theme.apply({ mode: 'dark', palette: 'custom', customId: 'brand-1' });
    expect(flushSave().active).toEqual({ mode: 'dark', palette: 'custom', customId: 'brand-1' });
    await applying;
    expect(html().style.getPropertyValue('--rd-chart-1')).toBe('#ff0000');
    expect(html().style.getPropertyValue('--rd-radius')).toBe('20px');
    expect(theme.label()).toBe('Brand · Dark');

    // A preset removes the custom colours; deleting the active custom theme falls back to its base theme.
    const preset = theme.apply({ mode: 'light', palette: 'emerald' });
    flushSave();
    await preset;
    expect(html().style.getPropertyValue('--rd-primary')).toBe('');
    const back = theme.apply({ mode: 'dark', palette: 'custom', customId: 'brand-1' });
    flushSave();
    await back;
    const del = theme.deleteCustom('brand-1');
    expect(flushSave()).toMatchObject({ custom: [], active: { mode: 'dark', palette: 'ocean' } });
    await del;
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'ocean', customId: null });
  });

  it('restores the last theme on the next start (refresh) before the server answers', () => {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ active: { mode: 'dark', palette: 'custom', customId: 'brand-1' }, custom: [brand] }));
    const theme = setup();
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'custom', customId: 'brand-1' });
    expect(html().getAttribute('data-palette')).toBe('ocean');
    expect(html().classList.contains('dark-theme')).toBe(true);
  });

  it('System default follows the operating system; the header switch keeps the theme', async () => {
    const theme = setup();
    await theme.apply({ mode: 'system', palette: 'neural' });
    theme.systemDark.set(true);
    TestBed.tick();
    expect(html().classList.contains('dark-theme')).toBe(true);
    theme.systemDark.set(false);
    TestBed.tick();
    expect(html().classList.contains('dark-theme')).toBe(false);
    await theme.toggleMode();
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'neural', customId: null });
    await theme.reset();
    expect(theme.active()).toEqual(DEFAULT_THEME);
  });

  it('maps earlier theme ids and ignores unknown or deleted themes', () => {
    expect(normalizeTheme({ mode: 'light', palette: 'violet' })).toEqual({ mode: 'light', palette: 'aurora', customId: null });
    expect(normalizeTheme({ mode: 'light', palette: 'sunset' }).palette).toBe('aurora');
    expect(normalizeTheme({ mode: 'neon', palette: 'plaid' })).toEqual(DEFAULT_THEME);
    expect(normalizeTheme({ mode: 'dark', palette: 'custom', customId: 'gone' })).toEqual({ mode: 'dark', palette: 'aurora', customId: null });
    expect(themeLabel({ mode: 'dark', palette: 'emerald' })).toBe('Emerald Intelligence · Dark');
  });
});
