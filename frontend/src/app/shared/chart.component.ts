import { AfterViewInit, Component, ElementRef, OnDestroy, effect, inject, input, output, viewChild } from '@angular/core';
import { Chart, ChartConfiguration, ChartType, registerables } from 'chart.js';
import { statusTone } from '../core/format';
import { ThemeService } from '../core/theme.service';
import { FALLBACK_CHART_COLOR, resolveCssColor } from './css-color';

Chart.register(...registerables);

/** Categorical palette. The colours come from the active theme (--rd-chart-1…10 in styles.scss). */
export const CHART_COLORS = Array.from({ length: 10 }, (_, i) => `var(--rd-chart-${i + 1})`);

/** Status colours for doughnut/pie slices whose labels are statuses (green = good, red = bad, amber = warning). */
const SEMANTIC_COLORS = { good: 'var(--rd-chart-good)', bad: 'var(--rd-chart-bad)', warn: 'var(--rd-chart-warn)', info: 'var(--rd-chart-info)' } as const;

/** Adds transparency to a resolved colour (rgb()/rgba() or #rrggbb); other formats are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  if (/^#[0-9a-f]{6}$/i.test(color)) return color + Math.round(alpha * 255).toString(16).padStart(2, '0');
  return color;
}

export interface ChartSeries {
  label: string;
  data: number[];
  color?: string;
  type?: 'bar' | 'line';
  fill?: boolean;
}

/** Thin, theme-aware Chart.js wrapper. Re-renders when inputs or the theme change. */
@Component({
  selector: 'app-chart',
  template: `<div class="chart-box" [style.height.px]="height()"><canvas #canvas role="img" [attr.aria-label]="ariaLabel()"></canvas></div>`,
  styles: [`.chart-box { position: relative; width: 100%; }`],
})
export class ChartComponent implements AfterViewInit, OnDestroy {
  private readonly theme = inject(ThemeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly type = input<ChartType>('bar');
  readonly labels = input<string[]>([]);
  readonly series = input<ChartSeries[]>([]);
  readonly height = input(260);
  readonly horizontal = input(false);
  readonly stacked = input(false);
  readonly money = input(false);
  readonly legend = input<boolean | null>(null);
  readonly ariaLabel = input('Chart');
  readonly clickable = input(false);
  readonly percent = input(false);
  /** Draws the series in, then replays that motion so the chart keeps moving. */
  readonly live = input(false);
  /** Emitted when the user clicks a bar / slice / point. */
  readonly pointClick = output<{ index: number; datasetIndex: number }>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart;
  private ready = false;
  private observer?: ResizeObserver;
  private waitFrame = 0;
  /** Width/height of the chart area at the last draw; a change (e.g. its tab becomes visible again) redraws it. */
  private drawnSize = '';
  private liveTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    effect(() => {
      // Track every input + theme so the chart re-renders.
      this.type(); this.labels(); this.series(); this.horizontal(); this.stacked(); this.money(); this.legend(); this.percent(); this.live(); this.theme.active(); this.theme.isDark(); this.theme.version();
      if (this.ready) this.render();
    });
  }

  ngAfterViewInit(): void {
    this.ready = true;
    if (typeof ResizeObserver !== 'undefined') {
      // Charts inside tabs are attached to the page after they are created, and can be hidden and shown again.
      this.observer = new ResizeObserver(() => {
        const size = this.sizeKey();
        if (size !== this.drawnSize && size !== '0x0') this.render();
      });
      this.observer.observe(this.host.nativeElement);
    }
    this.render();
  }

  ngOnDestroy(): void {
    this.stopLive();
    this.observer?.disconnect();
    if (this.waitFrame) cancelAnimationFrame(this.waitFrame);
    this.chart?.destroy();
  }

  private sizeKey(): string {
    const r = this.host.nativeElement.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
  }

