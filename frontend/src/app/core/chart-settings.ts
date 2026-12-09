import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { ApiResponse, DashboardSummary } from './models';
import { ChartSeries } from '../shared/chart.component';

export const MODERN_CHARTS = [
  { id: 'radial-gauge', name: 'Radial Gauge Chart' },
  { id: 'treemap', name: 'Treemap Chart' },
  { id: 'sankey', name: 'Sankey Diagram' },
  { id: 'sunburst', name: 'Sunburst Chart' },
  { id: 'funnel', name: 'Funnel Chart' },
  { id: 'waterfall', name: 'Waterfall Chart' },
  { id: 'heatmap', name: 'Heatmap Chart' },
  { id: 'bubble', name: 'Bubble Chart' },
  { id: 'scatter', name: 'Scatter Plot' },
  { id: 'radar', name: 'Radar Chart' },
  { id: 'polar', name: 'Polar Area Chart' },
  { id: 'donut', name: 'Donut Chart' },
  { id: 'pie', name: 'Pie Chart' },
  { id: 'area', name: 'Area Chart' },
  { id: 'stacked-area', name: 'Stacked Area Chart' },
  { id: 'line', name: 'Line Chart' },
  { id: 'step-line', name: 'Step Line Chart' },
  { id: 'combo', name: 'Combo Chart' },
  { id: 'candlestick', name: 'Candlestick Chart' },
  { id: 'box', name: 'Box Plot Chart' },
  { id: 'violin', name: 'Violin Plot Chart' },
  { id: 'histogram', name: 'Histogram' },
  { id: 'pareto', name: 'Pareto Chart' },
  { id: 'marimekko', name: 'Marimekko Chart' },
  { id: 'calendar', name: 'Calendar Heatmap' },
  { id: 'gauge', name: 'Gauge Meter Chart' },
  { id: 'tree', name: 'Tree Diagram' },
  { id: 'network', name: 'Network Graph' },
  { id: 'chord', name: 'Chord Diagram' },
  { id: 'word-cloud', name: 'Word Cloud Chart' },
] as const;

export const BAR_CHARTS = [
  { id: 'bar', name: 'Vertical Bar (Column) Chart' },
  { id: 'horizontal-bar', name: 'Horizontal Bar Chart' },
  { id: 'grouped-bar', name: 'Grouped Bar Chart' },
  { id: 'stacked-bar', name: 'Stacked Bar Chart' },
  { id: 'stacked-100', name: '100% Stacked Bar Chart' },
  { id: 'diverging-bar', name: 'Diverging Bar Chart' },
  { id: 'floating-bar', name: 'Floating Bar Chart' },
  { id: 'range-bar', name: 'Range Bar Chart' },
  { id: 'waterfall-bar', name: 'Waterfall Bar Chart' },
  { id: 'bidirectional-bar', name: 'Bidirectional Bar Chart' },
  { id: 'lollipop', name: 'Lollipop Chart' },
  { id: 'dumbbell', name: 'Dumbbell Chart' },
  { id: 'bullet', name: 'Bullet Chart' },
  { id: 'pareto-bar', name: 'Pareto Bar Chart' },
  { id: 'marimekko-bar', name: 'Marimekko Bar Chart' },
  { id: 'rounded-bar', name: 'Rounded Bar Chart' },
  { id: 'gradient-bar', name: 'Gradient Bar Chart' },
  { id: 'pictorial-bar', name: 'Pictorial Bar Chart' },
  { id: 'error-bar', name: 'Error Bar Chart' },
  { id: 'overlapping-bar', name: 'Overlapping Bar Chart' },
  { id: 'bar3d', name: '3D Column Chart' },
] as const;

export type ChartVisual = typeof MODERN_CHARTS[number]['id'] | typeof BAR_CHARTS[number]['id'];
export type ChartSource = 'trend' | 'business-unit' | 'usage' | 'vendor-risk';

export function chartTypeName(id: string): string {
  return [...MODERN_CHARTS, ...BAR_CHARTS].find((c) => c.id === id)?.name ?? id;
}

export interface ChartMetric {
  id: string;
  name: string;
  source: ChartSource;
  percent?: boolean;
  color: string;
  reportId?: string;
  field?: 'defaults' | 'activeAccounts' | 'compliantVendors' | 'nonCompliantVendors' | 'waivedDeficiencies' | 'complianceRate' | 'highRisk' | 'lowRisk' | 'riskFree';
}

