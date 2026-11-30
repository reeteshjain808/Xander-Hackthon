import { AfterViewInit, Component, ElementRef, OnDestroy, effect, inject, input, output, viewChild } from '@angular/core';
import { Chart, ChartConfiguration, ChartType, registerables } from 'chart.js';
import { statusTone } from '../core/format';
import { PreferencesService } from '../core/preferences.service';

Chart.register(...registerables);

/** Categorical palette (validated for contrast on light and dark surfaces). */
export const CHART_COLORS = ['#6d5dfc', '#14b8a6', '#f59e0b', '#ef4472', '#3b82f6', '#8b5cf6', '#22c55e', '#f97316', '#06b6d4', '#a855f7'];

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
  private readonly prefs = inject(PreferencesService);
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
  /** Emitted when the user clicks a bar / slice / point. */
  readonly pointClick = output<{ index: number; datasetIndex: number }>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart;
  private ready = false;

  constructor() {
    effect(() => {
      // Track every input + theme so the chart re-renders.
      this.type(); this.labels(); this.series(); this.horizontal(); this.stacked(); this.money(); this.legend(); this.percent(); this.prefs.isDark();
      if (this.ready) this.render();
    });
  }

  ngAfterViewInit(): void {
    this.ready = true;
    this.render();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  private render(): void {
    this.chart?.destroy();
    const dark = this.prefs.isDark();
    const text = dark ? '#aeb3cf' : '#5f6480';
    const grid = dark ? 'rgba(255,255,255,0.07)' : 'rgba(20,24,60,0.07)';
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
      const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
      if (circular) {
        // Status-like labels get semantic colours (green = good, red = bad, amber = warning); others use the palette.
        const labels = this.labels();
        const semantic = (l: string, j: number) => ({ good: '#14b8a6', bad: '#ef4472', warn: '#f59e0b', info: '#3b82f6', neutral: CHART_COLORS[j % CHART_COLORS.length] })[statusTone(l)];
        return { label: s.label, data: s.data, backgroundColor: s.data.map((_, j) => semantic(String(labels[j] ?? ''), j)), borderColor: dark ? '#171b2e' : '#fff', borderWidth: 2 };
      }
      const isLine = (s.type ?? type) === 'line';
      return {
        type: (s.type ?? undefined) as 'bar' | 'line' | undefined,
        label: s.label,
        data: s.data,
        backgroundColor: isLine ? color + '22' : color,
        borderColor: color,
        borderWidth: isLine ? 2.5 : 0,
        borderRadius: isLine ? 0 : 6,
        maxBarThickness: 36,
        tension: 0.35,
        fill: s.fill ?? false,
        pointRadius: isLine ? 3 : 0,
        pointHoverRadius: 5,
      };
    });

    const config: ChartConfiguration = {
      type,
      data: { labels: this.labels(), datasets: datasets as ChartConfiguration['data']['datasets'] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: this.horizontal() ? 'y' : 'x',
        animation: { duration: 400 },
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
            backgroundColor: dark ? '#262b45' : '#1b1e2e',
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
  }
}
