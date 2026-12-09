import { AfterViewInit, Component, ElementRef, OnDestroy, inject, input, output, signal, viewChild } from '@angular/core';
import { ThemeService } from '../core/theme.service';
import { FALLBACK_CHART_COLOR, resolveCssColor } from './css-color';
import { ChartSeries } from './chart.component';

interface Hit { index: number; datasetIndex: number; x: number; y: number; w: number; h: number; dx: number; dy: number; }
type RGB = [number, number, number];

const FONT = 'Inter, Roboto, "Segoe UI", sans-serif';
const CYCLE = 3;

/** Glossy 3D columns on a shared baseline. The bars rise again every 3 seconds. */
@Component({
  selector: 'app-chart-bars-3d',
  template: `
    <div class="scene">
      @if (showLegend()) {
        <div class="legend">
          @for (s of series(); track s.label; let i = $index) {
            <span><i [style.background]="swatch(i)"></i>{{ s.label }}</span>
          }
        </div>
      }
      <div class="stage" [style.height.px]="height()">
        <canvas #canvas role="img" [attr.aria-label]="ariaLabel()"></canvas>
        @if (tip(); as t) { <div class="tip" [style.left.px]="t.x" [style.top.px]="t.y">{{ t.text }}</div> }
      </div>
    </div>`,
  styles: [`
    :host { display: block; }
    .scene { width: 100%; }
    .stage { position: relative; width: 100%; }
    canvas { width: 100%; height: 100%; display: block; }
    .legend { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
    .legend span {
      display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px 3px 6px; border-radius: 999px;
      background: color-mix(in srgb, var(--rd-primary) 8%, var(--rd-surface)); border: 1px solid var(--rd-border);
      font-size: 11.5px; font-weight: 600; color: var(--rd-text);
    }
    .legend i { width: 8px; height: 8px; border-radius: 50%; }
    .tip {
      position: absolute; z-index: 2; transform: translate(-50%, calc(-100% - 10px)); pointer-events: none; white-space: nowrap;
      padding: 6px 9px; border-radius: 8px; font-size: 12px; font-weight: 600; color: var(--rd-chart-tooltip-text, #f8fafc);
      background: var(--rd-chart-tooltip, #1b2133); border: 1px solid color-mix(in srgb, var(--rd-chart-tooltip-text, #f8fafc) 16%, transparent); box-shadow: var(--rd-shadow);
    }
  `],
})
export class ChartBars3dComponent implements AfterViewInit, OnDestroy {
  private readonly theme = inject(ThemeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly labels = input<string[]>([]);
  readonly series = input<ChartSeries[]>([]);
  readonly height = input(360);
  readonly percent = input(false);
  readonly clickable = input(false);
  readonly ariaLabel = input('3D bar chart');
  readonly pointClick = output<{ index: number; datasetIndex: number }>();

  readonly tip = signal<{ x: number; y: number; text: string } | null>(null);
  readonly showLegend = () => this.series().length > 1;

  private raf = 0;
  private started = 0;
  private hits: Hit[] = [];
  private colorVersion = -1;
  private readonly colorCache = new Map<string, string>();
  private observer?: ResizeObserver;
  private readonly onMove = (e: MouseEvent) => this.pick(e, false);
  private readonly onLeave = () => this.tip.set(null);
  private readonly onClick = (e: MouseEvent) => this.pick(e, true);

  swatch(i: number): string { return this.series()[i]?.color ?? `var(--rd-chart-${(i % 10) + 1})`; }

  ngAfterViewInit(): void {
    const canvas = this.canvas().nativeElement;
    canvas.addEventListener('mousemove', this.onMove);
    canvas.addEventListener('mouseleave', this.onLeave);
    canvas.addEventListener('click', this.onClick);
    this.observer = new ResizeObserver(() => this.paint(performance.now()));
    this.observer.observe(this.host.nativeElement);
    this.started = performance.now();
    const loop = (now: number) => { this.paint(now); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    const canvas = this.canvas()?.nativeElement;
    canvas?.removeEventListener('mousemove', this.onMove);
    canvas?.removeEventListener('mouseleave', this.onLeave);
    canvas?.removeEventListener('click', this.onClick);
  }

  private resolveColor(value: string): string {
    const version = this.theme.version();
    if (version !== this.colorVersion) { this.colorCache.clear(); this.colorVersion = version; }
    const cached = this.colorCache.get(value);
    if (cached) return cached;
    // Resolved on the chart if it is on the page, otherwise on the page root; a failed lookup is never cached.
    const resolved = resolveCssColor(this.host.nativeElement, value);
    if (!resolved) return FALLBACK_CHART_COLOR;
    this.colorCache.set(value, resolved);
    return resolved;
  }

  private pick(event: MouseEvent, commit: boolean): void {
    const rect = this.canvas().nativeElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let best: Hit | null = null;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      if (hitsBar(this.hits[i], x, y)) { best = this.hits[i]; break; }
    }
    this.canvas().nativeElement.style.cursor = best && this.clickable() ? 'pointer' : 'default';
    if (!best) { this.tip.set(null); return; }
    const label = this.labels()[best.index] ?? '';
    const series = this.series()[best.datasetIndex];
    const value = series?.data[best.index] ?? 0;
    const shown = this.percent() ? `${Math.round(value)}%` : Math.round(value).toLocaleString();
    this.tip.set({ x, y, text: `${series?.label ?? 'Value'} · ${label}: ${shown}` });
    if (commit && this.clickable()) this.pointClick.emit({ index: best.index, datasetIndex: best.datasetIndex });
  }

  private paint(now: number): void {
    this.theme.version();
    const canvas = this.canvas().nativeElement;
    const cssW = canvas.clientWidth || this.host.nativeElement.clientWidth;
    const cssH = canvas.clientHeight || this.height();
    if (cssW < 8 || cssH < 8) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const labels = this.labels();
    const series = this.series();
    const n = labels.length;
    const m = series.length;
    if (!n || !m) return;

    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const phase = reduced ? CYCLE : ((now - this.started) / 1000) % CYCLE;
    const css = (value: string) => this.resolveColor(value);
    const text = css('var(--rd-chart-text)');
    const grid = css('var(--rd-chart-grid)');
    const dark = this.theme.isDark();
    const max = this.percent() ? 100 : Math.max(1, ...series.flatMap((s) => s.data));
    const axis = this.percent() ? { max: 100, ticks: [0, 25, 50, 75, 100] } : axisScale(max);

    const padL = 46;
    const padR = 12;
    const padT = 8;
    const padB = 32;
    const plotW = Math.max(20, cssW - padL - padR);
    const plotH = Math.max(20, cssH - padT - padB);
    const baseline = padT + plotH;
    const groupGap = n > 1 ? Math.min(22, plotW * 0.03) : 0;
    const raw = (plotW - groupGap * Math.max(0, n - 1)) / n;
    const depthX = Math.min(10, Math.max(4, raw * 0.14));
    const depthY = depthX * 0.62;
    const inner = m > 1 ? depthX + 3 : 0;
    const barW = Math.max(4, (raw - depthX - inner * Math.max(0, m - 1)) / m);
    const usableH = plotH - depthY - 4;

    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = text;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (const tick of axis.ticks) {
      const y = baseline - (tick / axis.max) * usableH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cssW - padR, y);
      ctx.stroke();
      ctx.fillText(this.percent() ? `${tick}%` : formatTick(tick), padL - 8, y);
    }
    ctx.beginPath();
    ctx.moveTo(padL, baseline + 0.5);
    ctx.lineTo(cssW - padR, baseline + 0.5);
    ctx.stroke();

    this.hits = [];
    const colors = series.map((s, si) => parseRgb(css(s.color ?? `var(--rd-chart-${(si % 10) + 1})`)));
    let lastLabel = -Infinity;
    for (let i = 0; i < n; i++) {
      const origin = padL + i * (raw + groupGap);
      for (let si = 0; si < m; si++) {
        const value = series[si].data[i] ?? 0;
        const delay = Math.min(0.5, i * 0.04 + si * 0.025);
        const grow = reduced ? 1 : ease(clamp01((phase - delay) / 0.7));
        const h = Math.max((value / axis.max) * usableH * grow, value > 0 ? 2 : 0);
        const x = origin + si * (barW + inner);
        const y = baseline;
        this.hits.push({ index: i, datasetIndex: si, x, y, w: barW, h, dx: depthX, dy: depthY });
        drawColumn(ctx, x, y, barW, h, depthX, depthY, colors[si], dark);
      }
      const name = labels[i].length > 14 ? labels[i].slice(0, 13) + '…' : labels[i];
      ctx.font = `500 11px ${FONT}`;
      const labelX = origin + (m * barW + Math.max(0, m - 1) * inner) / 2;
      const labelW = ctx.measureText(name).width;
      if (labelX - labelW / 2 >= lastLabel + 6) {
        ctx.fillStyle = text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(name, labelX, baseline + 8);
        lastLabel = labelX + labelW / 2;
      }
    }
  }
}