  private render(): void {
    // Theme colours can only be read once the chart is on the page: wait for that instead of drawing black.
    if (!this.host.nativeElement.isConnected) {
      if (!this.waitFrame && typeof requestAnimationFrame !== 'undefined') {
        this.waitFrame = requestAnimationFrame(() => { this.waitFrame = 0; if (this.ready) this.render(); });
      }
      return;
    }
    this.drawnSize = this.sizeKey();
    this.stopLive();
    this.chart?.destroy();
    // Canvas cannot use CSS variables, so theme colours are resolved here; charts re-render when the theme changes.
    const css = this.cssColors();
    const text = css('var(--rd-chart-text)');
    const grid = css('var(--rd-chart-grid)');
    const type = this.type();
    const circular = type === 'doughnut' || type === 'pie' || type === 'polarArea';
    const money = this.money();
    const fmt = (v: number | string) => {
      const n = Number(v);
      if (this.percent()) return `${n}%`;
      if (!money) return Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${n}`;
      return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`;
    };

    const datasets = this.series().map((s, i) => {
      const color = css(s.color ?? CHART_COLORS[i % CHART_COLORS.length]);
      if (circular) {
        // Status-like labels get semantic colours (green = good, red = bad, amber = warning); others use the palette.
        const labels = this.labels();
        const semantic = (l: string, j: number) => { const tone = statusTone(l); return css(tone === 'neutral' ? CHART_COLORS[j % CHART_COLORS.length] : SEMANTIC_COLORS[tone]); };
        return { label: s.label, data: s.data, backgroundColor: s.data.map((_, j) => semantic(String(labels[j] ?? ''), j)), borderColor: css('var(--rd-surface)'), borderWidth: 2 };
      }
      const isLine = (s.type ?? type) === 'line';
      const liveLine = isLine && this.live();
      return {
        type: (s.type ?? undefined) as 'bar' | 'line' | undefined,
        label: s.label,
        data: s.data,
        backgroundColor: liveLine
          ? (ctx: { chart: Chart }) => this.lineFill(ctx.chart, color)
          : isLine ? withAlpha(color, 0.13) : color,
        borderColor: color,
        borderWidth: isLine ? (liveLine ? 3 : 2.5) : 0,
        borderRadius: isLine ? 0 : 6,
        maxBarThickness: 36,
        tension: liveLine ? 0.42 : 0.35,
        fill: liveLine || (s.fill ?? false),
        pointRadius: liveLine ? (pt: { dataIndex: number; dataset: { data: unknown[] } }) => pt.dataIndex === pt.dataset.data.length - 1 ? 5 : 3 : isLine ? 3 : 0,
        pointHoverRadius: liveLine ? 7 : 5,
        pointBackgroundColor: color,
        pointBorderColor: css('var(--rd-surface)'),
        pointBorderWidth: liveLine ? 2 : 0,
      };
    });

    const config: ChartConfiguration = {
      type,
      data: { labels: this.labels(), datasets: datasets as ChartConfiguration['data']['datasets'] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: this.horizontal() ? 'y' : 'x',
        animation: this.live() && !this.reducedMotion() ? { duration: 1200, easing: 'easeOutQuart' } : { duration: 400 },
        animations: this.live() && !this.reducedMotion() ? {
          y: { type: 'number', easing: 'easeOutQuart', duration: 900, delay: (ctx: { type?: string; dataIndex?: number; datasetIndex?: number }) => ctx.type === 'data' ? (ctx.dataIndex ?? 0) * 55 + (ctx.datasetIndex ?? 0) * 90 : 0 },
        } : undefined,
        interaction: { mode: circular ? 'nearest' : 'index', intersect: false },
        onClick: (_evt: unknown, elements: { index: number; datasetIndex: number }[]) => {
          if (this.clickable() && elements.length) this.pointClick.emit({ index: elements[0].index, datasetIndex: elements[0].datasetIndex });
        },
        onHover: (evt: { native?: { target?: EventTarget | null } }, elements: unknown[]) => {
          const target = evt.native?.target as HTMLElement | undefined;
          if (target) target.style.cursor = this.clickable() && elements.length ? 'pointer' : 'default';
        },
        plugins: {
          legend: {
            display: this.legend() ?? (circular || this.series().length > 1),
            position: circular ? 'right' : 'top',
            align: 'end',
            labels: { color: text, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { family: 'Inter', size: 11.5 } },
          },
          tooltip: {
            backgroundColor: css('var(--rd-chart-tooltip)'),
            titleColor: css('var(--rd-chart-tooltip-text)'),
            bodyColor: css('var(--rd-chart-tooltip-text)'),
            footerColor: css('var(--rd-chart-tooltip-text)'),
            padding: 10,
            cornerRadius: 8,
            titleFont: { family: 'Inter', weight: 600 },
            bodyFont: { family: 'Inter' },
            callbacks: money ? { label: (ctx) => `${ctx.dataset.label}: ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(ctx.raw))}` } : {},
          },
        },
        cutout: type === 'doughnut' ? '68%' : undefined,
        scales: circular ? {} : {
          x: { stacked: this.stacked(), grid: { display: this.horizontal(), color: grid }, border: { display: false }, ticks: { color: text, font: { family: 'Inter', size: 11 }, ...(this.horizontal() ? { callback: (v: number | string) => fmt(v) } : { autoSkip: true, maxRotation: 40 }) } },
          y: {
            stacked: this.stacked(),
            grid: { display: !this.horizontal(), color: grid },
            border: { display: false },
            ticks: {
              color: text,
              font: { family: 'Inter', size: 11 },
              callback: this.horizontal()
                ? function (this: { getLabelForValue(v: number): string }, v) { const l = this.getLabelForValue(Number(v)); return l.length > 22 ? l.slice(0, 21) + '…' : l; }
                : (v) => fmt(v),
            },
          },
        },
      } as ChartConfiguration['options'],
    };
    this.chart = new Chart(this.canvas().nativeElement, config);
    this.startLive();
  }

  /** Soft top-to-bottom wash under a live line. Falls back until the chart area exists. */
  private lineFill(chart: Chart, color: string): CanvasGradient | string {
    const area = chart.chartArea;
    if (!area) return withAlpha(color, 0.16);
    const wash = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    wash.addColorStop(0, withAlpha(color, 0.38));
    wash.addColorStop(1, withAlpha(color, 0.02));
    return wash;
  }

  private reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Replays the draw so a live chart keeps moving without changing the figures. */
  private startLive(): void {
    this.stopLive();
    if (!this.live() || this.reducedMotion()) return;
    this.liveTimer = setInterval(() => {
      const chart = this.chart as (Chart & { reset?: () => void }) | undefined;
      if (!chart || typeof chart.reset !== 'function') return;
      chart.reset();
      chart.update();
    }, 7000);
  }

  private stopLive(): void {
    clearInterval(this.liveTimer);
    this.liveTimer = undefined;
  }

  /** Resolves CSS colours (including var(--…) theme tokens) as they apply at this chart's position in the page. */
  private cssColors(): (value: string) => string {
    const cache = new Map<string, string>();
    return (value) => {
      let resolved = cache.get(value);
      if (resolved === undefined) {
        resolved = resolveCssColor(this.host.nativeElement, value) ?? FALLBACK_CHART_COLOR;
        cache.set(value, resolved);
      }
      return resolved;
    };
  }
}
