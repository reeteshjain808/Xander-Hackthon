import { AfterViewInit, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

export interface LoginSlide {
  id: string;
  eyebrow: string;
  icon: string;
  lead: string;
  accent: string;
  description: string;
}

/** The five sign-in slides, in display order. Figures shown in the slide visuals are illustrative samples. */
export const LOGIN_SLIDES: LoginSlide[] = [
  { id: 'intelligence', eyebrow: 'AI-Powered Insurance Intelligence', icon: 'auto_awesome', lead: 'Smarter Insurance.', accent: 'Powered by AI.',
    description: 'Transform complex insurance data into intelligent insights and make better business decisions.' },
  { id: 'compliance', eyebrow: 'Intelligent Compliance Monitoring', icon: 'verified', lead: 'Stay Ahead of Every', accent: 'Compliance Risk.',
    description: 'Monitor insurance compliance, identify deficiencies, and track vendor requirements intelligently.' },
  { id: 'analytics', eyebrow: 'Advanced Insurance Analytics', icon: 'monitoring', lead: 'Turn Complex Data', accent: 'into Clear Insights.',
    description: 'Discover meaningful trends through interactive charts and advanced insurance analytics.' },
  { id: 'risk', eyebrow: 'AI-Powered Risk Detection', icon: 'radar', lead: 'Identify Risks Before', accent: 'They Become Problems.',
    description: 'Discover unusual patterns, analyze insurance defaults, and make informed decisions with AI.' },
  { id: 'platform', eyebrow: 'One Platform. Complete Insurance Visibility.', icon: 'hub', lead: 'Everything You Need.', accent: 'All in One Place.',
    description: 'Manage insurance defaults, active accounts, compliance, and waived deficiencies from one intelligent platform.' },
];

/** Time each slide is shown while rotating. */
export const SLIDE_INTERVAL_MS = 5000;
/** Key figures count up from zero over this time, starting shortly after their slide becomes active. */
export const COUNT_UP_MS = 1400;
export const COUNT_UP_DELAY_MS = 300;

const INSIGHTS = [
  { icon: 'insights', text: 'Compliance trends are ready for analysis.' },
  { icon: 'summarize', text: 'Your insurance reports are available.' },
  { icon: 'event_upcoming', text: 'Certificates nearing expiry are flagged automatically.' },
];

/* ---- slide visual geometry: every scene is drawn in a 640 × 400 design box ---- */
type Pt = readonly [number, number];
/** A gently curved link from a to b (quadratic curve bowed sideways). */
const curve = ([x1, y1]: Pt, [x2, y2]: Pt, bend = 0.12) =>
  `M${x1} ${y1} Q${((x1 + x2) / 2 - (y2 - y1) * bend).toFixed(1)} ${((y1 + y2) / 2 + (x2 - x1) * bend).toFixed(1)} ${x2} ${y2}`;
const line = ([x1, y1]: Pt, [x2, y2]: Pt) => `M${x1} ${y1} L${x2} ${y2}`;

// Slide 1: a network whose outer nodes feed the AI core.
const AI_CORE: Pt = [320, 196];
const AI_NODES: Pt[] = [[40, 74], [150, 30], [236, 104], [408, 52], [528, 22], [610, 118], [30, 238], [112, 338], [232, 376], [420, 370], [540, 300], [612, 222]];
const AI_CHAINS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 11], [11, 10], [10, 9], [9, 8], [8, 7], [7, 6], [6, 0], [0, 2], [3, 5], [7, 9]];
const AI_INTO_CORE = [0, 2, 3, 5, 6, 8, 9, 11];
const AI_PULSES = [0, 3, 5, 6, 8, 11];

// Slide 4: a layered neural network (input → two hidden layers → risk output).
const NN_X = [40, 150, 262, 372];
const NN_LAYERS = [[64, 148, 232, 316], [36, 113, 190, 267, 344], [76, 156, 236, 316], [190]];
const NN_ANOMALY: Pt = [150, 190];
/** Pulse routes: node index in input, hidden 1 and hidden 2 layers, ending at the output node. */
const NN_ROUTES = [[0, 1, 0], [1, 2, 1], [2, 2, 2], [3, 4, 3], [0, 0, 1], [3, 3, 2], [1, 2, 3], [2, 1, 0]];
const nnPoint = (l: number, k: number): Pt => [NN_X[l], NN_LAYERS[l][k]];

