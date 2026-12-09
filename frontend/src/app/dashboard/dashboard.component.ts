import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { CHART_PRESETS, ChartBoard, ChartSettingsService, ChartSource, ChartVisual, buildChartBoard, metricById } from '../core/chart-settings';
import { AuthService } from '../core/auth.service';
import { ClockService } from '../core/clock.service';
import { encodeQuery, relativeTime } from '../core/format';
import { DashboardCard, DashboardSummary, FilterSpec, ReportRun } from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { AiStatusService, errorMessage } from '../core/services';
import { ChartBars3dComponent } from '../shared/chart-bars-3d.component';
import { ChartGalleryComponent } from '../shared/chart-gallery.component';
import { ChartComponent, ChartSeries } from '../shared/chart.component';
import { ModeBadgeComponent } from '../shared/ui.components';
import { AiSearchComponent } from './ai-search.component';

/** Per-series target for BU chart clicks: which report and filter a bar opens. */
const BU_SERIES: { name: string; key: 'defaults' | 'activeAccounts' | 'nonCompliantVendors' | 'waivedDeficiencies'; reportId: string; extra: FilterSpec[]; color: string }[] = [
  { name: 'Default records', key: 'defaults', reportId: 'insurance-default', extra: [], color: 'var(--rd-chart-bad)' },
  { name: 'Active accounts', key: 'activeAccounts', reportId: 'active-accounts', extra: [{ field: 'accountStatus', operator: 'in', values: ['Active', 'Default', 'Referral', 'Pending'] }], color: 'var(--rd-chart-1)' },
  { name: 'Non-compliant vendors', key: 'nonCompliantVendors', reportId: 'compliance', extra: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], color: 'var(--rd-chart-warn)' },
  { name: 'Waived deficiencies', key: 'waivedDeficiencies', reportId: 'waived-deficiencies', extra: [], color: 'var(--rd-chart-good)' },
];
const TREND_DATE: Record<string, string> = { 'insurance-default': 'defaultDate', 'active-accounts': 'activationDate', 'waived-deficiencies': 'addedDate' };
const RISK_TYPE: Record<string, string> = { highRisk: 'High', lowRisk: 'Low', riskFree: 'Risk-free' };