export interface CatalogChart {
  id: string;
  name: string;
  description: string;
  icon: string;
  visual: ChartVisual;
  source: ChartSource;
  metricIds: string[];
  /** Rendered by the dashboard's own cards. Other catalog charts are added below them. */
  builtIn: boolean;
  defaultOn: boolean;
}

export interface CustomChart {
  id: string;
  name: string;
  visual: ChartVisual;
  source: ChartSource;
  metricIds: string[];
}

export const CHART_METRICS: ChartMetric[] = [
  { id: 'insurance-default', name: 'Default records', source: 'trend', color: 'var(--rd-chart-bad)', reportId: 'insurance-default' },
  { id: 'active-accounts', name: 'Account activations', source: 'trend', color: 'var(--rd-chart-1)', reportId: 'active-accounts' },
  { id: 'waived-deficiencies', name: 'Waivers added', source: 'trend', color: 'var(--rd-chart-good)', reportId: 'waived-deficiencies' },
  { id: 'compliance', name: 'Compliance rate', source: 'trend', percent: true, color: 'var(--rd-good)', reportId: 'compliance' },
  { id: 'defaults', name: 'Default records', source: 'business-unit', color: 'var(--rd-chart-bad)', reportId: 'insurance-default', field: 'defaults' },
  { id: 'activeAccounts', name: 'Active accounts', source: 'business-unit', color: 'var(--rd-chart-1)', reportId: 'active-accounts', field: 'activeAccounts' },
  { id: 'compliantVendors', name: 'Compliant vendors', source: 'business-unit', color: 'var(--rd-chart-info)', reportId: 'compliance', field: 'compliantVendors' },
  { id: 'nonCompliantVendors', name: 'Non-compliant vendors', source: 'business-unit', color: 'var(--rd-chart-warn)', reportId: 'compliance', field: 'nonCompliantVendors' },
  { id: 'waivedDeficiencies', name: 'Waived deficiencies', source: 'business-unit', color: 'var(--rd-chart-good)', reportId: 'waived-deficiencies', field: 'waivedDeficiencies' },
  { id: 'complianceRate', name: 'Compliance rate', source: 'business-unit', percent: true, color: 'var(--rd-good)', reportId: 'compliance', field: 'complianceRate' },
  { id: 'runs', name: 'Runs (30 days)', source: 'usage', color: 'var(--rd-chart-1)' },
  { id: 'highRisk', name: 'High-risk vendors', source: 'vendor-risk', color: 'var(--rd-chart-bad)', reportId: 'vendor-risk', field: 'highRisk' },
  { id: 'lowRisk', name: 'Low-risk vendors', source: 'vendor-risk', color: 'var(--rd-chart-warn)', reportId: 'vendor-risk', field: 'lowRisk' },
  { id: 'riskFree', name: 'Risk-free vendors', source: 'vendor-risk', color: 'var(--rd-chart-good)', reportId: 'vendor-risk', field: 'riskFree' },
];

