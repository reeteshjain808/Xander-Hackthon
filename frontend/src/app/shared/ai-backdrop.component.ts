import { AfterViewInit, Component, DestroyRef, ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { BackgroundAnimation, ThemeService } from '../core/theme.service';

interface Node { x: number; y: number; vx: number; vy: number; r: number; phase: number; }
interface Signal { a: number; b: number; t: number; speed: number; }

/**
 * Animated, theme-coloured background: drifting gradient layers, an aurora ribbon, a moving perspective grid,
 * slowly turning outline shapes, a sliding light sweep and a canvas of floating, connected data points.
 * All colours come from the theme's --rd-bd-* variables, so it follows whichever theme applies where it sits
 * (the active theme, or a preview's own data-palette). It is decorative: hidden from assistive technology and
 * ignores pointer events.
 *
 * Performance: only transforms are animated in CSS; the canvas runs at ~30 fps, scales its particle count to the
 * area (fewer on small screens), and pauses when the tab is hidden or the backdrop is off screen.
 * Reduced motion: CSS animations stop and the canvas draws a single still frame.
 */
@Component({
  selector: 'app-ai-backdrop',
  template: `
    <div class="layer base"></div>
    <div class="blob b1"></div>
    <div class="blob b2"></div>
    <div class="blob b3"></div>
    @if (variant() === 'full') {
      <div class="ribbon"></div>
      <div class="floor"><div class="floor-grid"></div></div>
      <svg class="shapes" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
        <polygon class="sh s1" points="160,90 220,125 220,195 160,230 100,195 100,125" />
        <circle class="sh s2" cx="860" cy="170" r="64" />
        <circle class="sh s2b" cx="860" cy="170" r="38" />
        <polygon class="sh s3" points="830,760 900,880 760,880" />
        <rect class="sh s4" x="90" y="760" width="90" height="90" rx="10" />
        <polygon class="sh s5" points="520,40 548,56 548,88 520,104 492,88 492,56" />
      </svg>
      <canvas #net class="net"></canvas>
      <div class="sweep"></div>
    } @else {
      <svg class="dots" viewBox="0 0 240 140" preserveAspectRatio="xMidYMid slice">
        <g class="links"><path d="M18 30 L70 52 L128 26 L186 58 L226 34 M70 52 L60 104 L132 92 L186 58 M132 92 L204 112" /></g>
        @for (n of liteNodes; track $index) { <circle [attr.cx]="n[0]" [attr.cy]="n[1]" r="2.2" /> }
      </svg>
    }
    <div class="layer vignette"></div>`,
  host: { 'aria-hidden': 'true', '[class.lite]': "variant() === 'lite'", '[attr.data-anim]': 'anim()' },
  styles: [`
    :host { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 0; contain: strict; background: var(--rd-bd-1); }
    .layer { position: absolute; inset: 0; }
    .base {
      background:
        radial-gradient(120% 90% at 0% 0%, var(--rd-bd-2) 0%, transparent 62%),
        radial-gradient(100% 80% at 100% 100%, var(--rd-bd-3) 0%, transparent 62%),
        linear-gradient(160deg, var(--rd-bd-1) 0%, var(--rd-bd-2) 55%, var(--rd-bd-1) 100%);
    }
    /* Slowly moving gradient layers (soft-edged radial gradients: no blur filter needed). */
    .blob { position: absolute; width: 72%; aspect-ratio: 1; border-radius: 50%; opacity: .55; will-change: transform; }
    .b1 { top: -32%; left: -22%; background: radial-gradient(circle, var(--rd-bd-blob-1) 0%, transparent 64%); animation: drift1 24s ease-in-out infinite alternate; }
    .b2 { bottom: -38%; right: -24%; background: radial-gradient(circle, var(--rd-bd-blob-2) 0%, transparent 64%); opacity: .45; animation: drift2 28s ease-in-out infinite alternate; }
    .b3 { top: 22%; left: 28%; width: 52%; background: radial-gradient(circle, var(--rd-bd-blob-3) 0%, transparent 64%); opacity: .3; animation: drift3 34s ease-in-out infinite alternate; }
    @keyframes drift1 { to { transform: translate(18%, 14%) scale(1.15); } }
    @keyframes drift2 { to { transform: translate(-16%, -12%) scale(1.12); } }
    @keyframes drift3 { from { transform: translate(-12%, 10%) scale(.9); } to { transform: translate(16%, -14%) scale(1.15); } }

    /* Aurora ribbon sliding across. */
    .ribbon {
      position: absolute; left: -30%; top: 16%; width: 160%; height: 30%; border-radius: 50%; opacity: .42; filter: blur(46px); will-change: transform;
      background: linear-gradient(90deg, transparent 6%, var(--rd-bd-blob-1) 30%, var(--rd-bd-blob-2) 52%, var(--rd-bd-blob-3) 72%, transparent 94%);
      animation: ribbon 26s ease-in-out infinite alternate;
    }
    @keyframes ribbon { from { transform: translateX(-12%) rotate(-14deg) scaleY(.8); } to { transform: translateX(12%) rotate(-5deg) scaleY(1.15); } }

    /* Perspective data grid gliding towards the viewer. */
    .floor { position: absolute; left: -30%; right: -30%; bottom: -6%; height: 52%; transform: perspective(420px) rotateX(62deg); transform-origin: bottom;
      overflow: hidden; opacity: .6; -webkit-mask-image: linear-gradient(to top, #000 8%, transparent 85%); mask-image: linear-gradient(to top, #000 8%, transparent 85%); }
    .floor-grid { position: absolute; inset: -64px 0 0 0; will-change: transform; animation: floor 7s linear infinite;
      background-image: linear-gradient(var(--rd-bd-line) 1px, transparent 1px), linear-gradient(90deg, var(--rd-bd-line) 1px, transparent 1px); background-size: 64px 64px; }
    @keyframes floor { to { transform: translateY(64px); } }

    /* Subtle geometric outlines. */
    .shapes { position: absolute; inset: 0; width: 100%; height: 100%; }
    .sh { fill: none; stroke: var(--rd-bd-particle); stroke-width: 1.4; opacity: .2; transform-box: fill-box; transform-origin: center; }
    .s1 { animation: spin 60s linear infinite, bob 14s ease-in-out infinite alternate; }
    .s2 { stroke-dasharray: 6 10; animation: spin 50s linear infinite reverse; }
    .s2b { opacity: .12; }
    .s3 { animation: spin 70s linear infinite, bob 16s ease-in-out infinite alternate-reverse; }
    .s4 { animation: spin 80s linear infinite reverse; }
    .s5 { opacity: .14; animation: bob 12s ease-in-out infinite alternate; }
    @keyframes spin { to { rotate: 360deg; } }
    @keyframes bob { from { translate: 0 -10px; } to { translate: 0 12px; } }

    .net { position: absolute; inset: 0; width: 100%; height: 100%; }

    /* Smooth sliding light. */
    .sweep { position: absolute; top: -50%; left: 0; width: 26%; height: 200%; will-change: transform;
      background: linear-gradient(90deg, transparent, var(--rd-bd-sweep), transparent); transform: translateX(-160%) rotate(16deg);
      animation: sweep 13s cubic-bezier(.45, .05, .35, 1) infinite; }
    @keyframes sweep { 0%, 18% { transform: translateX(-160%) rotate(16deg); } 62%, 100% { transform: translateX(520%) rotate(16deg); } }

    .vignette { background: radial-gradient(ellipse at 50% 45%, transparent 55%, color-mix(in srgb, var(--rd-bd-1) 65%, transparent) 100%); }

    /* Lite variant (small theme cards): gradients and a still network only. */
    .dots { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .55;
      .links path { fill: none; stroke: var(--rd-bd-particle); stroke-width: .8; opacity: .45; }
      circle { fill: var(--rd-bd-particle); } }
    :host(.lite) .blob { width: 90%; }
    :host(.lite) .b1 { animation-duration: 14s; }
    :host(.lite) .b2 { animation-duration: 17s; }

    /* Small screens: lighter effects. */
    @media (max-width: 700px) {
      .ribbon { filter: blur(30px); }
      .shapes { display: none; }
      .floor { opacity: .4; }
    }
    /* Background animation styles (custom themes): network = data network without the light ribbon;
       calm = slow gradients only; none = a still gradient. */
    :host([data-anim="network"]) .ribbon { display: none; }
    :host([data-anim="network"]) .blob { opacity: .3; }
    :host([data-anim="calm"]) :is(.ribbon, .floor, .shapes, .net, .sweep, .dots) { display: none; }
    :host([data-anim="calm"]) .blob { animation-duration: 48s; }
    :host([data-anim="none"]) :is(.ribbon, .floor, .shapes, .net, .sweep, .dots) { display: none; }
    :host([data-anim="none"]) .blob { animation: none; }
    @media (prefers-reduced-motion: reduce) {
      .blob, .ribbon, .floor-grid, .sh, .sweep { animation: none !important; }
      .sweep { display: none; }
    }
  `],
})
export class AiBackdropComponent implements AfterViewInit {
  /** 'full' draws every layer, including the particle network; 'lite' is for small thumbnails. */
  readonly variant = input<'full' | 'lite'>('full');
  /** Changes when the theme of the area around the backdrop changes (e.g. a preview's theme), so colours are re-read. */
  readonly themeKey = input('');
  /** Animation style; defaults to the active theme's (a preview passes the previewed theme's style). */
  readonly animation = input<BackgroundAnimation | null>(null);
  readonly anim = computed<BackgroundAnimation>(() => this.animation() ?? this.theme.animation());

  private readonly theme = inject(ThemeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('net');

  readonly liteNodes = [[18, 30], [70, 52], [128, 26], [186, 58], [226, 34], [60, 104], [132, 92], [204, 112]];

  private ctx: CanvasRenderingContext2D | null = null;
  private nodes: Node[] = [];
  private signals: Signal[] = [];
  private width = 0;
  private height = 0;
  private linkDist = 120;
  private colors = { node: '#a5b4fc', link: '#a5b4fc', signal: '#22d3ee' };
  private frame = 0;
  private last = 0;
  private visible = true;
  private readonly reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    effect(() => {
      this.theme.active(); this.theme.isDark(); this.theme.version(); this.themeKey(); this.anim();
      // Wait a frame so the new theme attributes are on the page before colours are read.
      if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => { this.readColors(); if (this.reducedMotion) this.draw(0); else this.schedule(); });
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas || typeof window === 'undefined') return;
    try { this.ctx = canvas.getContext('2d'); } catch { this.ctx = null; }
    if (!this.ctx) return;

    this.readColors();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => { this.resize(); if (this.reducedMotion) this.draw(0); });
      ro.observe(this.host.nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
    }
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.schedule(); });
      io.observe(this.host.nativeElement);
      this.destroyRef.onDestroy(() => io.disconnect());
    }
    const onVisibility = () => this.schedule();
    document.addEventListener('visibilitychange', onVisibility);
    this.destroyRef.onDestroy(() => { document.removeEventListener('visibilitychange', onVisibility); cancelAnimationFrame(this.frame); this.frame = 0; });

    if (this.reducedMotion) this.draw(0);
    else this.schedule();
  }

  private schedule(): void {
    if (this.reducedMotion || this.frame || !this.ctx) return;
    if (this.anim() === 'calm' || this.anim() === 'none') return; // the network layer is hidden
    if (!this.visible || document.hidden) return;
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(t: number): void {
    this.frame = 0;
    if (!this.visible || document.hidden) return;
    if (t - this.last >= 33) { // ~30 fps is plenty for slow drifting
      const dt = this.last ? Math.min(3, (t - this.last) / 33) : 1;
      this.last = t;
      this.step(dt);
      this.draw(t);
    }
    this.schedule();
  }

  private resize(): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas || !this.ctx) return;
    const rect = this.host.nativeElement.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const small = window.innerWidth < 860;
    const dpr = Math.min(window.devicePixelRatio || 1, small ? 1 : 1.5);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sizeChanged = Math.abs(w - this.width) > 40 || Math.abs(h - this.height) > 40 || !this.nodes.length;
    this.width = w;
    this.height = h;
    this.linkDist = Math.max(70, Math.min(140, Math.min(w, h) * 0.22));
    if (sizeChanged) this.seed(small);
  }

  private seed(small: boolean): void {
    const area = this.width * this.height;
    const count = Math.round(Math.max(small ? 10 : 14, Math.min(small ? 34 : 78, area / (small ? 22000 : 15000))));
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    this.nodes = Array.from({ length: count }, () => ({
      x: rand(0, this.width), y: rand(0, this.height),
      vx: rand(-0.22, 0.22), vy: rand(-0.18, 0.18),
      r: rand(1.1, 2.4), phase: rand(0, Math.PI * 2),
    }));
    this.signals = [];
  }

  private step(dt: number): void {
    const pad = 20;
    for (const n of this.nodes) {
      n.x += n.vx * dt; n.y += n.vy * dt;
      if (n.x < -pad) n.x = this.width + pad; else if (n.x > this.width + pad) n.x = -pad;
      if (n.y < -pad) n.y = this.height + pad; else if (n.y > this.height + pad) n.y = -pad;
    }
    // Data "signals" travelling along nearby connections.
    for (const s of this.signals) s.t += s.speed * dt;
    this.signals = this.signals.filter((s) => s.t < 1 && this.near(s.a, s.b));
    if (this.signals.length < 4 && Math.random() < 0.06 * dt && this.nodes.length > 1) {
      const a = Math.floor(Math.random() * this.nodes.length);
      let best = -1; let bestD = Infinity;
      for (let j = 0; j < this.nodes.length; j++) {
        if (j === a) continue;
        const d = this.dist2(a, j);
        if (d < bestD && d > 400) { bestD = d; best = j; }
      }
      if (best >= 0 && this.near(a, best)) this.signals.push({ a, b: best, t: 0, speed: 0.02 + Math.random() * 0.02 });
    }
  }

  private dist2(i: number, j: number): number {
    const dx = this.nodes[i].x - this.nodes[j].x; const dy = this.nodes[i].y - this.nodes[j].y;
    return dx * dx + dy * dy;
  }

  private near(i: number, j: number): boolean {
    return !!this.nodes[i] && !!this.nodes[j] && this.dist2(i, j) < this.linkDist * this.linkDist;
  }

  private draw(t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    const L = this.linkDist; const L2 = L * L;
    ctx.lineWidth = 1;
    ctx.strokeStyle = this.colors.link;
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const d2 = this.dist2(i, j);
        if (d2 >= L2) continue;
        ctx.globalAlpha = (1 - Math.sqrt(d2) / L) * 0.42;
        ctx.beginPath(); ctx.moveTo(this.nodes[i].x, this.nodes[i].y); ctx.lineTo(this.nodes[j].x, this.nodes[j].y); ctx.stroke();
      }
    }
    ctx.fillStyle = this.colors.node;
    for (const n of this.nodes) {
      const pulse = 0.5 + 0.5 * Math.sin(t / 900 + n.phase);
      if (n.r > 2) { // a few nodes glow softly
        ctx.globalAlpha = 0.10 + 0.10 * pulse;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r * 4.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 0.55 + 0.35 * pulse;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = this.colors.signal;
    for (const s of this.signals) {
      const a = this.nodes[s.a]; const b = this.nodes[s.b];
      const x = a.x + (b.x - a.x) * s.t; const y = a.y + (b.y - a.y) * s.t;
      ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.95; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Resolves the theme colours as they apply here (canvas cannot use CSS variables). */
  private readColors(): void {
    const el = this.host.nativeElement;
    if (typeof getComputedStyle === 'undefined') return;
    const resolve = (value: string, fallback: string) => {
      el.style.setProperty('outline-color', value);
      const c = getComputedStyle(el).outlineColor;
      el.style.removeProperty('outline-color');
      return c || fallback;
    };
    this.colors = {
      node: resolve('var(--rd-bd-particle)', this.colors.node),
      link: resolve('var(--rd-bd-particle)', this.colors.link),
      signal: resolve('var(--rd-brand-2)', this.colors.signal),
    };
  }
}
