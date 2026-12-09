import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { AiSuggestions } from '../core/models';
import { AiSearchComponent } from './ai-search.component';

const suggestions: AiSuggestions = {
  predefined: [
    { reportId: 'compliance', reportName: 'Compliance Report', icon: 'verified', suggestions: [{ text: 'Show compliant and non-compliant vendors', reportId: 'compliance', kind: 'predefined' }] },
    { reportId: 'insurance-default', reportName: 'Insurance Default Report', icon: 'report', suggestions: [{ text: 'Show all insurance default records', reportId: 'insurance-default', kind: 'predefined' }] },
  ],
  data: [{ text: 'Find non-compliant vendors in Construction Services', reportId: 'compliance', kind: 'data', reason: 'Lowest compliance rate (61%)' }],
  recent: [{ text: 'Show all active accounts', reportId: 'active-accounts', kind: 'recent' }],
};

describe('AiSearchComponent', () => {
  let api: { aiSuggestions: ReturnType<typeof vi.fn> };

  async function setup() {
    api = { aiSuggestions: vi.fn(() => of(suggestions)) };
    await TestBed.configureTestingModule({ imports: [AiSearchComponent], providers: [provideRouter([]), { provide: ApiService, useValue: api }] }).compileComponents();
    const fixture = TestBed.createComponent(AiSearchComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    return { fixture, settle, el: fixture.nativeElement as HTMLElement, router: TestBed.inject(Router) };
  }
  const input = (el: HTMLElement) => el.querySelector('[data-testid="ai-search-input"]') as HTMLInputElement;
  const openSuggestions = async (el: HTMLElement, settle: () => Promise<void>) => {
    (el.querySelector('[data-testid="ai-search-open"]') as HTMLButtonElement).click();
    await settle();
  };

  beforeEach(() => TestBed.resetTestingModule());

  it('keeps suggestions wrapped until opened', async () => {
    const { el, settle } = await setup();
    expect(el.querySelector('[data-testid="ai-search-suggestions"]')).toBeNull();
    expect(el.querySelector('[data-testid="ai-search-open"]')?.textContent).toContain('Open suggestions');
    await openSuggestions(el, settle);
    expect(el.querySelector('[data-testid="ai-search-suggestions"]')).toBeTruthy();
  });

  it('shows suggested, data and recent questions, clearly labelled', async () => {
    const { el, settle } = await setup();
    await openSuggestions(el, settle);
    expect(el.querySelectorAll('[data-kind="predefined"]').length).toBe(2);
    expect(el.querySelector('[data-kind="data"]')?.textContent).toContain('Construction Services');
    expect(el.querySelector('[data-kind="recent"]')?.textContent).toContain('Show all active accounts');
    expect(el.textContent).toContain('From your data');
    expect(el.textContent).toContain('Suggested');
  });

  it('opens Ask AI for a suggestion and for a typed question', async () => {
    const { el, settle, router } = await setup();
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    await openSuggestions(el, settle);
    (el.querySelector('[data-kind="predefined"]') as HTMLButtonElement).click();
    await settle();
    expect(input(el).value).toBe('Show compliant and non-compliant vendors');
    expect(nav).toHaveBeenCalledWith(['/assistant'], { queryParams: { q: 'Show compliant and non-compliant vendors' } });

    nav.mockClear();
    input(el).value = 'Show all waived deficiencies';
    input(el).dispatchEvent(new Event('input'));
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(nav).toHaveBeenCalledWith(['/assistant'], { queryParams: { q: 'Show all waived deficiencies' } });
  });

  it('report tabs load that report’s suggestions', async () => {
    const { el, settle } = await setup();
    await openSuggestions(el, settle);
    ([...el.querySelectorAll('.tab')].find((t) => t.textContent?.includes('Compliance')) as HTMLButtonElement).click();
    await settle();
    expect(api.aiSuggestions).toHaveBeenLastCalledWith('compliance');
  });

  it('does not ask from an empty box', async () => {
    const { el, settle, router } = await setup();
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(nav).not.toHaveBeenCalled();
  });
});
