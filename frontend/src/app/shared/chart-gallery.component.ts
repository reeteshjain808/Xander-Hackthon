import { AfterViewInit, Component, ElementRef, OnDestroy, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { ChartVisual } from '../core/chart-settings';
import { ThemeService } from '../core/theme.service';
import { FALLBACK_CHART_COLOR, resolveCssColor } from './css-color';
import { ChartBars3dComponent } from './chart-bars-3d.component';
import { ChartSeries } from './chart.component';

interface Hit { index: number; datasetIndex: number; x: number; y: number; w: number; h: number; }
interface Ser { label: string; data: number[]; color: RGB; }
interface Frame {
  ctx: CanvasRenderingContext2D; w: number; h: number;
  labels: string[]; series: Ser[]; text: string; grid: string; dark: boolean; percent: boolean; hits: Hit[];
}
type RGB = [number, number, number];
type BarMode = 'column' | 'horizontal' | 'stacked' | 'full' | 'diverging' | 'floating' | 'range' | 'waterfall' | 'lollipop' | 'dumbbell' | 'bullet' | 'rounded' | 'gradient' | 'pictorial' | 'error' | 'overlap';

const FONT = 'Inter, Roboto, "Segoe UI", sans-serif';

/** Draws each dashboard chart type in its own shape, from the report figures. */
@Component({
  selector: 'app-chart-gallery',
  imports: [ChartBars3dComponent],
  template: `
    @if (type() === 'bar3d') {
      <app-chart-bars-3d [labels]="labels()" [series]="series()" [percent]="percent()" [height]="height()" [clickable]="clickable()" (pointClick)="pointClick.emit($event)" [ariaLabel]="ariaLabel()" />
    } @else {
      <div class="scene">
        @if (series().length > 1 && legend()) {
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
      </div>
    }`,
  styles: [`
    :host { display: block; }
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
export class ChartGalleryComponent implements AfterViewInit, OnDestroy {
  private readonly theme = inject(ThemeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  readonly type = input<ChartVisual>('bar');
  readonly labels = input<string[]>([]);
  readonly series = input<ChartSeries[]>([]);
  readonly height = input(340);
  readonly percent = input(false);
  readonly legend = input(true);
  readonly clickable = input(false);
  readonly ariaLabel = input('Chart');
  readonly pointClick = output<{ index: number; datasetIndex: number }>();
  readonly tip = signal<{ x: number; y: number; text: string } | null>(null);

  private hits: Hit[] = [];
  private ready = false;
  private colorVersion = -1;
  private readonly colorCache = new Map<string, string>();
  private observer?: ResizeObserver;
  private readonly onMove = (e: MouseEvent) => this.pick(e, false);
  private readonly onLeave = () => this.tip.set(null);
  private readonly onClick = (e: MouseEvent) => this.pick(e, true);

  constructor() {
    effect(() => {
      this.type(); this.labels(); this.series(); this.percent(); this.height(); this.theme.version(); this.theme.isDark();
      if (this.ready) this.paint();
    });
  }

  swatch(i: number): string { return this.series()[i]?.color ?? `var(--rd-chart-${(i % 10) + 1})`; }

  ngAfterViewInit(): void {
    this.ready = true;
    const canvas = this.canvas()?.nativeElement;
    canvas?.addEventListener('mousemove', this.onMove);
    canvas?.addEventListener('mouseleave', this.onLeave);
    canvas?.addEventListener('click', this.onClick);
    this.observer = new ResizeObserver(() => this.paint());
    this.observer.observe(this.host.nativeElement);
    this.paint();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    const canvas = this.canvas()?.nativeElement;
    canvas?.removeEventListener('mousemove', this.onMove);
    canvas?.removeEventListener('mouseleave', this.onLeave);
    canvas?.removeEventListener('click', this.onClick);
  }

  private pick(event: MouseEvent, commit: boolean): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let best: Hit | null = null;
    let bestArea = Infinity;
    for (const hit of this.hits) {
      if (x < hit.x || x > hit.x + hit.w || y < hit.y || y > hit.y + hit.h) continue;
      const area = hit.w * hit.h;
      if (area < bestArea) { best = hit; bestArea = area; }
    }
    canvas.style.cursor = best && this.clickable() ? 'pointer' : 'default';
    if (!best) { this.tip.set(null); return; }
    const label = this.labels()[best.index] ?? this.series()[best.datasetIndex]?.label ?? '';
    const series = this.series()[best.datasetIndex];
    const value = series?.data[best.index] ?? series?.data[0] ?? 0;
    const shown = this.percent() ? `${Math.round(value)}%` : Math.round(value).toLocaleString();
    this.tip.set({ x, y, text: `${series?.label ?? 'Value'} · ${label}: ${shown}` });
    if (commit && this.clickable()) this.pointClick.emit({ index: best.index, datasetIndex: best.datasetIndex });
  }

  private paint(): void {
    if (this.type() === 'bar3d') return;
    const canvas = this.canvas()?.nativeElement;
    if (!canvas) return;
    const cssW = canvas.clientWidth || this.host.nativeElement.clientWidth;
    const cssH = canvas.clientHeight || this.height();
    if (cssW < 8 || cssH < 8) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const labels = this.labels();
    const series = this.series().map((s, i) => ({ label: s.label, data: s.data.map((v) => Number(v) || 0), color: parseRgb(this.resolve(s.color ?? `var(--rd-chart-${(i % 10) + 1})`)) }));
    if (!labels.length || !series.length) return;
    const frame: Frame = {
      ctx, w: cssW, h: cssH, labels, series,
      text: this.resolve('var(--rd-chart-text)'), grid: this.resolve('var(--rd-chart-grid)'),
      dark: this.theme.isDark(), percent: this.percent(), hits: [],
    };
    drawChart(this.type(), frame);
    this.hits = frame.hits;
  }

  private resolve(value: string): string {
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
}

function drawChart(type: ChartVisual, f: Frame): void {
  switch (type) {
    case 'radial-gauge': return gauge(f, false);
    case 'gauge': return gauge(f, true);
    case 'treemap': return treemap(f);
    case 'sankey': return sankey(f);
    case 'sunburst': return sunburst(f);
    case 'funnel': return funnel(f);
    case 'waterfall':
    case 'waterfall-bar': return waterfall(f);
    case 'heatmap':
    case 'calendar': return heatmap(f, type === 'calendar');
    case 'bubble': return dots(f, true);
    case 'scatter': return dots(f, false);
    case 'radar': return radar(f);
    case 'polar': return polar(f);
    case 'donut': return pie(f, 0.62);
    case 'pie': return pie(f, 0);
    case 'area': return lines(f, 'area');
    case 'stacked-area': return lines(f, 'stack');
    case 'line': return lines(f, 'line');
    case 'step-line': return lines(f, 'step');
    case 'combo': return combo(f);
    case 'candlestick': return candles(f);
    case 'box': return boxplot(f);
    case 'violin': return violin(f);
    case 'histogram': return histogram(f);
    case 'pareto':
    case 'pareto-bar': return pareto(f);
    case 'marimekko':
    case 'marimekko-bar': return marimekko(f);
    case 'tree': return tree(f);
    case 'network': return network(f);
    case 'chord': return chord(f);
    case 'word-cloud': return cloud(f);
    case 'horizontal-bar': return bars(f, 'horizontal');
    case 'stacked-bar': return bars(f, 'stacked');
    case 'stacked-100': return bars(f, 'full');
    case 'diverging-bar':
    case 'bidirectional-bar': return bars(f, 'diverging');
    case 'floating-bar': return bars(f, 'floating');
    case 'range-bar': return bars(f, 'range');
    case 'lollipop': return bars(f, 'lollipop');
    case 'dumbbell': return bars(f, 'dumbbell');
    case 'bullet': return bars(f, 'bullet');
    case 'rounded-bar': return bars(f, 'rounded');
    case 'gradient-bar': return bars(f, 'gradient');
    case 'pictorial-bar': return bars(f, 'pictorial');
    case 'error-bar': return bars(f, 'error');
    case 'overlapping-bar': return bars(f, 'overlap');
    default: return bars(f, 'column');
  }
}

function bars(f: Frame, mode: BarMode): void {
  const horizontal = mode === 'horizontal' || mode === 'diverging' || mode === 'full' || mode === 'range' || mode === 'floating';
  const n = f.labels.length;
  const m = f.series.length;
  const padL = horizontal ? Math.min(140, f.w * 0.34) : 46;
  const pad = { l: padL, r: mode === 'horizontal' || mode === 'range' || mode === 'floating' ? 64 : 16, t: 14, b: horizontal ? 36 : 36 };
  const plotW = f.w - pad.l - pad.r;
  const plotH = f.h - pad.t - pad.b;
  const values = f.series.map((s) => s.data.map((v, i) => v || f.series[0]?.data[i] || 0));
  const flat = values.flat();
  const max = f.percent && (mode === 'bullet' || mode === 'full') ? 100 : Math.max(1, ...flat.map(Math.abs));
  const baseY = pad.t + plotH;
  axis(f, pad, plotW, plotH, horizontal, mode === 'full' ? 100 : max, mode === 'diverging', mode === 'full');
  const gap = 10;
  const group = horizontal ? (plotH - gap * (n - 1)) / n : (plotW - gap * Math.max(0, n - 1)) / n;

  for (let i = 0; i < n; i++) {
    const nums = f.series.map((s) => s.data[i] || 0);
    const label = f.labels[i];
    if (mode === 'waterfall') continue;
    if (mode === 'pictorial') { pictorial(f, i, nums[0] || 0, max, pad, plotW, baseY, group, gap); continue; }
    if (mode === 'diverging') { diverge(f, i, nums, max, pad, plotW, group, gap); continue; }
    if (mode === 'dumbbell') { dumbbell(f, i, nums, max, pad, plotW, baseY, group, gap); continue; }
    if (mode === 'floating' || mode === 'range') { rangeBar(f, i, nums, max, pad, plotW, group, gap, mode === 'range'); continue; }
    if (mode === 'error') { errorBar(f, i, nums, max, pad, plotW, baseY, group, gap); continue; }
    if (mode === 'bullet') { bullet(f, i, nums[0] || 0, max, pad, plotW, group, gap, horizontal); continue; }

    const stacked = mode === 'stacked' || mode === 'full';
    const total = nums.reduce((a, b) => a + Math.abs(b), 0) || 1;
    if (stacked) {
      let acc = 0;
      nums.forEach((v, si) => {
        const share = mode === 'full' ? Math.abs(v) / total : Math.abs(v) / max;
        const size = (horizontal ? plotW : plotH) * share;
        const color = f.series[si].color;
        if (horizontal) {
          const y = pad.t + i * (group + gap);
          const bh = Math.max(10, group * 0.62);
          rect(f, pad.l + acc, y, size, bh, color, i, si, mode);
          if (size > 36) valueText(f, fmt(Math.abs(v)), pad.l + acc + size / 2, y + bh / 2, '#fff', 'center');
          acc += size;
        } else {
          const x = pad.l + i * (group + gap);
          acc += size;
          rect(f, x, baseY - acc, Math.max(4, group * 0.62), size, color, i, si, mode);
        }
      });
      if (!horizontal) labelX(f, label, pad.l + i * (group + gap) + group / 2, baseY + 8, group);
      else labelY(f, label, pad.l - 8, pad.t + i * (group + gap) + group * 0.31);
      continue;
    }

    const barW = Math.max(4, (group - 4 * Math.max(0, m - 1)) / (mode === 'overlap' ? 1.6 : m));
    nums.forEach((v, si) => {
      const size = (Math.abs(v) / max) * (horizontal ? plotW : plotH);
      const shift = mode === 'overlap' ? si * barW * 0.42 : si * (barW + 4);
      const color = f.series[si].color;
      if (horizontal) {
        // Lollipop charts are vertical only, so horizontal bars are always drawn as bars.
        const y = pad.t + i * (group + gap) + shift;
        rect(f, pad.l, y, size, barW, color, i, si, mode);
        valueText(f, fmt(Math.abs(v)), pad.l + size + 6, y + barW / 2, f.text, 'left');
      } else {
        const x = pad.l + i * (group + gap) + shift;
        if (mode === 'lollipop') lollipop(f, x + barW / 2, baseY, 0, -size, color, i, si, v);
        else {
          rect(f, x, baseY - size, barW, size, color, i, si, mode);
          if (m === 1) valueText(f, fmt(Math.abs(v)), x + barW / 2, baseY - size - 10, f.text, 'center');
        }
      }
    });
    if (!horizontal) labelX(f, label, pad.l + i * (group + gap) + group / 2, baseY + 8, group);
    else labelY(f, label, pad.l - 8, pad.t + i * (group + gap) + group / 2);
  }
  if (mode === 'waterfall') waterfall(f);
}

function rect(f: Frame, x: number, y: number, w: number, h: number, color: RGB, index: number, datasetIndex: number, mode: BarMode): void {
  const ctx = f.ctx;
  ctx.beginPath();
  const radius = mode === 'rounded' || mode === 'gradient' ? Math.min(8, w / 2, h / 2) : 2;
  round(ctx, x, y, w, h, radius);
  if (mode === 'gradient') {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, rgba(lighten(color, 0.45), 1));
    g.addColorStop(1, rgba(color, 1));
    ctx.fillStyle = g;
  } else ctx.fillStyle = rgba(color, mode === 'overlap' ? 0.72 : 0.95);
  ctx.fill();
  f.hits.push({ index, datasetIndex, x, y, w, h });
}

function lollipop(f: Frame, x: number, y: number, dx: number, dy: number, color: RGB, index: number, datasetIndex: number, value: number): void {
  const ctx = f.ctx;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dx, y + dy);
  ctx.strokeStyle = rgba(color, 0.85);
  ctx.lineWidth = 2;
  ctx.stroke();
  const cx = x + dx;
  const cy = y + dy;
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = rgba(color, 0.18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = rgba(color, 1);
  ctx.stroke();
  valueText(f, fmt(value), cx, cy - 16, f.text, 'center');
  f.hits.push({ index, datasetIndex, x: cx - 12, y: cy - 12, w: 24, h: 24 });
}

function pictorial(f: Frame, i: number, value: number, max: number, pad: Pad, plotW: number, baseY: number, group: number, gap: number): void {
  const units = 12;
  const filled = Math.round((value / max) * units);
  const size = Math.min(16, (plotW - 8) / units - 3);
  const y = baseY - size - 4;
  for (let u = 0; u < units; u++) {
    const x = pad.l + i * (group + gap) + u * (size + 3);
    round(f.ctx, x, y, size, size, 3);
    f.ctx.fillStyle = u < filled ? rgba(f.series[0].color, 1) : rgba(f.series[0].color, 0.15);
    f.ctx.fill();
  }
  f.hits.push({ index: i, datasetIndex: 0, x: pad.l + i * (group + gap), y: y - 4, w: group, h: size + 8 });
  labelX(f, f.labels[i], pad.l + i * (group + gap) + group / 2, baseY + 8, group);
}

function diverge(f: Frame, i: number, nums: number[], max: number, pad: Pad, plotW: number, group: number, gap: number): void {
  const mid = pad.l + plotW / 2;
  const y = pad.t + i * (group + gap);
  const h = Math.max(10, group * 0.62);
  const right = ((nums[0] || 0) / max) * (plotW / 2 - 8);
  const left = ((nums[1] ?? 0) / max) * (plotW / 2 - 8);
  const gray: RGB = [142, 149, 160];
  rect(f, mid + 1, y, right, h, f.series[0].color, i, 0, 'column');
  rect(f, mid - left - 1, y, left, h, gray, i, f.series[1] ? 1 : 0, 'column');
  if (right > 28) valueText(f, fmt(nums[0] || 0), mid + right - 6, y + h / 2, '#fff', 'right');
  if (left > 28) valueText(f, fmt(nums[1] || 0), mid - left + 6, y + h / 2, '#fff', 'left');
  f.ctx.beginPath();
  f.ctx.moveTo(mid, pad.t - 4);
  f.ctx.lineTo(mid, pad.t + f.labels.length * (group + gap));
  f.ctx.strokeStyle = f.grid;
  f.ctx.lineWidth = 1;
  f.ctx.stroke();
  labelY(f, f.labels[i], pad.l - 8, y + h / 2);
}

function dumbbell(f: Frame, i: number, nums: number[], max: number, pad: Pad, plotW: number, baseY: number, group: number, gap: number): void {
  const a = (nums[0] || 0) / max * plotW;
  const b = ((nums[1] ?? nums[0]) || 0) / max * plotW;
  const y = pad.t + i * (group + gap) + group / 2;
  f.ctx.beginPath();
  f.ctx.moveTo(pad.l + Math.min(a, b), y);
  f.ctx.lineTo(pad.l + Math.max(a, b), y);
  f.ctx.strokeStyle = f.text;
  f.ctx.lineWidth = 2;
  f.ctx.stroke();
  [a, b].forEach((pos, si) => {
    f.ctx.beginPath();
    f.ctx.arc(pad.l + pos, y, 6, 0, Math.PI * 2);
    f.ctx.fillStyle = rgba((f.series[si] ?? f.series[0]).color, 1);
    f.ctx.fill();
    f.hits.push({ index: i, datasetIndex: Math.min(si, f.series.length - 1), x: pad.l + pos - 8, y: y - 8, w: 16, h: 16 });
  });
  labelY(f, f.labels[i], pad.l - 8, y);
}

function rangeBar(f: Frame, i: number, nums: number[], max: number, pad: Pad, plotW: number, group: number, gap: number, outline: boolean): void {
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const y = pad.t + i * (group + gap);
  const h = Math.max(12, group * 0.55);
  const x0 = pad.l + (lo / max) * plotW;
  const x1 = pad.l + (hi / max) * plotW;
  const w = Math.max(8, x1 - x0);
  const color = f.series[0].color;
  round(f.ctx, x0, y, w, h, h / 2);
  const g = f.ctx.createLinearGradient(x0, y, x0 + w, y);
  g.addColorStop(0, rgba(lighten(color, 0.45), outline ? 0.35 : 0.95));
  g.addColorStop(1, rgba(color, outline ? 0.55 : 1));
  f.ctx.fillStyle = g;
  f.ctx.fill();
  if (outline) {
    f.ctx.strokeStyle = rgba(color, 1);
    f.ctx.lineWidth = 1.5;
    f.ctx.stroke();
  }
  f.ctx.beginPath();
  f.ctx.arc(x0, y + h / 2, 4, 0, Math.PI * 2);
  f.ctx.arc(x0 + w, y + h / 2, 4, 0, Math.PI * 2);
  f.ctx.fillStyle = rgba(color, 1);
  f.ctx.fill();
  valueText(f, `${fmt(lo)}–${fmt(hi)}`, x0 + w + 8, y + h / 2, f.text, 'left');
  f.hits.push({ index: i, datasetIndex: 0, x: x0, y, w, h });
  labelY(f, f.labels[i], pad.l - 8, y + h / 2);
}

function errorBar(f: Frame, i: number, nums: number[], max: number, pad: Pad, plotW: number, baseY: number, group: number, gap: number): void {
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const mid = nums.reduce((a, b) => a + b, 0) / nums.length;
  const plotH = f.h - pad.t - pad.b;
  const y = (v: number) => baseY - (v / max) * plotH;
  const x = pad.l + i * (group + gap) + group / 2;
  f.ctx.beginPath();
  f.ctx.moveTo(x, y(lo));
  f.ctx.lineTo(x, y(hi));
  f.ctx.moveTo(x - 6, y(lo)); f.ctx.lineTo(x + 6, y(lo));
  f.ctx.moveTo(x - 6, y(hi)); f.ctx.lineTo(x + 6, y(hi));
  f.ctx.strokeStyle = f.text;
  f.ctx.lineWidth = 1.5;
  f.ctx.stroke();
  rect(f, x - 8, y(mid) - 4, 16, 8, f.series[0].color, i, 0, 'column');
  labelX(f, f.labels[i], x, baseY + 8, group);
}

function bullet(f: Frame, i: number, value: number, max: number, pad: Pad, plotW: number, group: number, gap: number, horizontal: boolean): void {
  const target = f.percent ? 85 : max * 0.8;
  const plotH = f.h - pad.t - pad.b;
  if (horizontal) {
    const y = pad.t + i * (group + gap);
    const h = Math.max(10, group * 0.45);
    f.ctx.fillStyle = rgba(f.series[0].color, 0.15);
    f.ctx.fillRect(pad.l, y, plotW, h);
    f.ctx.fillStyle = rgba(f.series[0].color, 1);
    f.ctx.fillRect(pad.l, y + h * 0.2, (value / max) * plotW, h * 0.6);
    const tx = pad.l + (target / max) * plotW;
    f.ctx.fillStyle = f.text;
    f.ctx.fillRect(tx, y - 2, 2, h + 4);
    f.hits.push({ index: i, datasetIndex: 0, x: pad.l, y, w: plotW, h });
    labelY(f, f.labels[i], pad.l - 8, y + h / 2);
  } else {
    const x = pad.l + i * (group + gap);
    const w = Math.max(10, group * 0.45);
    f.ctx.fillStyle = rgba(f.series[0].color, 0.15);
    f.ctx.fillRect(x, pad.t, w, plotH);
    const bh = (value / max) * plotH;
    f.ctx.fillStyle = rgba(f.series[0].color, 1);
    f.ctx.fillRect(x + w * 0.2, pad.t + plotH - bh, w * 0.6, bh);
    const ty = pad.t + plotH - (target / max) * plotH;
    f.ctx.fillStyle = f.text;
    f.ctx.fillRect(x - 2, ty, w + 4, 2);
    f.hits.push({ index: i, datasetIndex: 0, x, y: pad.t, w, h: plotH });
    labelX(f, f.labels[i], x + w / 2, pad.t + plotH + 8, group);
  }
}

function waterfall(f: Frame): void {
  const pad = { l: 46, r: 12, t: 22, b: 36 };
  const data = (f.series[0]?.data ?? []).map((v) => v || 0);
  const deltas = data.map((v, i) => (i === 0 ? v : v - data[i - 1]));
  const columns = deltas.map((delta, i) => ({ delta, label: f.labels[i], index: i, start: i === 0 ? 0 : data[i - 1] }));
  columns.push({ delta: data[data.length - 1] || 0, label: 'End', index: Math.max(0, data.length - 1), start: 0 });
  const tops = columns.map((c) => c.start + Math.max(c.delta, 0));
  const max = Math.max(1, ...tops, ...data);
  const plotH = f.h - pad.t - pad.b;
  const n = columns.length;
  const gap = 8;
  const group = (f.w - pad.l - pad.r - gap * Math.max(0, n - 1)) / Math.max(n, 1);
  const bw = Math.max(8, group * 0.62);
  axis(f, pad, f.w - pad.l - pad.r, plotH, false, max, false);
  const yOf = (v: number) => pad.t + plotH - (v / max) * plotH;
  let prevTop = pad.t + plotH;
  columns.forEach((col, i) => {
    const up = col.delta >= 0;
    const base = i === columns.length - 1 || i === 0 ? 0 : col.start;
    const top = base + col.delta;
    const y = yOf(Math.max(base, top));
    const h = Math.max(2, Math.abs(yOf(base) - yOf(top)));
    const x = pad.l + i * (group + gap) + (group - bw) / 2;
    const color: RGB = i === 0 || i === columns.length - 1 ? [90, 98, 112] : up ? [46, 158, 98] : [214, 69, 69];
    rect(f, x, y, bw, h, color, col.index, 0, 'column');
    const tag = `${col.delta > 0 && i !== 0 && i !== columns.length - 1 ? '+' : ''}${fmt(i === 0 || i === columns.length - 1 ? (i === 0 ? data[0] : data[data.length - 1]) : col.delta)}`;
    valueText(f, tag, x + bw / 2, y - 10, f.text, 'center');
    if (i > 0) {
      f.ctx.beginPath();
      f.ctx.moveTo(x - gap, prevTop);
      f.ctx.lineTo(x, prevTop);
      f.ctx.strokeStyle = f.grid;
      f.ctx.lineWidth = 1;
      f.ctx.setLineDash([3, 3]);
      f.ctx.stroke();
      f.ctx.setLineDash([]);
    }
    prevTop = up ? y : y + h;
    labelX(f, col.label, x + bw / 2, pad.t + plotH + 8, group);
  });
}

function lines(f: Frame, kind: 'line' | 'area' | 'stack' | 'step'): void {
  const pad = { l: 46, r: 12, t: 16, b: 36 };
  const plotW = f.w - pad.l - pad.r;
  const plotH = f.h - pad.t - pad.b;
  const n = f.labels.length;
  const top = kind === 'stack'
    ? Math.max(1, ...f.labels.map((_, i) => f.series.reduce((a, s) => a + (s.data[i] || 0), 0)))
    : Math.max(1, ...f.series.flatMap((s) => s.data));
  axis(f, pad, plotW, plotH, false, f.percent ? Math.max(top, 100) : top, false);
  const ceiling = f.percent ? Math.max(top, 100) : top;
  const xAt = (i: number) => pad.l + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const yAt = (v: number) => pad.t + plotH - (v / ceiling) * plotH;
  f.series.forEach((s, si) => {
    const pts = s.data.map((v, i) => {
      const stacked = kind === 'stack' ? f.series.slice(0, si + 1).reduce((a, ser) => a + (ser.data[i] || 0), 0) : v;
      return { x: xAt(i), y: yAt(stacked), v, i };
    });
    f.ctx.beginPath();
    pts.forEach((p, i) => {
      if (!i) f.ctx.moveTo(p.x, p.y);
      else if (kind === 'step') { f.ctx.lineTo(p.x, pts[i - 1].y); f.ctx.lineTo(p.x, p.y); }
      else f.ctx.lineTo(p.x, p.y);
    });
    if (kind === 'area' || kind === 'stack') {
      f.ctx.lineTo(pts[pts.length - 1].x, pad.t + plotH);
      f.ctx.lineTo(pts[0].x, pad.t + plotH);
      f.ctx.closePath();
      f.ctx.fillStyle = rgba(s.color, kind === 'stack' ? 0.55 : 0.22);
      f.ctx.fill();
      f.ctx.beginPath();
      pts.forEach((p, i) => i ? f.ctx.lineTo(p.x, p.y) : f.ctx.moveTo(p.x, p.y));
    }
    f.ctx.strokeStyle = rgba(s.color, 1);
    f.ctx.lineWidth = 2.25;
    f.ctx.stroke();
    pts.forEach((p) => {
      f.ctx.beginPath();
      f.ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      f.ctx.fillStyle = rgba(s.color, 1);
      f.ctx.fill();
      f.hits.push({ index: p.i, datasetIndex: si, x: p.x - 8, y: p.y - 8, w: 16, h: 16 });
    });
  });
  f.labels.forEach((label, i) => { if (n <= 12 || i % 2 === 0) labelX(f, label, xAt(i), pad.t + plotH + 8, plotW / n); });
}

function combo(f: Frame): void {
  bars(f, 'column');
  const last = f.series[f.series.length - 1];
  const pad = { l: 46, r: 16, t: 14, b: 36 };
  const plotW = f.w - pad.l - pad.r;
  const plotH = f.h - pad.t - pad.b;
  const max = Math.max(1, ...last.data);
  const n = f.labels.length;
  const gap = 10;
  const group = (plotW - gap * Math.max(0, n - 1)) / n;
  f.ctx.beginPath();
  last.data.forEach((v, i) => {
    const x = pad.l + i * (group + gap) + group / 2;
    const y = pad.t + plotH - (v / max) * plotH;
    i ? f.ctx.lineTo(x, y) : f.ctx.moveTo(x, y);
  });
  f.ctx.strokeStyle = rgba(lighten(last.color, 0.2), 1);
  f.ctx.lineWidth = 2.5;
  f.ctx.stroke();
}

function pie(f: Frame, inner: number): void {
  const s = f.series[0];
  const total = s.data.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const cx = f.w * 0.42;
  const cy = f.h * 0.52;
  const r = Math.min(f.w * 0.32, f.h * 0.4);
  let ang = -Math.PI / 2;
  s.data.forEach((v, i) => {
    const sweep = (Math.max(0, v) / total) * Math.PI * 2;
    const color = f.series[i] ? f.series[Math.min(i, f.series.length - 1)].color : shade(s.color, 0.5 + (i % 5) * 0.1);
    const tone = f.series.length > 1 ? f.series[Math.min(i, f.series.length - 1)].color : mix(s.color, i);
    f.ctx.beginPath();
    f.ctx.moveTo(cx, cy);
    f.ctx.arc(cx, cy, r, ang, ang + sweep);
    f.ctx.closePath();
    f.ctx.fillStyle = rgba(i === 0 && f.series.length === 1 ? s.color : tone, 1);
    if (f.series.length === 1) f.ctx.fillStyle = rgba(mix(s.color, i), 1);
    f.ctx.fill();
    if (inner) {
      f.ctx.beginPath();
      f.ctx.arc(cx, cy, r * inner, 0, Math.PI * 2);
      f.ctx.fillStyle = f.dark ? '#10141c' : '#ffffff';
      f.ctx.globalCompositeOperation = 'destination-out';
      f.ctx.fill();
      f.ctx.globalCompositeOperation = 'source-over';
    }
    const mid = ang + sweep / 2;
    f.hits.push({ index: i, datasetIndex: 0, x: cx + Math.cos(mid) * r * 0.65 - 12, y: cy + Math.sin(mid) * r * 0.65 - 12, w: 24, h: 24 });
    if (sweep > 0.25) {
      f.ctx.fillStyle = '#fff';
      f.ctx.font = `600 11px ${FONT}`;
      f.ctx.textAlign = 'center';
      f.ctx.fillText(short(f.labels[i], 10), cx + Math.cos(mid) * r * 0.68, cy + Math.sin(mid) * r * 0.68);
    }
    ang += sweep;
    void color;
  });
  if (inner) {
    f.ctx.fillStyle = f.text;
    f.ctx.font = `700 18px ${FONT}`;
    f.ctx.textAlign = 'center';
    f.ctx.textBaseline = 'middle';
    const headline = f.percent ? `${Math.round(s.data[s.data.length - 1] || 0)}%` : fmt(total);
    f.ctx.fillText(headline, cx, cy);
  }
}

function polar(f: Frame): void {
  const s = f.series[0];
  const max = Math.max(1, ...s.data);
  const cx = f.w / 2;
  const cy = f.h / 2 + 4;
  const r = Math.min(f.w, f.h) * 0.36;
  s.data.forEach((v, i) => {
    const a0 = -Math.PI / 2 + (i / s.data.length) * Math.PI * 2;
    const a1 = -Math.PI / 2 + ((i + 1) / s.data.length) * Math.PI * 2;
    f.ctx.beginPath();
    f.ctx.moveTo(cx, cy);
    f.ctx.arc(cx, cy, (Math.max(0, v) / max) * r, a0, a1);
    f.ctx.closePath();
    f.ctx.fillStyle = rgba(mix(s.color, i), 0.9);
    f.ctx.fill();
    f.hits.push({ index: i, datasetIndex: 0, x: cx + Math.cos((a0 + a1) / 2) * r * 0.5 - 10, y: cy + Math.sin((a0 + a1) / 2) * r * 0.5 - 10, w: 20, h: 20 });
  });
}

function radar(f: Frame): void {
  const n = f.labels.length;
  const cx = f.w / 2;
  const cy = f.h / 2 + 6;
  const r = Math.min(f.w, f.h) * 0.34;
  const max = Math.max(1, ...f.series.flatMap((s) => s.data));
  for (let ring = 1; ring <= 4; ring++) {
    f.ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (i % n) / n * Math.PI * 2;
      const x = cx + Math.cos(a) * r * (ring / 4);
      const y = cy + Math.sin(a) * r * (ring / 4);
      i ? f.ctx.lineTo(x, y) : f.ctx.moveTo(x, y);
    }
    f.ctx.strokeStyle = f.grid;
    f.ctx.stroke();
  }
  f.labels.forEach((label, i) => {
    const a = -Math.PI / 2 + i / n * Math.PI * 2;
    f.ctx.fillStyle = f.text;
    f.ctx.font = `500 11px ${FONT}`;
    f.ctx.textAlign = Math.cos(a) > 0.2 ? 'left' : Math.cos(a) < -0.2 ? 'right' : 'center';
    f.ctx.fillText(short(label, 12), cx + Math.cos(a) * (r + 14), cy + Math.sin(a) * (r + 14));
  });
  f.series.forEach((s, si) => {
    f.ctx.beginPath();
    s.data.forEach((v, i) => {
      const a = -Math.PI / 2 + i / n * Math.PI * 2;
      const rr = (v / max) * r;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      i ? f.ctx.lineTo(x, y) : f.ctx.moveTo(x, y);
      f.hits.push({ index: i, datasetIndex: si, x: x - 8, y: y - 8, w: 16, h: 16 });
    });
    f.ctx.closePath();
    f.ctx.fillStyle = rgba(s.color, 0.2);
    f.ctx.strokeStyle = rgba(s.color, 1);
    f.ctx.lineWidth = 2;
    f.ctx.fill();
    f.ctx.stroke();
  });
}

const RAINBOW: RGB[] = [[232, 76, 60], [242, 140, 40], [246, 208, 70], [92, 196, 96], [46, 186, 196], [47, 120, 230], [140, 80, 220]];
const PALETTE: RGB[] = [[232, 112, 58], [242, 176, 54], [88, 176, 112], [46, 150, 196], [47, 111, 214], [124, 92, 204], [214, 86, 120], [90, 104, 122], [32, 156, 138], [196, 92, 54]];

function gauge(f: Frame, meter: boolean): void {
  const s = f.series[0];
  const data = s?.data ?? [0];
  const value = f.percent ? data.reduce((a, b) => a + b, 0) / Math.max(1, data.length) : (data[data.length - 1] || 0);
  const max = f.percent ? 100 : Math.max(value, ...data, 1);
  const ratio = Math.max(0, Math.min(1, value / max));
  const cx = f.w / 2;
  const cy = f.h * 0.7;
  const r = Math.min(f.w * 0.36, f.h * 0.46);
  const start = Math.PI;
  const sweep = Math.PI;
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    if (meter && t0 > ratio) break;
    f.ctx.beginPath();
    f.ctx.strokeStyle = rgba(meter ? s.color : rainbowAt(t0), 1);
    f.ctx.lineWidth = 22;
    f.ctx.lineCap = 'butt';
    f.ctx.arc(cx, cy, r, start + sweep * t0, start + sweep * Math.min(t1, meter ? ratio : 1) + 0.015);
    f.ctx.stroke();
  }
  if (meter && ratio < 1) {
    f.ctx.beginPath();
    f.ctx.strokeStyle = rgba(s.color, 0.14);
    f.ctx.lineWidth = 22;
    f.ctx.arc(cx, cy, r, start + sweep * ratio, start + sweep);
    f.ctx.stroke();
  }
  const cap = (t: number, color: RGB) => {
    const a = start + sweep * t;
    f.ctx.beginPath();
    f.ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 11, 0, Math.PI * 2);
    f.ctx.fillStyle = rgba(color, 1);
    f.ctx.fill();
  };
  cap(0, meter ? s.color : RAINBOW[0]);
  cap(meter ? ratio : 1, meter ? s.color : RAINBOW[RAINBOW.length - 1]);
  const ang = start + sweep * ratio;
  f.ctx.beginPath();
  f.ctx.moveTo(cx, cy);
  f.ctx.lineTo(cx + Math.cos(ang) * (r - 20), cy + Math.sin(ang) * (r - 20));
  f.ctx.strokeStyle = f.dark ? '#f5f7fb' : '#1b2430';
  f.ctx.lineWidth = 3;
  f.ctx.lineCap = 'round';
  f.ctx.stroke();
  f.ctx.beginPath();
  f.ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  f.ctx.fillStyle = f.dark ? '#f5f7fb' : '#1b2430';
  f.ctx.fill();
  f.ctx.fillStyle = f.text;
  f.ctx.font = `700 ${Math.max(22, Math.round(r * 0.34))}px ${FONT}`;
  f.ctx.textAlign = 'center';
  f.ctx.textBaseline = 'middle';
  f.ctx.fillText(f.percent ? `${Math.round(value)}%` : fmt(value), cx, cy - r * 0.42);
  if (data.length > 1) {
    f.ctx.font = `600 12px ${FONT}`;
    f.ctx.textBaseline = 'middle';
    const left = f.percent ? `${Math.round(data[0])}%` : fmt(data[0]);
    const right = f.percent ? `${Math.round(data[data.length - 1])}%` : fmt(data[data.length - 1]);
    f.ctx.textAlign = 'right';
    f.ctx.fillText(`${short(f.labels[0] || 'Start', 10)}  ${left}`, cx - 16, cy + 8);
    f.ctx.textAlign = 'left';
    f.ctx.fillText(`${right}  ${short(f.labels[f.labels.length - 1] || 'Latest', 10)}`, cx + 16, cy + 8);
  }
  f.hits.push({ index: data.length - 1, datasetIndex: 0, x: cx - r, y: cy - r - 8, w: r * 2, h: r + 16 });
}

function rainbowAt(t: number): RGB {
  const x = Math.max(0, Math.min(0.999, t)) * (RAINBOW.length - 1);
  const i = Math.floor(x);
  const blend = x - i;
  const a = RAINBOW[i];
  const b = RAINBOW[Math.min(i + 1, RAINBOW.length - 1)];
  return [a[0] + (b[0] - a[0]) * blend, a[1] + (b[1] - a[1]) * blend, a[2] + (b[2] - a[2]) * blend];
}

function treemap(f: Frame): void {
  const items = f.series[0].data.map((v, i) => ({ v: Math.max(0, v), i })).filter((d) => d.v > 0).sort((a, b) => b.v - a.v);
  const total = items.reduce((a, b) => a + b.v, 0) || 1;
  const rects: { x: number; y: number; w: number; h: number; i: number }[] = [];
  split(items, 6, 6, f.w - 12, f.h - 12, rects);
  const valueOf = new Map(items.map((item) => [item.i, item.v]));
  rects.forEach((r) => {
    const value = valueOf.get(r.i) || 0;
    round(f.ctx, r.x + 2, r.y + 2, Math.max(0, r.w - 6), Math.max(0, r.h - 6), 4);
    f.ctx.fillStyle = rgba(PALETTE[r.i % PALETTE.length], 0.94);
    f.ctx.fill();
    if (r.w > 56 && r.h > 36) {
      f.ctx.fillStyle = '#fff';
      f.ctx.textAlign = 'left';
      f.ctx.textBaseline = 'top';
      f.ctx.font = `600 12px ${FONT}`;
      f.ctx.fillText(short(f.labels[r.i], Math.max(4, Math.floor(r.w / 8))), r.x + 10, r.y + 8);
      f.ctx.font = `700 14px ${FONT}`;
      f.ctx.fillText(fmt(value), r.x + 10, r.y + 24);
      if (r.h > 58) {
        f.ctx.font = `500 11px ${FONT}`;
        f.ctx.fillText(`${Math.round((value / total) * 100)}%`, r.x + 10, r.y + 42);
      }
    }
    f.hits.push({ index: r.i, datasetIndex: 0, x: r.x, y: r.y, w: r.w, h: r.h });
  });
}

function sankey(f: Frame): void {
  const left = f.labels.map((label, i) => ({ label, i, v: f.series.reduce((a, s) => a + (s.data[i] || 0), 0) })).filter((n) => n.v > 0);
  const right = f.series.map((s, si) => ({ label: s.label, si, v: s.data.reduce((a, b) => a + b, 0) })).filter((n) => n.v > 0);
  const leftSum = left.reduce((a, b) => a + b.v, 0) || 1;
  const rightSum = right.reduce((a, b) => a + b.v, 0) || 1;
  const top = 12;
  const height = f.h - 24;
  const x0 = 108;
  const nodeW = 12;
  const x1 = f.w - 128;
  const gapL = 6;
  const gapR = 6;
  let y = top;
  const leftPos = left.map((n) => {
    const h = Math.max(16, (n.v / leftSum) * (height - gapL * left.length));
    const p = { ...n, y, h };
    y += h + gapL;
    return p;
  });
  y = top;
  const rightPos = right.map((n) => {
    const h = Math.max(16, (n.v / rightSum) * (height - gapR * right.length));
    const p = { ...n, y, h };
    y += h + gapR;
    return p;
  });
  const usedL = leftPos.map(() => 0);
  const usedR = rightPos.map(() => 0);
  f.series.forEach((s, si) => {
    const rightNode = rightPos.find((n) => n.si === si);
    if (!rightNode) return;
    s.data.forEach((v, i) => {
      const leftNode = leftPos.find((n) => n.i === i);
      if (!leftNode || v <= 0) return;
      const lh = (v / leftSum) * (height - gapL * left.length);
      const rh = (v / rightSum) * (height - gapR * right.length);
      ribbon(f.ctx, x0 + nodeW, leftNode.y + usedL[leftPos.indexOf(leftNode)], Math.max(lh, 2), x1, rightNode.y + usedR[rightPos.indexOf(rightNode)], Math.max(rh, 2), rgba(PALETTE[i % PALETTE.length], 0.45));
      usedL[leftPos.indexOf(leftNode)] += lh;
      usedR[rightPos.indexOf(rightNode)] += rh;
      f.hits.push({ index: i, datasetIndex: si, x: x0 + nodeW, y: leftNode.y, w: x1 - x0 - nodeW, h: Math.max(lh, 10) });
    });
  });
  f.ctx.textBaseline = 'middle';
  f.ctx.font = `600 11px ${FONT}`;
  leftPos.forEach((n) => {
    round(f.ctx, x0, n.y, nodeW, n.h, 3);
    f.ctx.fillStyle = rgba(PALETTE[n.i % PALETTE.length], 1);
    f.ctx.fill();
    f.ctx.fillStyle = f.text;
    f.ctx.textAlign = 'right';
    f.ctx.fillText(`${short(n.label, 12)} ${Math.round((n.v / leftSum) * 100)}%`, x0 - 8, n.y + n.h / 2);
  });
  rightPos.forEach((n) => {
    round(f.ctx, x1, n.y, nodeW, n.h, 3);
    f.ctx.fillStyle = rgba(f.series[n.si].color, 1);
    f.ctx.fill();
    f.ctx.fillStyle = f.text;
    f.ctx.textAlign = 'left';
    f.ctx.fillText(`${short(n.label, 16)}  ${Math.round((n.v / rightSum) * 100)}%`, x1 + nodeW + 6, n.y + Math.min(14, n.h / 2));
  });
}

function sunburst(f: Frame): void {
  const cx = f.w * 0.42;
  const cy = f.h / 2;
  const r = Math.min(f.w, f.h) * 0.36;
  const totals = f.series.map((s) => s.data.reduce((a, b) => a + Math.max(0, b), 0));
  const grand = totals.reduce((a, b) => a + b, 0) || 1;
  let ang = -Math.PI / 2;
  f.series.forEach((s, si) => {
    const sweep = (totals[si] / grand) * Math.PI * 2;
    ring(f, cx, cy, r * 0.34, r * 0.62, ang + 0.012, ang + sweep - 0.012, s.color);
    let inner = ang;
    const sub = s.data.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    s.data.forEach((v, i) => {
      const part = (Math.max(0, v) / sub) * sweep;
      if (v > 0) ring(f, cx, cy, r * 0.66, r * 0.98, inner + 0.01, inner + part - 0.01, PALETTE[(si * 3 + i) % PALETTE.length]);
      const mid = inner + part / 2;
      f.hits.push({ index: i, datasetIndex: si, x: cx + Math.cos(mid) * r * 0.82 - 10, y: cy + Math.sin(mid) * r * 0.82 - 10, w: 20, h: 20 });
      if (part > 0.35) {
        const lx = cx + Math.cos(mid) * (r + 16);
        const ly = cy + Math.sin(mid) * (r + 16);
        f.ctx.strokeStyle = f.grid;
        f.ctx.beginPath();
        f.ctx.moveTo(cx + Math.cos(mid) * r, cy + Math.sin(mid) * r);
        f.ctx.lineTo(lx, ly);
        f.ctx.stroke();
        f.ctx.fillStyle = f.text;
        f.ctx.font = `500 10px ${FONT}`;
        f.ctx.textAlign = Math.cos(mid) >= 0 ? 'left' : 'right';
        f.ctx.textBaseline = 'middle';
        f.ctx.fillText(`${short(f.labels[i], 10)} ${Math.round((v / grand) * 100)}%`, lx + (Math.cos(mid) >= 0 ? 4 : -4), ly);
      }
      inner += part;
    });
    ang += sweep;
  });
  f.ctx.beginPath();
  f.ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  f.ctx.fillStyle = f.dark ? '#141922' : '#ffffff';
  f.ctx.fill();
  f.ctx.fillStyle = f.text;
  f.ctx.textAlign = 'center';
  f.ctx.textBaseline = 'middle';
  f.ctx.font = `700 16px ${FONT}`;
  f.ctx.fillText(fmt(grand), cx, cy - 6);
  f.ctx.font = `500 10px ${FONT}`;
  f.ctx.fillText('Total', cx, cy + 10);
}

function funnel(f: Frame): void {
  const rows = f.series[0].data.map((v, i) => ({ v: Math.max(0, v), i })).sort((a, b) => b.v - a.v);
  const max = rows[0]?.v || 1;
  const gap = 6;
  const h = (f.h - 16 - gap * Math.max(0, rows.length - 1)) / Math.max(rows.length, 1);
  rows.forEach((row, order) => {
    const w0 = 36 + (row.v / max) * (f.w * 0.62);
    const next = rows[order + 1]?.v ?? row.v * 0.72;
    const w1 = 36 + (next / max) * (f.w * 0.62);
    const y = 8 + order * (h + gap);
    const cx = f.w * 0.4;
    f.ctx.beginPath();
    f.ctx.moveTo(cx - w0 / 2, y);
    f.ctx.lineTo(cx + w0 / 2, y);
    f.ctx.lineTo(cx + w1 / 2, y + h);
    f.ctx.lineTo(cx - w1 / 2, y + h);
    f.ctx.closePath();
    f.ctx.fillStyle = rgba(PALETTE[order % PALETTE.length], 0.96);
    f.ctx.fill();
    f.ctx.fillStyle = '#fff';
    f.ctx.font = `600 12px ${FONT}`;
    f.ctx.textAlign = 'center';
    f.ctx.textBaseline = 'middle';
    f.ctx.fillText(short(f.labels[row.i], 16), cx, y + h / 2);
    f.ctx.fillStyle = f.text;
    f.ctx.textAlign = 'left';
    f.ctx.fillText(`${Math.round((row.v / max) * 100)}%`, cx + w0 / 2 + 12, y + h / 2);
    f.hits.push({ index: row.i, datasetIndex: 0, x: cx - w0 / 2, y, w: w0, h });
  });
}

function heatmap(f: Frame, calendar: boolean): void {
  const series = calendar && f.series.length === 1 ? f.series : f.series;
  const cols = f.labels.length;
  const rows = series.length;
  const pad = { l: rows > 1 ? 92 : 12, t: 22, r: 12, b: 28 };
  const cw = (f.w - pad.l - pad.r) / Math.max(cols, 1);
  const ch = (f.h - pad.t - pad.b) / Math.max(rows, 1);
  const max = Math.max(1, ...series.flatMap((s) => s.data));
  const ink: RGB = calendar ? [88, 62, 168] : [47, 111, 214];
  series.forEach((s, si) => {
    s.data.forEach((v, i) => {
      const x = pad.l + i * cw;
      const y = pad.t + si * ch;
      const t = Math.max(0, v) / max;
      round(f.ctx, x + 3, y + 3, Math.max(4, cw - 6), Math.max(4, ch - 6), 4);
      f.ctx.fillStyle = rgba(calendar ? ink : s.color, 0.08 + 0.9 * t);
      f.ctx.fill();
      if (cw > 28 && ch > 18) {
        f.ctx.fillStyle = t > 0.62 ? '#fff' : f.text;
        f.ctx.font = `600 10px ${FONT}`;
        f.ctx.textAlign = 'center';
        f.ctx.textBaseline = 'middle';
        f.ctx.fillText(fmt(v), x + cw / 2, y + ch / 2);
      }
      f.hits.push({ index: i, datasetIndex: si, x, y, w: cw, h: ch });
    });
    if (rows > 1) {
      f.ctx.fillStyle = f.text;
      f.ctx.font = `500 11px ${FONT}`;
      f.ctx.textAlign = 'right';
      f.ctx.textBaseline = 'middle';
      f.ctx.fillText(short(s.label, 14), pad.l - 8, pad.t + si * ch + ch / 2);
    }
  });
  f.labels.forEach((label, i) => labelX(f, label, pad.l + i * cw + cw / 2, pad.t + rows * ch + 4, cw));
}

function dots(f: Frame, bubble: boolean): void {
  const pad = { l: 46, r: 16, t: 16, b: 32 };
  const xs = f.series.length > 1 ? f.series[0].data : f.labels.map((_, i) => i);
  const ys = f.series.length > 1 ? f.series[1].data : f.series[0].data;
  const zs = f.series[2]?.data ?? ys;
  const maxX = Math.max(1, ...xs);
  const maxY = Math.max(1, ...ys);
  const maxZ = Math.max(1, ...zs);
  axis(f, pad, f.w - pad.l - pad.r, f.h - pad.t - pad.b, false, maxY, false);
  xs.forEach((x, i) => {
    const px = pad.l + ((x || 0) / maxX) * (f.w - pad.l - pad.r);
    const py = pad.t + (f.h - pad.t - pad.b) - ((ys[i] || 0) / maxY) * (f.h - pad.t - pad.b);
    const rad = bubble ? 10 + ((zs[i] || 0) / maxZ) * 26 : 6;
    const color = PALETTE[i % PALETTE.length];
    f.ctx.beginPath();
    f.ctx.arc(px, py, rad, 0, Math.PI * 2);
    f.ctx.fillStyle = rgba(color, bubble ? 0.82 : 0.95);
    f.ctx.fill();
    f.ctx.lineWidth = 2;
    f.ctx.strokeStyle = '#fff';
    f.ctx.stroke();
    if (bubble && rad > 16) {
      f.ctx.fillStyle = '#fff';
      f.ctx.font = `700 ${Math.max(10, Math.round(rad * 0.45))}px ${FONT}`;
      f.ctx.textAlign = 'center';
      f.ctx.textBaseline = 'middle';
      f.ctx.fillText(fmt(zs[i] || 0), px, py - 1);
      if (rad > 24) {
        f.ctx.font = `500 10px ${FONT}`;
        f.ctx.fillText(short(f.labels[i] || '', 10), px, py + 12);
      }
    }
    f.hits.push({ index: i, datasetIndex: 0, x: px - rad, y: py - rad, w: rad * 2, h: rad * 2 });
  });
}

function candles(f: Frame): void {
  const pad = { l: 46, r: 12, t: 16, b: 36 };
  const plotH = f.h - pad.t - pad.b;
  const n = f.labels.length;
  const rows = f.labels.map((_, i) => f.series.map((s) => s.data[i] || 0));
  const highs = rows.map((r) => Math.max(...r, 0));
  const lows = rows.map((r) => Math.min(...r));
  const max = Math.max(1, ...highs);
  const min = Math.min(0, ...lows);
  const span = max - min || 1;
  const gap = 8;
  const group = (f.w - pad.l - pad.r - gap * (n - 1)) / n;
  const yAt = (v: number) => pad.t + plotH - ((v - min) / span) * plotH;
  rows.forEach((r, i) => {
    const open = r[0] || 0;
    const close = r[r.length - 1] || 0;
    const x = pad.l + i * (group + gap) + group / 2;
    f.ctx.beginPath();
    f.ctx.moveTo(x, yAt(lows[i]));
    f.ctx.lineTo(x, yAt(highs[i]));
    f.ctx.strokeStyle = f.text;
    f.ctx.stroke();
    const top = yAt(Math.max(open, close));
    const h = Math.max(3, Math.abs(yAt(open) - yAt(close)));
    f.ctx.fillStyle = close >= open ? 'rgba(15,138,95,0.9)' : 'rgba(198,40,69,0.9)';
    f.ctx.fillRect(x - 6, top, 12, h);
    f.hits.push({ index: i, datasetIndex: 0, x: x - 8, y: yAt(highs[i]), w: 16, h: yAt(lows[i]) - yAt(highs[i]) });
    labelX(f, f.labels[i], x, pad.t + plotH + 8, group);
  });
}

function boxplot(f: Frame): void {
  const samples = f.series.length > 1
    ? f.labels.map((_, i) => f.series.map((s) => s.data[i] || 0))
    : [f.series[0].data.slice()];
  const pad = { l: 46, r: 12, t: 16, b: 36 };
  const all = samples.flat();
  const max = Math.max(1, ...all);
  const plotH = f.h - pad.t - pad.b;
  const group = (f.w - pad.l - pad.r) / samples.length;
  samples.forEach((sample, i) => {
    const q = quartile(sample);
    const y = (v: number) => pad.t + plotH - (v / max) * plotH;
    const x = pad.l + i * group + group / 2;
    f.ctx.strokeStyle = f.text;
    f.ctx.beginPath();
    f.ctx.moveTo(x, y(q.min)); f.ctx.lineTo(x, y(q.max));
    f.ctx.moveTo(x - 8, y(q.min)); f.ctx.lineTo(x + 8, y(q.min));
    f.ctx.moveTo(x - 8, y(q.max)); f.ctx.lineTo(x + 8, y(q.max));
    f.ctx.stroke();
    f.ctx.fillStyle = rgba(f.series[0].color, 0.35);
    f.ctx.strokeStyle = rgba(f.series[0].color, 1);
    f.ctx.lineWidth = 1.5;
    f.ctx.fillRect(x - 14, y(q.q3), 28, Math.max(2, y(q.q1) - y(q.q3)));
    f.ctx.strokeRect(x - 14, y(q.q3), 28, Math.max(2, y(q.q1) - y(q.q3)));
    f.ctx.beginPath();
    f.ctx.moveTo(x - 14, y(q.mid)); f.ctx.lineTo(x + 14, y(q.mid));
    f.ctx.stroke();
    f.hits.push({ index: Math.min(i, f.labels.length - 1), datasetIndex: 0, x: x - 16, y: y(q.max), w: 32, h: y(q.min) - y(q.max) });
    labelX(f, f.series.length > 1 ? f.labels[i] : f.series[0].label, x, pad.t + plotH + 8, group);
  });
}

function violin(f: Frame): void {
  const sample = f.series.length > 1 ? f.series[0].data.map((_, i) => f.series.map((s) => s.data[i] || 0)) : [f.series[0].data.slice()];
  const pad = { l: 20, t: 16, b: 32 };
  const max = Math.max(1, ...sample.flat());
  const plotH = f.h - pad.t - pad.b;
  const group = (f.w - 40) / sample.length;
  sample.forEach((values, i) => {
    const bins = 8;
    const counts = Array(bins).fill(0);
    values.forEach((v) => { const b = Math.min(bins - 1, Math.floor((v / max) * (bins - 0.001))); counts[b]++; });
    const peak = Math.max(1, ...counts);
    const x = 20 + i * group + group / 2;
    f.ctx.beginPath();
    counts.forEach((c, b) => {
      const y = pad.t + plotH - ((b + 0.5) / bins) * plotH;
      const w = (c / peak) * (group * 0.42);
      b ? f.ctx.lineTo(x + w, y) : f.ctx.moveTo(x + w, y);
    });
    for (let b = counts.length - 1; b >= 0; b--) {
      const y = pad.t + plotH - ((b + 0.5) / bins) * plotH;
      f.ctx.lineTo(x - (counts[b] / peak) * (group * 0.42), y);
    }
    f.ctx.closePath();
    f.ctx.fillStyle = rgba(f.series[0].color, 0.45);
    f.ctx.fill();
    f.hits.push({ index: Math.min(i, f.labels.length - 1), datasetIndex: 0, x: x - group / 2, y: pad.t, w: group, h: plotH });
  });
}

function histogram(f: Frame): void {
  const data = f.series[0].data.slice();
  const lo = Math.min(...data);
  const hi = Math.max(...data);
  const bins = 8;
  const step = (hi - lo) / bins || 1;
  const counts = Array(bins).fill(0);
  data.forEach((v) => { let b = Math.floor((v - lo) / step); if (b >= bins) b = bins - 1; if (b < 0) b = 0; counts[b]++; });
  const labels = counts.map((_, i) => fmt(lo + i * step));
  const framed: Frame = { ...f, labels, series: [{ label: 'Count', data: counts, color: f.series[0].color }], hits: f.hits };
  bars(framed, 'column');
}

function pareto(f: Frame): void {
  const rows = f.series[0].data.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  const labels = rows.map((r) => f.labels[r.i]);
  const values = rows.map((r) => r.v);
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const drawn: Hit[] = [];
  bars({ ...f, labels, series: [{ ...f.series[0], data: values }], hits: drawn }, 'column');
  drawn.forEach((hit) => f.hits.push({ ...hit, index: rows[hit.index]?.i ?? hit.index }));
  const pad = { l: 46, r: 16, t: 14, b: 36 };
  const plotW = f.w - pad.l - pad.r;
  const plotH = f.h - pad.t - pad.b;
  const n = values.length;
  const gap = 10;
  const group = (plotW - gap * Math.max(0, n - 1)) / n;
  let run = 0;
  f.ctx.beginPath();
  values.forEach((v, i) => {
    run += v;
    const x = pad.l + i * (group + gap) + group / 2;
    const y = pad.t + plotH - (run / total) * plotH;
    i ? f.ctx.lineTo(x, y) : f.ctx.moveTo(x, y);
    f.hits.push({ index: rows[i].i, datasetIndex: 0, x: x - 6, y: y - 6, w: 12, h: 12 });
  });
  f.ctx.strokeStyle = f.dark ? '#fbbf24' : '#b45309';
  f.ctx.lineWidth = 2;
  f.ctx.stroke();
}

function marimekko(f: Frame): void {
  const totals = f.labels.map((_, i) => f.series.reduce((a, s) => a + (s.data[i] || 0), 0));
  const grand = totals.reduce((a, b) => a + b, 0) || 1;
  let x = 8;
  const top = 12;
  const height = f.h - 40;
  totals.forEach((total, i) => {
    const w = (total / grand) * (f.w - 16);
    let y = top + height;
    f.series.forEach((s, si) => {
      const h = ((s.data[i] || 0) / (total || 1)) * height;
      y -= h;
      f.ctx.fillStyle = rgba(s.color, 0.9);
      f.ctx.fillRect(x, y, Math.max(0, w - 3), h);
      f.hits.push({ index: i, datasetIndex: si, x, y, w, h });
    });
    labelX(f, f.labels[i], x + w / 2, top + height + 8, w);
    x += w;
  });
}

function tree(f: Frame): void {
  const root = f.series[0]?.label || 'Total';
  const n = f.labels.length;
  f.ctx.strokeStyle = f.grid;
  f.ctx.lineWidth = 1.5;
  f.ctx.beginPath();
  f.ctx.moveTo(f.w / 2, 58);
  f.ctx.lineTo(f.w / 2, 92);
  f.ctx.moveTo(40, 92);
  f.ctx.lineTo(f.w - 40, 92);
  f.ctx.stroke();
  node(f, root, f.w / 2 - 60, 16, 120, 36, 0, 0);
  f.labels.forEach((label, i) => {
    const x = 24 + i * ((f.w - 48) / n);
    f.ctx.beginPath();
    f.ctx.moveTo(x + 40, 92);
    f.ctx.lineTo(x + 40, 120);
    f.ctx.stroke();
    node(f, `${short(label, 12)}`, x, 120, 80, 44, i, 0);
  });
}

function network(f: Frame): void {
  const cx = f.w / 2;
  const cy = f.h / 2;
  const r = Math.min(f.w, f.h) * 0.34;
  const max = Math.max(1, ...f.series[0].data);
  f.labels.forEach((label, i) => {
    const a = -Math.PI / 2 + (i / f.labels.length) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    f.ctx.beginPath();
    f.ctx.moveTo(cx, cy);
    f.ctx.lineTo(x, y);
    f.ctx.strokeStyle = rgba(f.series[0].color, 0.35);
    f.ctx.stroke();
    const rad = 10 + ((f.series[0].data[i] || 0) / max) * 16;
    f.ctx.beginPath();
    f.ctx.arc(x, y, rad, 0, Math.PI * 2);
    f.ctx.fillStyle = rgba(mix(f.series[0].color, i), 1);
    f.ctx.fill();
    f.ctx.fillStyle = '#fff';
    f.ctx.font = `600 10px ${FONT}`;
    f.ctx.textAlign = 'center';
    f.ctx.fillText(short(label, 8), x, y + 3);
    f.hits.push({ index: i, datasetIndex: 0, x: x - rad, y: y - rad, w: rad * 2, h: rad * 2 });
  });
  f.ctx.beginPath();
  f.ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  f.ctx.fillStyle = rgba(f.series[0].color, 1);
  f.ctx.fill();
  f.ctx.fillStyle = '#fff';
  f.ctx.font = `700 10px ${FONT}`;
  f.ctx.textAlign = 'center';
  f.ctx.fillText('Total', cx, cy + 3);
}

function chord(f: Frame): void {
  const values = f.series[0].data.map((v) => Math.max(0, v));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const cx = f.w / 2;
  const cy = f.h / 2;
  const r = Math.min(f.w, f.h) * 0.36;
  let ang = -Math.PI / 2;
  const arcs = values.map((v, i) => {
    const sweep = (v / total) * Math.PI * 2 * 0.86;
    const item = { i, start: ang, end: ang + Math.max(sweep, 0.05), v };
    ang += Math.max(sweep, 0.05) + (Math.PI * 2 * 0.14) / values.length;
    return item;
  });
  const hub = arcs.reduce((a, b) => (a.v >= b.v ? a : b));
  arcs.forEach((a) => {
    if (a === hub) return;
    const a1 = (a.start + a.end) / 2;
    const a2 = (hub.start + hub.end) / 2;
    f.ctx.beginPath();
    f.ctx.moveTo(cx + Math.cos(a1) * (r - 16), cy + Math.sin(a1) * (r - 16));
    f.ctx.quadraticCurveTo(cx, cy, cx + Math.cos(a2) * (r - 16), cy + Math.sin(a2) * (r - 16));
    f.ctx.strokeStyle = rgba(mix(f.series[0].color, a.i), 0.45);
    f.ctx.lineWidth = Math.max(2, (a.v / total) * 28);
    f.ctx.stroke();
  });
  arcs.forEach((a) => {
    f.ctx.beginPath();
    f.ctx.arc(cx, cy, r, a.start, a.end);
    f.ctx.strokeStyle = rgba(mix(f.series[0].color, a.i), 1);
    f.ctx.lineWidth = 12;
    f.ctx.stroke();
    const mid = (a.start + a.end) / 2;
    f.ctx.fillStyle = f.text;
    f.ctx.font = `500 11px ${FONT}`;
    f.ctx.textAlign = 'center';
    f.ctx.fillText(short(f.labels[a.i], 10), cx + Math.cos(mid) * (r + 18), cy + Math.sin(mid) * (r + 18));
    f.hits.push({ index: a.i, datasetIndex: 0, x: cx + Math.cos(mid) * r - 10, y: cy + Math.sin(mid) * r - 10, w: 20, h: 20 });
  });
}

function cloud(f: Frame): void {
  const rows = f.series[0].data.map((v, i) => ({ v: Math.max(0, v), i })).sort((a, b) => b.v - a.v);
  const max = rows[0]?.v || 1;
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  rows.forEach((row) => {
    const size = 12 + (row.v / max) * 28;
    f.ctx.font = `700 ${size}px ${FONT}`;
    const text = short(f.labels[row.i], 16);
    const w = f.ctx.measureText(text).width;
    const h = size;
    let t = 0;
    let x = 0;
    let y = 0;
    for (let n = 0; n < 500; n++) {
      x = f.w / 2 + Math.cos(t) * t * 3 - w / 2;
      y = f.h / 2 + Math.sin(t) * t * 2.2 - h / 2;
      t += 0.35;
      if (x < 4 || y < 4 || x + w > f.w - 4 || y + h > f.h - 4) continue;
      if (placed.every((p) => x > p.x + p.w || x + w < p.x || y > p.y + p.h || y + h < p.y)) break;
    }
    placed.push({ x, y, w, h });
    f.ctx.fillStyle = rgba(mix(f.series[0].color, row.i), 0.95);
    f.ctx.textAlign = 'left';
    f.ctx.textBaseline = 'top';
    f.ctx.fillText(text, x, y);
    f.hits.push({ index: row.i, datasetIndex: 0, x, y, w, h });
  });
}

function axis(f: Frame, pad: Pad, plotW: number, plotH: number, horizontal: boolean, max: number, center: boolean, asPercent = false): void {
  f.ctx.strokeStyle = f.grid;
  f.ctx.fillStyle = f.text;
  f.ctx.font = `500 11px ${FONT}`;
  f.ctx.lineWidth = 1;
  const ticks = 4;
  const percent = f.percent || asPercent;
  for (let t = 0; t <= ticks; t++) {
    const value = center ? (max / ticks) * (t - ticks / 2) : (max / ticks) * t;
    if (horizontal && !center) {
      const x = pad.l + (t / ticks) * plotW;
      f.ctx.beginPath(); f.ctx.moveTo(x, pad.t); f.ctx.lineTo(x, pad.t + plotH); f.ctx.stroke();
      f.ctx.textAlign = 'center';
      f.ctx.textBaseline = 'top';
      f.ctx.fillText(percent ? `${Math.round(value)}%` : fmt(value), x, pad.t + plotH + 6);
    } else if (!horizontal) {
      const y = pad.t + plotH - (t / ticks) * plotH;
      f.ctx.beginPath(); f.ctx.moveTo(pad.l, y); f.ctx.lineTo(pad.l + plotW, y); f.ctx.stroke();
      f.ctx.textAlign = 'right';
      f.ctx.textBaseline = 'middle';
      f.ctx.fillText(percent ? `${Math.round(value)}%` : fmt(value), pad.l - 6, y);
    }
  }
}

function split(items: { v: number; i: number }[], x: number, y: number, w: number, h: number, out: { x: number; y: number; w: number; h: number; i: number }[]): void {
  if (!items.length || w < 4 || h < 4) return;
  if (items.length === 1) { out.push({ x, y, w, h, i: items[0].i }); return; }
  const total = items.reduce((a, b) => a + b.v, 0) || 1;
  let acc = 0;
  let cut = 1;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i].v;
    cut = i + 1;
    if (acc >= total / 2) break;
  }
  const frac = items.slice(0, cut).reduce((a, b) => a + b.v, 0) / total;
  if (w >= h) {
    split(items.slice(0, cut), x, y, w * frac, h, out);
    split(items.slice(cut), x + w * frac, y, w * (1 - frac), h, out);
  } else {
    split(items.slice(0, cut), x, y, w, h * frac, out);
    split(items.slice(cut), x, y + h * frac, w, h * (1 - frac), out);
  }
}

function ring(f: Frame, cx: number, cy: number, r0: number, r1: number, a0: number, a1: number, color: RGB): void {
  f.ctx.beginPath();
  f.ctx.arc(cx, cy, r1, a0, a1);
  f.ctx.arc(cx, cy, r0, a1, a0, true);
  f.ctx.closePath();
  f.ctx.fillStyle = rgba(color, 0.92);
  f.ctx.fill();
}

function ribbon(ctx: CanvasRenderingContext2D, x1: number, y1: number, h1: number, x2: number, y2: number, h2: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.bezierCurveTo((x1 + x2) / 2, y1, (x1 + x2) / 2, y2, x2, y2);
  ctx.lineTo(x2, y2 + h2);
  ctx.bezierCurveTo((x1 + x2) / 2, y2 + h2, (x1 + x2) / 2, y1 + h1, x1, y1 + h1);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function node(f: Frame, text: string, x: number, y: number, w: number, h: number, index: number, datasetIndex: number): void {
  round(f.ctx, x, y, w, h, 8);
  f.ctx.fillStyle = rgba(f.series[0].color, 0.9);
  f.ctx.fill();
  f.ctx.fillStyle = '#fff';
  f.ctx.font = `600 11px ${FONT}`;
  f.ctx.textAlign = 'center';
  f.ctx.textBaseline = 'middle';
  f.ctx.fillText(text, x + w / 2, y + h / 2);
  f.hits.push({ index, datasetIndex, x, y, w, h });
}

function valueText(f: Frame, text: string, x: number, y: number, color: string, align: CanvasTextAlign): void {
  f.ctx.fillStyle = color;
  f.ctx.font = `600 11px ${FONT}`;
  f.ctx.textAlign = align;
  f.ctx.textBaseline = 'middle';
  f.ctx.fillText(text, x, y);
}

function labelX(f: Frame, text: string, x: number, y: number, slot: number): void {
  if (slot < 18) return;
  f.ctx.fillStyle = f.text;
  f.ctx.font = `500 11px ${FONT}`;
  f.ctx.textAlign = 'center';
  f.ctx.textBaseline = 'top';
  f.ctx.fillText(short(text, Math.max(4, Math.floor(slot / 7))), x, y);
}
function labelY(f: Frame, text: string, x: number, y: number): void {
  f.ctx.fillStyle = f.text;
  f.ctx.font = `500 11px ${FONT}`;
  f.ctx.textAlign = 'right';
  f.ctx.textBaseline = 'middle';
  f.ctx.fillText(short(text, 16), x, y);
}
function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
function quartile(values: number[]): { min: number; q1: number; mid: number; q3: number; max: number } {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const q = (p: number) => {
    if (!s.length) return 0;
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return s[lo] * (1 - (i - lo)) + s[hi] * (i - lo);
  };
  return { min: s[0] ?? 0, q1: q(0.25), mid: q(0.5), q3: q(0.75), max: s[s.length - 1] ?? 0 };
}
function mix(color: RGB, i: number): RGB {
  const shift = (i % 6) * 28;
  return [(color[0] + shift) % 255, (color[1] + shift * 2) % 255, (color[2] + 40 + shift) % 255];
}
function fmt(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return `${value < 0 ? '-' : ''}${abs >= 10000 ? Math.round(abs / 1000) : Math.round(abs / 100) / 10}k`;
  return `${Math.round(value)}`;
}
function short(text: string, n: number): string { return text.length > n ? text.slice(0, n - 1) + '…' : text; }
function parseRgb(value: string): RGB {
  const parts = value.match(/[\d.]+/g);
  return parts && parts.length >= 3 ? [+parts[0], +parts[1], +parts[2]] : [47, 111, 237];
}
function rgba(c: RGB, alpha: number): string { return `rgba(${clamp(c[0])},${clamp(c[1])},${clamp(c[2])},${alpha})`; }
function lighten(c: RGB, amount: number): RGB { return [c[0] + (255 - c[0]) * amount, c[1] + (255 - c[1]) * amount, c[2] + (255 - c[2]) * amount]; }
function shade(c: RGB, amount: number): RGB { return [c[0] * amount, c[1] * amount, c[2] * amount]; }
function clamp(n: number): number { return Math.max(0, Math.min(255, Math.round(n))); }
interface Pad { l: number; r: number; t: number; b: number; }