function drawColumn(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dx: number, dy: number, color: RGB, dark: boolean): void {
  if (h < 1) return;
  ctx.save();
  ctx.translate(x + w / 2, y + 2);
  ctx.scale(1, 0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.62, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = dark ? 'rgba(0,0,0,0.28)' : 'rgba(15, 35, 70, 0.12)';
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w + dx, y - dy);
  ctx.lineTo(x + w + dx, y - h - dy);
  ctx.lineTo(x + w, y - h);
  ctx.closePath();
  ctx.fillStyle = rgba(shade(color, dark ? 0.45 : 0.62), 1);
  ctx.fill();

  const front = ctx.createLinearGradient(x, y - h, x, y);
  front.addColorStop(0, rgba(lighten(color, dark ? 0.55 : 0.72), 1));
  front.addColorStop(0.28, rgba(lighten(color, 0.18), 1));
  front.addColorStop(1, rgba(shade(color, dark ? 0.72 : 0.88), 1));
  ctx.fillStyle = front;
  ctx.fillRect(x, y - h, w, h);

  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x + dx, y - h - dy);
  ctx.lineTo(x + w + dx, y - h - dy);
  ctx.lineTo(x + w, y - h);
  ctx.closePath();
  ctx.fillStyle = rgba(lighten(color, dark ? 0.62 : 0.82), 1);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x + 1, y - h + 1);
  ctx.lineTo(x + w - 1, y - h + 1);
  ctx.strokeStyle = rgba([255, 255, 255], dark ? 0.35 : 0.7);
  ctx.lineWidth = 1.25;
  ctx.stroke();
}