export const CHART_CATALOG: CatalogChart[] = [
  { id: 'monthly-trends', name: 'Monthly report trends', description: 'Defaults, activations and waivers over the last 12 months.', icon: 'show_chart', visual: 'line', source: 'trend', metricIds: ['insurance-default', 'active-accounts', 'waived-deficiencies'], builtIn: true, defaultOn: true },
  { id: 'compliance-rate', name: 'Compliance rate trend', description: 'Monthly compliance rate.', icon: 'speed', visual: 'line', source: 'trend', metricIds: ['compliance'], builtIn: true, defaultOn: true },
  { id: 'business-units', name: 'Business unit statistics', description: '3D columns for defaults, accounts, non-compliant vendors and waivers.', icon: 'apartment', visual: 'bar3d', source: 'business-unit', metricIds: ['defaults', 'activeAccounts', 'nonCompliantVendors', 'waivedDeficiencies'], builtIn: true, defaultOn: true },
  { id: 'compliance-by-unit', name: 'Compliance by business unit', description: 'Bullet chart of the compliance rate for each business unit.', icon: 'percent', visual: 'bullet', source: 'business-unit', metricIds: ['complianceRate'], builtIn: false, defaultOn: false },
  { id: 'noncompliant-by-unit', name: 'Non-compliant vendors by unit', description: 'Lollipop chart of non-compliant vendors by business unit.', icon: 'gpp_maybe', visual: 'lollipop', source: 'business-unit', metricIds: ['nonCompliantVendors'], builtIn: false, defaultOn: false },
  { id: 'waivers-by-unit', name: 'Waivers by business unit', description: 'Treemap of waived deficiencies in each business unit.', icon: 'verified', visual: 'treemap', source: 'business-unit', metricIds: ['waivedDeficiencies'], builtIn: false, defaultOn: false },
  { id: 'accounts-by-unit', name: 'Active accounts by unit', description: 'Donut of active accounts in each business unit.', icon: 'how_to_reg', visual: 'donut', source: 'business-unit', metricIds: ['activeAccounts'], builtIn: false, defaultOn: false },
  { id: 'defaults-by-unit', name: 'Defaults by business unit', description: 'Pareto of insurance defaults by business unit.', icon: 'report', visual: 'pareto', source: 'business-unit', metricIds: ['defaults'], builtIn: false, defaultOn: false },
  { id: 'report-usage', name: 'Report usage', description: 'Horizontal bars of how often each report was run in the last 30 days.', icon: 'bar_chart', visual: 'horizontal-bar', source: 'usage', metricIds: ['runs'], builtIn: true, defaultOn: true },
  { id: 'usage-chart', name: 'Report usage', description: 'Word cloud of how often each report was run in the last 30 days.', icon: 'bar_chart', visual: 'word-cloud', source: 'usage', metricIds: ['runs'], builtIn: false, defaultOn: false },
  { id: 'vendor-risk-mix', name: 'Vendors by risk type', description: 'Donut of high-risk, low-risk and risk-free vendors.', icon: 'donut_large', visual: 'donut', source: 'vendor-risk', metricIds: ['highRisk', 'lowRisk', 'riskFree'], builtIn: true, defaultOn: true },
  { id: 'vendor-risk-by-unit', name: 'Vendor risk by business unit', description: 'Stacked bars of high-risk, low-risk and risk-free vendors.', icon: 'shield', visual: 'stacked-bar', source: 'vendor-risk', metricIds: ['highRisk', 'lowRisk', 'riskFree'], builtIn: true, defaultOn: true },
];

const TREND_COUNTS = ['insurance-default', 'active-accounts', 'waived-deficiencies'];
const UNIT_COUNTS = ['defaults', 'activeAccounts', 'nonCompliantVendors', 'waivedDeficiencies'];
const RISK_COUNTS = ['highRisk', 'lowRisk', 'riskFree'];

function presetData(id: string): { source: ChartSource; metricIds: string[] } {
  if (id === 'radial-gauge' || id === 'gauge') return { source: 'trend', metricIds: ['compliance'] };
  if (id === 'bullet') return { source: 'business-unit', metricIds: ['complianceRate'] };
  if (id === 'donut' || id === 'pie') return { source: 'vendor-risk', metricIds: RISK_COUNTS };
  if (id === 'word-cloud') return { source: 'usage', metricIds: ['runs'] };
  if (id === 'bubble' || id === 'scatter') return { source: 'business-unit', metricIds: ['activeAccounts', 'defaults', 'nonCompliantVendors'] };
  if (id === 'waterfall' || id === 'waterfall-bar') return { source: 'trend', metricIds: ['insurance-default'] };
  if (id === 'calendar') return { source: 'trend', metricIds: TREND_COUNTS };
  if (id === 'heatmap' || id === 'sankey' || id === 'sunburst' || id === 'marimekko' || id === 'marimekko-bar' || id === 'stacked-bar' || id === 'stacked-100') return { source: 'business-unit', metricIds: UNIT_COUNTS };
  if (id === 'grouped-bar') return { source: 'business-unit', metricIds: ['defaults', 'activeAccounts', 'nonCompliantVendors'] };
  if (id === 'diverging-bar' || id === 'bidirectional-bar') return { source: 'business-unit', metricIds: ['compliantVendors', 'nonCompliantVendors'] };
  if (id === 'floating-bar' || id === 'range-bar' || id === 'dumbbell' || id === 'error-bar') return { source: 'business-unit', metricIds: ['defaults', 'activeAccounts', 'waivedDeficiencies'] };
  if (id === 'horizontal-bar' || id === 'bar' || id === 'lollipop' || id === 'rounded-bar' || id === 'gradient-bar' || id === 'funnel' || id === 'treemap' || id === 'polar' || id === 'histogram' || id === 'pareto' || id === 'network' || id === 'chord') return { source: 'business-unit', metricIds: ['activeAccounts'] };
  if (['area', 'stacked-area', 'line', 'step-line', 'combo', 'radar'].includes(id)) return { source: 'trend', metricIds: TREND_COUNTS };
  return { source: 'business-unit', metricIds: UNIT_COUNTS };
}