type BoardChart = ChartBoard;

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, MatIconModule, MatButtonModule, MatProgressBarModule, MatTooltipModule, ChartComponent, ChartBars3dComponent, ChartGalleryComponent, ModeBadgeComponent, AiSearchComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly chartSettings = inject(ChartSettingsService);
  readonly prefs = inject(PreferencesService);
  readonly ai = inject(AiStatusService);
  readonly auth = inject(AuthService);

  readonly data = signal<DashboardSummary | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly greeting = computed(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  });

  /** After a short time on the dashboard both panels wrap. Hover opens them; Open keeps them open. */
  private readonly wrapped = signal(false);
  private readonly heroHover = signal(false);
  private readonly heroHold = signal(false);
  private readonly portfolioHover = signal(false);
  private readonly portfolioHold = signal(false);
  readonly heroPinned = signal(false);
  readonly portfolioPinned = signal(false);
  readonly heroExpanded = computed(() => !this.wrapped() || this.heroPinned() || this.heroHover());
  readonly portfolioExpanded = computed(() => !this.wrapped() || this.portfolioPinned() || this.portfolioHover());
  readonly heroToggleLabel = computed(() => (this.heroPinned() || !this.wrapped()) && this.heroExpanded() ? 'Hide' : 'Open');
  readonly portfolioToggleLabel = computed(() => (this.portfolioPinned() || !this.wrapped()) && this.portfolioExpanded() ? 'Hide' : 'Open');
  private wrapTimer: ReturnType<typeof setTimeout> | undefined;

  /** Business unit with the lowest compliance rate, from the loaded dashboard summary. */
  readonly weakest = computed(() => {
    const units = this.data()?.businessUnits ?? [];
    if (!units.length) return null;
    return units.reduce((a, b) => (a.complianceRate <= b.complianceRate ? a : b));
  });

  /** Chart inputs are computed once per load so charts do not re-render on every change detection. */
  readonly charts = computed(() => {
    const d = this.data();
    const counts = (d?.monthlyTrends ?? []).filter((t) => t.format !== 'percent');
    const rate = d?.monthlyTrends.find((t) => t.format === 'percent');
    const bus = d?.businessUnits ?? [];
    return {
      trendLabels: d?.trendLabels ?? [],
      trendSeries: counts.map((t, i) => ({ label: t.name, data: t.values, color: ['var(--rd-chart-bad)', 'var(--rd-chart-1)', 'var(--rd-chart-good)'][i] })) as ChartSeries[],
      rateSeries: rate ? [{ label: rate.name, data: rate.values, color: 'var(--rd-good)', fill: true }] as ChartSeries[] : [],
      buLabels: bus.map((b) => b.businessUnit),
      buSeries: BU_SERIES.map((s) => ({ label: s.name, data: bus.map((b) => b[s.key]), color: s.color })) as ChartSeries[],
      usageLabels: (d?.usageByReport ?? []).map((u) => u.reportName.replace(' Report', '')),
      usageSeries: [{ label: 'Runs (30 days)', data: (d?.usageByReport ?? []).map((u) => u.runs) }] as ChartSeries[],
    };
  });

  /**
   * Charts the administrator put on the dashboard besides the built-in cards: catalog charts, chart types and custom
   * charts, in the order they were turned on. Nothing is shown here until chosen in Chart settings.
   */
  readonly addedCharts = computed(() => {
    const d = this.data();
    if (!d) return [] as BoardChart[];
    const describe = (source: string, metricIds: string[]) => {
      const data = source === 'trend' ? 'Monthly trends' : source === 'usage' ? 'Report usage' : source === 'vendor-risk' ? 'Vendor risk' : 'Business units';
      return `${data} · ${metricIds.map((id) => metricById(id)?.name ?? id).join(', ')}`;
    };
    return this.chartSettings.enabled().map((id) => {
      const listed = this.chartSettings.catalog.find((c) => c.id === id);
      if (listed) return listed.builtIn ? null : this.toBoard(listed.id, listed.name, listed.description, listed.visual, listed.source, listed.metricIds, d);
      const chart = CHART_PRESETS.find((p) => p.id === id) ?? this.chartSettings.custom().find((c) => c.id === id);
      return chart ? buildChartBoard(chart.id, chart.name, describe(chart.source, chart.metricIds), chart.visual, chart.source, chart.metricIds, d) : null;
    }).filter((c): c is BoardChart => !!c);
  });

  /** High, low and risk-free vendor counts from the dashboard summary. */
  readonly risk = computed(() => {
    const bus = this.data()?.businessUnits ?? [];
    const sum = (key: 'highRisk' | 'lowRisk' | 'riskFree') => bus.reduce((total, unit) => total + (unit[key] || 0), 0);
    const high = sum('highRisk');
    const low = sum('lowRisk');
    const free = sum('riskFree');
    return {
      high, low, free,
      labels: bus.map((b) => b.businessUnit),
      series: [
        { label: 'High risk', data: bus.map((b) => b.highRisk || 0), color: 'var(--rd-chart-bad)' },
        { label: 'Low risk', data: bus.map((b) => b.lowRisk || 0), color: 'var(--rd-chart-warn)' },
        { label: 'Risk-free', data: bus.map((b) => b.riskFree || 0), color: 'var(--rd-chart-good)' },
      ] as ChartSeries[],
      donutLabels: ['High risk', 'Low risk', 'Risk-free'],
      donutSeries: [{ label: 'Vendors', data: [high, low, free], color: 'var(--rd-chart-bad)' }] as ChartSeries[],
    };
  });
  readonly riskQuestion = 'Analyze vendor risk and list which vendors are high risk, low risk, and risk-free';

  chartsOn(id: string): boolean { return this.chartSettings.enabled().includes(id); }

  ngOnInit(): void {
    this.load();
    this.wrapTimer = setTimeout(() => this.wrapped.set(true), 12_000);
  }

  ngOnDestroy(): void { clearTimeout(this.wrapTimer); }

  onHeroEnter(): void { if (!this.heroHold()) this.heroHover.set(true); }
  onHeroLeave(): void { this.heroHover.set(false); this.heroHold.set(false); }
  onPortfolioEnter(): void { if (!this.portfolioHold()) this.portfolioHover.set(true); }
  onPortfolioLeave(): void { this.portfolioHover.set(false); this.portfolioHold.set(false); }

  toggleHero(event: Event): void {
    event.stopPropagation();
    if (this.heroPinned() || !this.wrapped()) {
      this.wrapped.set(true);
      this.heroPinned.set(false);
      this.heroHold.set(true);
      this.heroHover.set(false);
    } else {
      this.heroPinned.set(true);
      this.heroHold.set(false);
    }
  }

  togglePortfolio(event: Event): void {
    event.stopPropagation();
    if (this.portfolioPinned() || !this.wrapped()) {
      this.wrapped.set(true);
      this.portfolioPinned.set(false);
      this.portfolioHold.set(true);
      this.portfolioHover.set(false);
    } else {
      this.portfolioPinned.set(true);
      this.portfolioHold.set(false);
    }
  }

  pinHeroFromUse(event: Event): void {
    if ((event.target as HTMLElement | null)?.closest('[data-wrap-toggle]')) return;
    this.heroPinned.set(true);
  }

  pinPortfolioFromUse(event: Event): void {
    if ((event.target as HTMLElement | null)?.closest('[data-wrap-toggle]')) return;
    this.portfolioPinned.set(true);
  }

  load(): void {
    this.loading.set(true);
    this.api.dashboard().subscribe({
      next: (d) => { this.data.set(d); this.loading.set(false); this.error.set(null); },
      error: (e) => { this.error.set(errorMessage(e)); this.loading.set(false); },
    });
  }

  open(reportId: string, filters: FilterSpec[] = [], tab: 'data' | 'overview' = 'data', query?: ReportRun['query']) {
    const q = query ?? { filters, sort: [], search: null };
    const has = q.filters?.length || q.sort?.length || q.search;
    this.router.navigate(['/reports', reportId], { queryParams: { ...(has ? { q: encodeQuery(q) } : {}), ...(tab === 'data' ? { tab: 'data' } : {}) } });
  }

  openCard(c: DashboardCard) { this.open(c.reportId, c.filters, 'data'); }

  onTrendClick(e: { index: number; datasetIndex: number }) {
    const d = this.data();
    if (!d) return;
    const series = d.monthlyTrends.filter((t) => t.format !== 'percent')[e.datasetIndex];
    const field = TREND_DATE[series.reportId];
    const from = d.trendMonths[e.index];
    const start = new Date(from + 'T00:00:00');
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    const to = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    this.open(series.reportId, [{ field, operator: 'between', value: from, valueTo: to }]);
  }

  onBoardClick(chart: BoardChart, e: { index: number; datasetIndex: number }): void {
    const metric = metricById(chart.metricIds[e.datasetIndex] ?? chart.metricIds[0] ?? '');
    if (chart.source === 'usage') {
      const usage = this.data()?.usageByReport[e.index];
      if (usage) this.open(usage.reportId);
      return;
    }
    if (!metric?.reportId) return;
    if (chart.source === 'trend') {
      this.openTrend(metric.reportId, e.index);
      return;
    }
    const bu = this.data()?.businessUnits[e.index];
    if (!bu || !metric.field) return;
    const known = BU_SERIES.find((s) => s.key === metric.field);
    const riskType = metric.field ? RISK_TYPE[metric.field] : undefined;
    const extra = riskType ? [{ field: 'riskType', operator: 'eq', value: riskType }] : (known?.extra ?? []);
    this.open(metric.reportId, [{ field: 'businessUnit', operator: 'eq', value: bu.businessUnit }, ...extra]);
  }

  onRiskSlice(e: { index: number }): void {
    const type = ['High', 'Low', 'Risk-free'][e.index];
    if (type) this.open('vendor-risk', [{ field: 'riskType', operator: 'eq', value: type }]);
  }

  onRiskBar(e: { index: number; datasetIndex: number }): void {
    const bu = this.data()?.businessUnits[e.index];
    const type = ['High', 'Low', 'Risk-free'][e.datasetIndex];
    if (bu && type) this.open('vendor-risk', [{ field: 'businessUnit', operator: 'eq', value: bu.businessUnit }, { field: 'riskType', operator: 'eq', value: type }]);
  }

  onBuClick(e: { index: number; datasetIndex: number }) {
    const bu = this.data()?.businessUnits[e.index];
    const s = BU_SERIES[e.datasetIndex];
    if (bu && s) this.open(s.reportId, [{ field: 'businessUnit', operator: 'eq', value: bu.businessUnit }, ...s.extra]);
  }

  openBu(bu: string, reportId: string, extra: FilterSpec[] = []) { this.open(reportId, [{ field: 'businessUnit', operator: 'eq', value: bu }, ...extra], 'overview'); }

  private openTrend(reportId: string, index: number): void {
    const d = this.data();
    const field = TREND_DATE[reportId];
    const from = d?.trendMonths[index];
    if (!d || !field || !from) { this.open(reportId); return; }
    const start = new Date(from + 'T00:00:00');
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    const to = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    this.open(reportId, [{ field, operator: 'between', value: from, valueTo: to }]);
  }

  private toBoard(id: string, title: string, subtitle: string, visual: ChartVisual, source: ChartSource, metricIds: string[], d: DashboardSummary): BoardChart | null {
    return buildChartBoard(id, title, subtitle, visual, source, metricIds, d);
  }

  private readonly clock = inject(ClockService);
  ago(iso: string) { return relativeTime(iso, this.clock.now()); }
  sourceLabel(s: string) { return ({ grid: 'Grid', ai: 'AI', voice: 'Voice', export: 'Export', saved: 'Saved' } as Record<string, string>)[s] ?? s; }
  readonly nonCompliantFilter: FilterSpec[] = [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }];
}