function hitsBar(hit: Hit, px: number, py: number): boolean {
  const front = px >= hit.x && px <= hit.x + hit.w && py >= hit.y - hit.h && py <= hit.y;
  const cap = px >= hit.x && px <= hit.x + hit.w + hit.dx && py >= hit.y - hit.h - hit.dy && py <= hit.y - hit.h + 2;
  const side = px >= hit.x + hit.w && px <= hit.x + hit.w + hit.dx && py >= hit.y - hit.h - hit.dy && py <= hit.y;
  return front || cap || side;
}

function axisScale(max: number): { max: number; ticks: number[] } {
  const rough = Math.max(max / 4, 1);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const unit = rough / pow;
  const step = (unit >= 7 ? 10 : unit >= 3 ? 5 : unit >= 1.5 ? 2 : 1) * pow;
  const axisMax = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= axisMax + step * 0.01; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { max: axisMax, ticks };
}

function formatTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const scaled = value / 1000;
    return `${scaled >= 10 ? Math.round(scaled) : Math.round(scaled * 10) / 10}k`;
  }
  return `${Math.round(value)}`;
}

function parseRgb(value: string): RGB {
  const parts = value.match(/[\d.]+/g);
  return parts && parts.length >= 3 ? [+parts[0], +parts[1], +parts[2]] : [20, 160, 180];
}
function rgba(c: RGB, alpha: number): string {
  return `rgba(${clamp(c[0])},${clamp(c[1])},${clamp(c[2])},${alpha})`;
}
function lighten(c: RGB, amount: number): RGB {
  return [c[0] + (255 - c[0]) * amount, c[1] + (255 - c[1]) * amount, c[2] + (255 - c[2]) * amount];
}
function shade(c: RGB, amount: number): RGB { return [c[0] * amount, c[1] * amount, c[2] * amount]; }
function clamp(n: number): number { return Math.max(0, Math.min(255, Math.round(n))); }
function clamp01(n: number): number { return Math.max(0, Math.min(1, n)); }
function ease(p: number): number { return 1 - Math.pow(1 - p, 3); }