/** Every chart type, already paired with the report data and measures that suit that shape. */
export const CHART_PRESETS: CustomChart[] = [...MODERN_CHARTS, ...BAR_CHARTS].map((chart) => {
  const data = presetData(chart.id);
  return { id: `preset-${chart.id}`, name: chart.name, visual: chart.id, source: data.source, metricIds: data.metricIds };
});

/** Charts on the dashboard until an administrator chooses others (5 charts). */
export const DEFAULT_DASHBOARD_CHARTS = CHART_CATALOG.filter((c) => c.defaultOn).map((c) => c.id);
/** Recommended number of dashboard charts; more can be turned on, the page then just gets longer. */
export const RECOMMENDED_CHARTS = { min: 4, max: 6 };
/** Last selection seen, so the dashboard can draw immediately on the next visit. */
const STORAGE_KEY = 'rd.dashboard-charts';
const VISUALS = new Set<ChartVisual>([...MODERN_CHARTS, ...BAR_CHARTS].map((c) => c.id));
const SOURCES = new Set<ChartSource>(['trend', 'business-unit', 'usage', 'vendor-risk']);

interface Stored { enabled: string[]; custom: CustomChart[]; saved?: boolean; updatedBy?: string | null; updatedAt?: string | null; }

/**
 * Which charts appear on the dashboard. The selection is the same for every user: it is stored on the server
 * (/api/preferences/dashboard-charts) and only an administrator can change it. Chart types are off until chosen.
 */
@Injectable({ providedIn: 'root' })
export class ChartSettingsService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly state = signal<Stored>(loadCache());
  private loadedFor: string | null = null;

  readonly enabled = computed(() => this.state().enabled);
  readonly custom = computed(() => this.state().custom);
  readonly saved = computed(() => !!this.state().saved);
  readonly updatedBy = computed(() => this.state().updatedBy ?? null);
  readonly catalog = CHART_CATALOG;
  readonly presets = CHART_PRESETS;
  /** Only administrators can change the dashboard charts. */
  readonly canEdit = computed(() => this.auth.isAdmin());
  readonly saving = signal(false);
  /** Number of charts the dashboard currently shows. */
  readonly count = computed(() => this.enabled().length);

  constructor() {
    effect(() => {
      const user = this.auth.user()?.userName ?? null;
      if (user && user !== this.loadedFor) untracked(() => void this.refresh(user));
      if (!user) this.loadedFor = null;
    });
  }

  isOn(id: string): boolean { return this.enabled().includes(id); }

  toggle(id: string): Promise<void> {
    const enabled = new Set(this.enabled());
    if (enabled.has(id)) enabled.delete(id);
    else enabled.add(id);
    return this.save({ ...this.state(), enabled: [...enabled] });
  }

  /** Builds a chart from a chart type, data and measures, and puts it on the dashboard. */
  addCustom(chart: Omit<CustomChart, 'id'>): Promise<void> {
    const item: CustomChart = { ...chart, name: chart.name.trim(), id: `custom-${crypto.randomUUID().toLowerCase()}` };
    return this.save({ ...this.state(), custom: [...this.custom(), item], enabled: [...this.enabled(), item.id] });
  }

  removeCustom(id: string): Promise<void> {
    return this.save({ ...this.state(), custom: this.custom().filter((c) => c.id !== id), enabled: this.enabled().filter((e) => e !== id) });
  }

  /** Back to the default dashboard charts. Custom charts are kept, but taken off the dashboard. */
  reset(): Promise<void> {
    return this.save({ ...this.state(), enabled: [...DEFAULT_DASHBOARD_CHARTS] });
  }

  private async refresh(user: string): Promise<void> {
    this.loadedFor = user;
    try {
      const res = await firstValueFrom(this.http.get<ApiResponse<Stored>>('/api/preferences/dashboard-charts'));
      if (this.auth.user()?.userName !== user) return;
      this.set(res.data?.saved ? clean(res.data) : { enabled: [...DEFAULT_DASHBOARD_CHARTS], custom: [], saved: false });
    } catch {
      /* offline or server error: keep the last selection */
    }
  }

  private async save(next: Stored): Promise<void> {
    if (!this.canEdit()) throw new Error('Only an administrator can change the dashboard charts.');
    const before = this.state();
    const cleaned = clean(next);
    this.set({ ...cleaned, saved: true, updatedBy: this.auth.user()?.userName ?? null });
    this.saving.set(true);
    try {
      const res = await firstValueFrom(this.http.put<ApiResponse<Stored>>('/api/preferences/dashboard-charts', { enabled: cleaned.enabled, custom: cleaned.custom }));
      if (res.data) this.set({ ...clean(res.data), saved: true });
    } catch (e) {
      this.set(before);
      throw e;
    } finally {
      this.saving.set(false);
    }
  }

  private set(next: Stored): void {
    this.state.set(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }
}

