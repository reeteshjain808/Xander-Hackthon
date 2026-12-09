import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { COUNT_UP_DELAY_MS, COUNT_UP_MS, LOGIN_SLIDES, LoginCarouselComponent, SLIDE_INTERVAL_MS } from './login-carousel.component';

describe('LoginCarouselComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
  });
  afterEach(() => {
    // Tear down while timers are still fake and flush what Angular scheduled, so no fake-timer callback is left pending
    // for the specs that run after this one in the same worker.
    TestBed.resetTestingModule();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  async function setup() {
    await TestBed.configureTestingModule({ imports: [LoginCarouselComponent] }).compileComponents();
    const fixture = TestBed.createComponent(LoginCarouselComponent);
    fixture.detectChanges();
    TestBed.tick();
    const el = fixture.nativeElement as HTMLElement;
    const active = () => el.querySelector('.slide.active') as HTMLElement;
    const advance = (ms: number) => { vi.advanceTimersByTime(ms); fixture.detectChanges(); TestBed.tick(); };
    return { fixture, el, c: fixture.componentInstance, active, advance };
  }

  it('shows exactly five slides, each with its own heading, description and visual', async () => {
    const { el, active } = await setup();
    const slides = [...el.querySelectorAll('.slide')] as HTMLElement[];
    expect(slides.length).toBe(5);
    expect(el.querySelectorAll('.dot').length).toBe(5);
    expect(el.querySelectorAll('.bg').length).toBe(5);
    expect(new Set(slides.map((s) => s.querySelector('h1')?.textContent)).size).toBe(5);
    expect(new Set(slides.map((s) => s.querySelector('.copy p')?.textContent)).size).toBe(5);
    expect(new Set(slides.map((s) => s.querySelector('.visual')?.firstElementChild?.className)).size).toBe(5);
    expect(active().querySelector('h1')?.textContent).toContain('Smarter Insurance.');
    expect(active().querySelector('h1')?.textContent).toContain('Powered by AI.');
    // Only the shown slide is reachable by assistive technology.
    expect(slides.filter((s) => s.getAttribute('aria-hidden') === 'false').length).toBe(1);
  });

  it('rotates every 5 seconds in order and wraps around', async () => {
    const { c, advance } = await setup();
    const seen = [c.index()];
    for (let i = 0; i < 5; i++) { advance(SLIDE_INTERVAL_MS); seen.push(c.index()); }
    expect(seen).toEqual([0, 1, 2, 3, 4, 0]);
    advance(SLIDE_INTERVAL_MS - 100);
    expect(c.index()).toBe(0); // not before 5 s
  });

  it('dots switch slides and restart the 5-second count', async () => {
    const { el, c, active, advance } = await setup();
    advance(3000);
    (el.querySelectorAll('.dot')[3] as HTMLButtonElement).click();
    advance(0);
    expect(c.index()).toBe(3);
    expect(active().getAttribute('data-slide')).toBe(LOGIN_SLIDES[3].id);
    expect(el.querySelectorAll('.dot')[3].getAttribute('aria-selected')).toBe('true');
    advance(SLIDE_INTERVAL_MS - 100);
    expect(c.index()).toBe(3);
    advance(100);
    expect(c.index()).toBe(4);
  });

  it('pauses while hovered and resumes where it left off', async () => {
    const { el, c, advance } = await setup();
    advance(2000);
    el.dispatchEvent(new MouseEvent('mouseenter'));
    advance(0);
    expect(el.classList.contains('paused')).toBe(true);
    advance(20000);
    expect(c.index()).toBe(0);
    el.dispatchEvent(new MouseEvent('mouseleave'));
    advance(0);
    advance(2900);
    expect(c.index()).toBe(0);
    advance(200); // 2000 + 3100 ≥ 5000
    expect(c.index()).toBe(1);
  });

  it('the pause button stops and restarts rotation', async () => {
    const { el, c, advance } = await setup();
    const play = el.querySelector('.play') as HTMLButtonElement;
    play.click();
    advance(0);
    expect(play.getAttribute('aria-label')).toBe('Play slides');
    advance(15000);
    expect(c.index()).toBe(0);
    play.click();
    advance(0);
    advance(SLIDE_INTERVAL_MS);
    expect(c.index()).toBe(1);
  });

  it('arrow keys, Home and End move between slides', async () => {
    const { el, c, advance } = await setup();
    const list = el.querySelector('[role="tablist"]') as HTMLElement;
    const key = (k: string) => { list.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); advance(0); };
    key('ArrowRight'); expect(c.index()).toBe(1);
    key('ArrowLeft'); key('ArrowLeft'); expect(c.index()).toBe(4);
    key('Home'); expect(c.index()).toBe(0);
    key('End'); expect(c.index()).toBe(4);
  });

  it('Previous and Next buttons move one slide, wrap around and restart the 5-second count', async () => {
    const { el, c, advance } = await setup();
    const prev = el.querySelector('button[aria-label="Previous slide"]') as HTMLButtonElement;
    const next = el.querySelector('button[aria-label="Next slide"]') as HTMLButtonElement;
    expect(prev).toBeTruthy();
    expect(next).toBeTruthy();
    prev.click(); advance(0);
    expect(c.index()).toBe(4); // wraps from the first slide to the last
    expect(el.classList.contains('back')).toBe(true); // the new slide enters from the left
    next.click(); advance(0);
    expect(c.index()).toBe(0); // wraps from the last slide to the first
    expect(el.classList.contains('back')).toBe(false);
    advance(3000);
    next.click(); advance(0);
    expect(c.index()).toBe(1);
    advance(SLIDE_INTERVAL_MS - 100);
    expect(c.index()).toBe(1);
    advance(100);
    expect(c.index()).toBe(2);
  });

  it('counts the report figures up when the platform slide is shown and restarts each time', async () => {
    const { el, c, advance } = await setup();
    const values = () => [...el.querySelectorAll('[data-slide="platform"] .rv')].map((v) => v.textContent?.trim());
    const final = ['141', '368', '79.6%', '89'];
    expect(values()).toEqual(final); // an inactive slide shows its final figures
    c.goTo(4); advance(0);
    expect(values()).toEqual(['0', '0', '0.0%', '0']);
    advance(COUNT_UP_DELAY_MS + COUNT_UP_MS / 3);
    const mid = values().map((v) => parseFloat(v!));
    expect(mid.every((v, k) => v > 0 && v < parseFloat(final[k]))).toBe(true);
    advance(COUNT_UP_MS);
    expect(values()).toEqual(final);
    // Leave and come back: the count starts again from zero.
    c.goTo(1); advance(0);
    expect(values()).toEqual(final);
    c.goTo(4); advance(0);
    expect(values()).toEqual(['0', '0', '0.0%', '0']);
    advance(COUNT_UP_DELAY_MS + COUNT_UP_MS + 50);
    expect(values()).toEqual(final);
  });

  it('every slide visual carries a sample-data tag', async () => {
    const { el } = await setup();
    const slides = [...el.querySelectorAll('.slide')];
    expect(slides.every((s) => /sample/i.test(s.querySelector('.visual .sample')?.textContent ?? ''))).toBe(true);
  });

  it('stops its timer when destroyed', async () => {
    const { fixture, c, advance } = await setup();
    c.goTo(4); advance(0); // a count-up is in progress as well
    expect(vi.getTimerCount()).toBeGreaterThan(1);
    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
