import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { ClockService } from '../core/clock.service';
import { encodeQuery, relativeTime } from '../core/format';
import { DashboardCard, DashboardSummary, FilterSpec, ReportRun } from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { AiStatusService, errorMessage } from '../core/services';
import { ChartComponent, ChartSeries } from '../shared/chart.component';
import { ModeBadgeComponent } from '../shared/ui.components';

/** Per-series target for BU chart clicks: which report and filter a bar opens. */
const BU_SERIES: { name: string; key: 'defaults' | 'activeAccounts' | 'nonCompliantVendors' | 'waivedDeficiencies'; reportId: string; extra: FilterSpec[]; color: string }[] = [
  { name: 'Default records', key: 'defaults', reportId: 'insurance-default', extra: [], color: '#ef4472' },
  { name: 'Active accounts', key: 'activeAccounts', reportId: 'active-accounts', extra: [{ field: 'accountStatus', operator: 'in', values: ['Active', 'Default', 'Referral', 'Pending'] }], color: '#6d5dfc' },
  { name: 'Non-compliant vendors', key: 'nonCompliantVendors', reportId: 'compliance', extra: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], color: '#f59e0b' },
  { name: 'Waived deficiencies', key: 'waivedDeficiencies', reportId: 'waived-deficiencies', extra: [], color: '#14b8a6' },
];
const TREND_DATE: Record<string, string> = { 'insurance-default': 'defaultDate', 'active-accounts': 'activationDate', 'waived-deficiencies': 'addedDate' };

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, MatIconModule, MatButtonModule, MatProgressBarModule, MatTooltipModule, ChartComponent, ModeBadgeComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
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

  /** Chart inputs are computed once per load so charts do not re-render on every change detection. */
  readonly charts = computed(() => {
    const d = this.data();
    const counts = (d?.monthlyTrends ?? []).filter((t) => t.format !== 'percent');
    const rate = d?.monthlyTrends.find((t) => t.format === 'percent');
    const bus = d?.businessUnits ?? [];
    return {
      trendLabels: d?.trendLabels ?? [],
      trendSeries: counts.map((t, i) => ({ label: t.name, data: t.values, color: ['#ef4472', '#6d5dfc', '#14b8a6'][i] })) as ChartSeries[],
      rateSeries: rate ? [{ label: rate.name, data: rate.values, color: '#16a34a', fill: true }] as ChartSeries[] : [],
      buLabels: bus.map((b) => b.businessUnit),
      buSeries: BU_SERIES.map((s) => ({ label: s.name, data: bus.map((b) => b[s.key]), color: s.color })) as ChartSeries[],
      usageLabels: (d?.usageByReport ?? []).map((u) => u.reportName.replace(' Report', '')),
      usageSeries: [{ label: 'Runs (30 days)', data: (d?.usageByReport ?? []).map((u) => u.runs) }] as ChartSeries[],
    };
  });

  ngOnInit(): void { this.load(); }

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

  onBuClick(e: { index: number; datasetIndex: number }) {
    const bu = this.data()?.businessUnits[e.index];
    const s = BU_SERIES[e.datasetIndex];
    if (bu && s) this.open(s.reportId, [{ field: 'businessUnit', operator: 'eq', value: bu.businessUnit }, ...s.extra]);
  }

  openBu(bu: string, reportId: string, extra: FilterSpec[] = []) { this.open(reportId, [{ field: 'businessUnit', operator: 'eq', value: bu }, ...extra], 'overview'); }

  private readonly clock = inject(ClockService);
  ago(iso: string) { return relativeTime(iso, this.clock.now()); }
  sourceLabel(s: string) { return ({ grid: 'Grid', ai: 'AI', voice: 'Voice', export: 'Export', saved: 'Saved' } as Record<string, string>)[s] ?? s; }
  readonly nonCompliantFilter: FilterSpec[] = [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }];
}