export function metricsFor(source: ChartSource): ChartMetric[] {
  return CHART_METRICS.filter((m) => m.source === source);
}

export function metricById(id: string): ChartMetric | undefined {
  return CHART_METRICS.find((m) => m.id === id);
}

export interface ChartBoard {
  id: string;
  title: string;
  subtitle: string;
  visual: ChartVisual;
  source: ChartSource;
  labels: string[];
  series: ChartSeries[];
  percent: boolean;
  metricIds: string[];
}

/** Turns a chart type plus the dashboard figures into something the gallery can draw. */
export function buildChartBoard(id: string, title: string, subtitle: string, visual: ChartVisual, source: ChartSource, metricIds: string[], d: DashboardSummary): ChartBoard | null {
  const metrics = metricIds.map((metricId) => metricById(metricId)).filter((m) => m?.source === source);
  if (!metrics.length) return null;
  const percent = metrics.every((m) => m!.percent);
  let labels: string[] = [];
  let series: ChartSeries[] = [];
  if (source === 'trend') {
    labels = d.trendLabels;
    series = metrics.map((m) => ({ label: m!.name, data: d.monthlyTrends.find((t) => t.reportId === m!.id)?.values ?? [], color: m!.color }));
  } else if (source === 'business-unit' || source === 'vendor-risk') {
    labels = d.businessUnits.map((b) => b.businessUnit);
    series = metrics.map((m) => ({ label: m!.name, data: d.businessUnits.map((b) => Number((m!.field ? b[m!.field] : 0) ?? 0)), color: m!.color }));
  } else {
    labels = d.usageByReport.map((u) => u.reportName.replace(' Report', ''));
    series = [{ label: 'Runs (30 days)', data: d.usageByReport.map((u) => u.runs), color: 'var(--rd-chart-1)' }];
  }
  if (!labels.length || series.every((s) => !s.data.length)) return null;
  return { id, title, subtitle, visual, source, labels, series, percent, metricIds: metrics.map((m) => m!.id) };
}

/** Keeps only known charts and well-formed custom charts. */
function clean(value: Partial<Stored>): Stored {
  const custom = Array.isArray(value.custom) ? value.custom.filter(validCustom) : [];
  const known = new Set<string>([...CHART_CATALOG.map((c) => c.id), ...CHART_PRESETS.map((p) => p.id), ...custom.map((c) => c.id)]);
  const enabled = Array.isArray(value.enabled) ? [...new Set(value.enabled.filter((id) => typeof id === 'string' && known.has(id)))] : [...DEFAULT_DASHBOARD_CHARTS];
  return { enabled, custom, saved: value.saved, updatedBy: value.updatedBy ?? null, updatedAt: value.updatedAt ?? null };
}

function loadCache(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return clean(JSON.parse(raw) as Partial<Stored>);
  } catch { /* unreadable cache */ }
  return { enabled: [...DEFAULT_DASHBOARD_CHARTS], custom: [] };
}

function validCustom(value: unknown): value is CustomChart {
  if (!value || typeof value !== 'object') return false;
  const chart = value as CustomChart;
  return typeof chart.id === 'string' && /^custom-[a-z0-9-]{1,60}$/.test(chart.id) && typeof chart.name === 'string' && chart.name.trim().length > 0
    && VISUALS.has(chart.visual) && SOURCES.has(chart.source)
    && Array.isArray(chart.metricIds) && chart.metricIds.length > 0 && chart.metricIds.every((id) => CHART_METRICS.some((m) => m.id === id && m.source === chart.source));
}