// Slide 5: links from the hub to the inner edge of each report card.
const HUB_LINKS = ['M320 200 C270 200 268 54 232 54', 'M320 200 C370 200 372 54 408 54', 'M320 200 C270 200 268 346 232 346', 'M320 200 C370 200 372 346 408 346'];

/** Sets the scene unit (--u: one design px) and the compact / short classes that drop secondary pieces in small spaces. */
export function fitScene(visual: HTMLElement, width: number, height: number): void {
  if (!width || !height) return;
  visual.style.setProperty('--u', (Math.min(width, height * 1.6) / 640).toFixed(4) + 'px');
  visual.classList.toggle('compact', width < 500);
  visual.classList.toggle('short', height < 300);
}

/**
 * Sign-in page carousel: five slides, each with its own animated background, heading, description and animated visual.
 * Rotates every 5 s; pauses while hovered, while a control has keyboard focus, while off screen or the tab is hidden,
 * and when the user presses Pause. Previous/Next buttons and dots (a tablist; arrow keys / Home / End) switch slides.
 * Colours blend each slide's own accent colours with the active theme's, so every slide keeps its identity in every theme.
 * Key figures count up each time their slide is shown. With reduced motion, rotation starts paused and animations are off.
 */
@Component({
  selector: 'app-login-carousel',
  imports: [MatIconModule],
  templateUrl: './login-carousel.component.html',
  styleUrls: ['./login-carousel.component.scss', './login-carousel-visuals.scss', './login-carousel-visuals-2.scss', './login-carousel-responsive.scss'],
  host: {
    '[class.paused]': '!running()',
    '[class.back]': 'direction() < 0',
    '(mouseenter)': 'hovered.set(true)',
    '(mouseleave)': 'hovered.set(false)',
    '(focusin)': 'onFocusIn($event)',
    '(focusout)': 'onFocusOut($event)',
  },
})
export class LoginCarouselComponent implements AfterViewInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly dots = viewChildren<ElementRef<HTMLButtonElement>>('dot');
  private readonly visuals = viewChildren<ElementRef<HTMLElement>>('visual');

  readonly slides = LOGIN_SLIDES;
  readonly interval = SLIDE_INTERVAL_MS;
  readonly reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  readonly index = signal(0);
  /** The slide that is fading out. */
  readonly previous = signal<number | null>(null);
  /** 1 when moving forwards (the new slide enters from the right), -1 when moving backwards. */
  readonly direction = signal<1 | -1>(1);
  readonly hovered = signal(false);
  readonly keyboardFocus = signal(false);
  readonly userPaused = signal(this.reducedMotion);
  readonly hidden = signal(false);
  readonly offscreen = signal(false);
  readonly running = computed(() => !this.hovered() && !this.keyboardFocus() && !this.userPaused() && !this.hidden() && !this.offscreen());
  /** Count-up progress (0 → 1, eased) of the active slide's key figures. */
  readonly countProgress = signal(1);

  readonly insightIndex = signal(0);
  readonly insight = computed(() => INSIGHTS[this.insightIndex() % INSIGHTS.length]);

  /* ---- visual data (figures are illustrative samples) ---- */
  /** Background particles: [left %, top %, delay s]. */
  readonly particles = [[8, 82, 0], [22, 44, 3.1], [36, 70, 5.2], [48, 24, 1.4], [62, 86, 4.4], [74, 52, 2.3], [86, 30, 5.9]];
  readonly aiNodes = AI_NODES;
  readonly aiWires = [...AI_CHAINS.map(([a, b]) => line(AI_NODES[a], AI_NODES[b])), ...AI_INTO_CORE.map((n) => curve(AI_NODES[n], AI_CORE))].join(' ');
  readonly aiPulses = AI_PULSES.map((n) => curve(AI_NODES[n], AI_CORE));
  readonly vizBars = Array.from({ length: 24 }, (_, k) => k);
  readonly eq = [0.5, 0.8, 0.35, 0.95, 0.6, 0.75, 0.4, 0.9, 0.55, 0.7];
  readonly checks = ['General liability', 'Auto liability', "Workers' comp"];
  readonly rings = [{ label: 'Vendors', value: 80 }, { label: 'Certificates', value: 92 }, { label: 'Requirements', value: 86 }];
  readonly tokens = [0, 1, 2, 3];
  /** Data streams: [top %, delay s, duration s]. */
  readonly streams = [[6, 0, 3.2], [22, 1.1, 2.6], [41, 0.4, 3.8], [58, 2.0, 2.9], [76, 0.9, 3.4], [93, 1.6, 2.4]];
  readonly analyticsBars = [38, 52, 44, 63, 58, 71, 66, 79, 74, 86, 81, 92];
  readonly ticker = [
    { k: 'General liability', v: '+4.2%', up: true }, { k: 'Auto', v: '−1.3%', up: false }, { k: "Workers' comp", v: '+0.8%', up: true },
    { k: 'Umbrella', v: '+2.6%', up: true }, { k: 'Property', v: '−0.4%', up: false }, { k: 'Certificates received', v: '+31', up: true },
  ];
  readonly nnNodes: Pt[] = NN_LAYERS.slice(0, 3).flatMap((ys, l) => ys.map((y) => [NN_X[l], y] as Pt)).filter(([x, y]) => x !== NN_ANOMALY[0] || y !== NN_ANOMALY[1]);
  readonly nnAnomaly = NN_ANOMALY;
  readonly nnWires = [
    ...[0, 1, 2].flatMap((l) => NN_LAYERS[l].flatMap((_, a) => NN_LAYERS[l + 1].map((__, b) => line(nnPoint(l, a), nnPoint(l + 1, b))))),
    line(nnPoint(3, 0), [408, 252]),
  ].join(' ');
  readonly nnPulses = NN_ROUTES.map(([a, b, c]) => `M${nnPoint(0, a).join(' ')} L${nnPoint(1, b).join(' ')} L${nnPoint(2, c).join(' ')} L${nnPoint(3, 0).join(' ')}`);
  readonly riskBars = [{ k: 'Low', v: 62, tone: 'good' }, { k: 'Medium', v: 26, tone: 'warn' }, { k: 'High', v: 12, tone: 'bad' }];
  readonly hubLinks = HUB_LINKS;
  readonly reports = [
    { name: 'Insurance Default', icon: 'report', metric: 'records in default', value: 141, decimals: 0, suffix: '', label: '141', tone: 'bad', spark: 'M0 24 L15 20 L30 23 L46 14 L61 17 L76 9 L91 12 L106 5 L124 7' },
    { name: 'Active Accounts', icon: 'how_to_reg', metric: 'active accounts', value: 368, decimals: 0, suffix: '', label: '368', tone: 'info', spark: 'M0 27 L15 23 L30 24 L46 18 L61 14 L76 16 L91 9 L106 7 L124 3' },
    { name: 'Compliance', icon: 'verified', metric: 'vendors compliant', value: 79.6, decimals: 1, suffix: '%', label: '79.6%', tone: 'good', spark: 'M0 23 L15 20 L30 21 L46 16 L61 17 L76 11 L91 10 L106 7 L124 5' },
    { name: 'Waived Deficiencies', icon: 'verified_user', metric: 'waivers on file', value: 89, decimals: 0, suffix: '', label: '89', tone: 'warn', spark: 'M0 15 L15 19 L30 13 L46 17 L61 11 L76 14 L91 9 L106 12 L124 10' },
  ];

  private timer: ReturnType<typeof setTimeout> | undefined;
  private remaining = SLIDE_INTERVAL_MS;
  private startedAt = 0;
  private frame: { id: number; raf: boolean } | undefined;

  constructor() {
    effect(() => {
      const run = this.running();
      untracked(() => (run ? this.startTimer() : this.stopTimer()));
    });
    // Restart the count-up each time a slide becomes active.
    effect(() => {
      this.index();
      untracked(() => this.startCount());
    });
    if (typeof document !== 'undefined') {
      const onVisibility = () => this.hidden.set(document.hidden);
      document.addEventListener('visibilitychange', onVisibility);
      this.destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));
    }
    this.destroyRef.onDestroy(() => { this.stopTimer(); this.cancelFrame(); });
  }

  ngAfterViewInit(): void {
    // Pause while the carousel is not shown (e.g. the narrow layout hides it).
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver(([e]) => this.offscreen.set(!e.isIntersecting));
      io.observe(this.stage().nativeElement);
      this.destroyRef.onDestroy(() => io.disconnect());
    }
    // Scale each slide's 640 × 400 scene to the space left under its copy (computed here rather than with container
    // queries, which made every layout inside the scene restyle the whole subtree).
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => { for (const e of entries) fitScene(e.target as HTMLElement, e.contentRect.width, e.contentRect.height); });
      for (const v of this.visuals()) ro.observe(v.nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
    }
  }

  /** Shows a slide. A manual change restarts the 5-second count. */
  goTo(i: number, dir?: 1 | -1): void {
    const n = this.slides.length;
    const target = ((i % n) + n) % n;
    const current = this.index();
    if (target === current) return;
    this.direction.set(dir ?? (target > current ? 1 : -1));
    this.previous.set(current);
    this.index.set(target);
    if (target === 0) this.insightIndex.update((v) => v + 1);
    this.stopTimer();
    this.remaining = SLIDE_INTERVAL_MS;
    if (this.running()) this.startTimer();
  }

  next(): void { this.goTo(this.index() + 1, 1); }
  prev(): void { this.goTo(this.index() - 1, -1); }

  togglePlay(): void {
    this.userPaused.update((p) => !p);
  }

  /** A key figure of slide `slide`: counts up while that slide is active, otherwise shows the final value. */
  count(slide: number, value: number, decimals = 0): string {
    const p = slide === this.index() ? this.countProgress() : 1;
    return (value * p).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  onDotKey(event: KeyboardEvent): void {
    const keys: Record<string, () => [number, 1 | -1]> = {
      ArrowRight: () => [this.index() + 1, 1], ArrowDown: () => [this.index() + 1, 1],
      ArrowLeft: () => [this.index() - 1, -1], ArrowUp: () => [this.index() - 1, -1],
      Home: () => [0, -1], End: () => [this.slides.length - 1, 1],
    };
    const to = keys[event.key];
    if (!to) return;
    event.preventDefault();
    this.goTo(...to());
    this.dots()[this.index()]?.nativeElement.focus();
  }

  /** Keyboard focus on a control pauses rotation (a mouse click does not, so rotation resumes when the pointer leaves). */
  onFocusIn(event: FocusEvent): void {
    const t = event.target as HTMLElement | null;
    let visible = false;
    try { visible = !!t?.matches(':focus-visible'); } catch { visible = false; }
    this.keyboardFocus.set(visible);
  }

  onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !this.host.nativeElement.contains(next)) this.keyboardFocus.set(false);
  }

  private startTimer(): void {
    if (this.timer !== undefined) return;
    this.startedAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.remaining = SLIDE_INTERVAL_MS;
      this.next();
      if (this.running() && this.timer === undefined) this.startTimer();
    }, this.remaining);
  }

  private stopTimer(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.remaining = Math.max(250, this.remaining - (Date.now() - this.startedAt));
  }

  /** Counts the active slide's figures up from zero (ease-out). With reduced motion the final values show at once. */
  private startCount(): void {
    this.cancelFrame();
    if (this.reducedMotion) { this.countProgress.set(1); return; }
    this.countProgress.set(0);
    const start = Date.now() + COUNT_UP_DELAY_MS;
    const step = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / COUNT_UP_MS));
      this.countProgress.set(1 - Math.pow(1 - t, 3));
      if (t < 1) this.requestFrame(step); else this.frame = undefined;
    };
    this.requestFrame(step);
  }

  private requestFrame(cb: () => void): void {
    this.frame = typeof requestAnimationFrame === 'function'
      ? { id: requestAnimationFrame(cb), raf: true }
      : { id: setTimeout(cb, 16) as unknown as number, raf: false };
  }

  private cancelFrame(): void {
    if (!this.frame) return;
    if (this.frame.raf) cancelAnimationFrame(this.frame.id); else clearTimeout(this.frame.id);
    this.frame = undefined;
  }
}
