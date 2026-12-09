import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../core/auth.service';
import { NotifyService } from '../core/services';
import { DEFAULT_THEME, ThemeService } from '../core/theme.service';
import { ThemeSettingsComponent } from './theme-settings.component';

const html = () => document.documentElement;

describe('ThemeSettingsComponent', () => {
  let notify: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let confirm: ReturnType<typeof vi.fn>;

  async function setup() {
    localStorage.clear();
    html().classList.remove('dark-theme');
    html().removeAttribute('data-palette');
    html().removeAttribute('style');
    notify = { success: vi.fn(), error: vi.fn() };
    confirm = vi.fn(() => ({ afterClosed: () => of(true) }));
    await TestBed.configureTestingModule({
      imports: [ThemeSettingsComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: signal(null) } }, // signed out: nothing is sent to the server
        { provide: NotifyService, useValue: notify },
        { provide: MatDialog, useValue: { open: confirm } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ThemeSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    return { fixture, settle, el: fixture.nativeElement as HTMLElement, theme: TestBed.inject(ThemeService) };
  }
  const click = (el: HTMLElement, selector: string) => (el.querySelector(selector) as HTMLElement).click();
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
  const type = (input: HTMLInputElement, value: string, event = 'input') => { input.value = value; input.dispatchEvent(new Event(event)); };

  beforeEach(() => TestBed.resetTestingModule());

  it('selecting a theme only updates the preview; Apply changes the whole app', async () => {
    const { settle, el, theme } = await setup();
    expect(el.querySelector('[data-testid="active-theme"]')?.textContent).toContain('AI Aurora · System default');
    expect(button(el, 'Apply theme').disabled).toBe(true);

    click(el, '[data-palette-option="ocean"] input');
    click(el, '[data-mode="dark"] input');
    await settle();

    const preview = el.querySelector('[data-testid="theme-preview"]') as HTMLElement;
    expect(preview.getAttribute('data-palette')).toBe('ocean');
    expect(preview.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(theme.active()).toEqual(DEFAULT_THEME); // nothing applied yet
    expect(html().getAttribute('data-palette')).toBe('aurora');
    expect(el.textContent).toContain('Preview only');

    button(el, 'Apply theme').click();
    await settle();
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'ocean', customId: null });
    expect(html().getAttribute('data-palette')).toBe('ocean');
    expect(html().classList.contains('dark-theme')).toBe(true);
    expect(notify.success).toHaveBeenCalledWith('Theme applied: Ocean Flow · Dark.');
    expect(el.querySelector('[data-testid="active-theme"]')?.textContent).toContain('Ocean Flow · Dark');
    expect(el.querySelector('[data-palette-option="ocean"] .tag')?.textContent).toContain('Active');
    expect(el.querySelector('[data-mode="dark"] .tag')?.textContent).toContain('Active');
    expect(button(el, 'Apply theme').disabled).toBe(true);
  });

  it('Reset to default applies AI Aurora · System default', async () => {
    const { settle, el, theme } = await setup();
    await theme.apply({ mode: 'light', palette: 'neural' });
    await settle();
    expect(button(el, 'Reset to default').disabled).toBe(false);

    button(el, 'Reset to default').click();
    await settle();
    expect(theme.active()).toEqual(DEFAULT_THEME);
    expect(html().getAttribute('data-palette')).toBe('aurora');
    expect((el.querySelector('[data-palette-option="aurora"] input') as HTMLInputElement).checked).toBe(true);
    expect(button(el, 'Reset to default').disabled).toBe(true);
  });

  it('themes designed for one appearance switch to it, and the user can still change it', async () => {
    const { settle, el, theme } = await setup();
    click(el, '[data-palette-option="midnight"] input');
    await settle();
    const preview = el.querySelector('[data-testid="theme-preview"]') as HTMLElement;
    expect(preview.getAttribute('data-palette')).toBe('midnight');
    expect(preview.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(el.querySelector('[data-palette-option="midnight"]')?.textContent).toContain('Dark by design');

    click(el, '[data-palette-option="modern"] input');
    await settle();
    expect(preview.style.getPropertyValue('color-scheme')).toBe('light');

    click(el, '[data-mode="dark"] input'); // override
    await settle();
    button(el, 'Apply theme').click();
    await settle();
    expect(theme.active()).toEqual({ mode: 'dark', palette: 'modern', customId: null });

    click(el, '[data-palette-option="ocean"] input'); // a theme without a preferred appearance keeps the user's choice
    await settle();
    expect(preview.style.getPropertyValue('color-scheme')).toBe('dark');
  });

  it('creates a custom theme with a live preview, saves and applies it, duplicates and deletes it', async () => {
    const { settle, el, theme } = await setup();
    click(el, '[data-testid="create-theme"]');
    await settle();
    expect(el.querySelector('[data-testid="theme-editor"]')).toBeTruthy();
    expect(button(el, 'Save theme').disabled).toBe(true); // a name is required

    type(el.querySelector('[data-testid="theme-name"]') as HTMLInputElement, 'My brand');
    type(el.querySelector('[data-color="primary"] input[type="color"]') as HTMLInputElement, '#aa3355');
    await settle();
    // The preview shows the unsaved draft; the app does not change yet.
    const preview = el.querySelector('[data-testid="theme-preview"]') as HTMLElement;
    expect(preview.style.getPropertyValue('--rd-primary')).toBe('#aa3355');
    expect(html().style.getPropertyValue('--rd-primary')).toBe('');
    expect(el.textContent).toContain('unsaved changes');

    // Reset one colour, set it again, then save & apply.
    click(el, '[data-color="primary"] .reset');
    await settle();
    expect(preview.style.getPropertyValue('--rd-primary')).toBe('');
    type(el.querySelector('[data-color="primary"] input[type="color"]') as HTMLInputElement, '#aa3355');
    await settle();
    button(el, 'Save & apply').click();
    await settle();
    expect(theme.customThemes().map((t) => t.name)).toEqual(['My brand']);
    expect(theme.active().palette).toBe('custom');
    expect(html().style.getPropertyValue('--rd-primary')).toBe('#aa3355');
    expect(el.querySelector('[data-custom-option] .tag')?.textContent).toContain('Active');

    (el.querySelector('[data-custom-option] button[aria-label^="Duplicate"]') as HTMLButtonElement).click();
    await settle();
    expect(theme.customThemes().map((t) => t.name)).toEqual(['My brand', 'My brand copy']);

    (el.querySelectorAll('[data-custom-option] button[aria-label^="Delete"]')[0] as HTMLButtonElement).click();
    await settle();
    expect(confirm).toHaveBeenCalled();
    expect(theme.customThemes().map((t) => t.name)).toEqual(['My brand copy']);
    expect(theme.active().palette).not.toBe('custom'); // the deleted theme was in use: its base theme takes over
  }, 30000);
});
