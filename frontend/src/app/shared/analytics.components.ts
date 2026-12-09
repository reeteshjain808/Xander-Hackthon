import { Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ChartDto, FilterSpec, InsightItem, KpiValue, ReportAiAnalysis } from '../core/models';
import { ClockService } from '../core/clock.service';
import { relativeTime } from '../core/format';
import { CHART_COLORS, ChartComponent, ChartSeries } from './chart.component';
import { ModeBadgeComponent } from './ui.components';

export interface DrillEvent { filters: FilterSpec[]; label: string; }

/** Clickable KPI tile for a report overview. Clicking applies the KPI's filter to the whole report. */
@Component({
  selector: 'app-report-kpi',
  imports: [MatIconModule, MatTooltipModule],
  template: `
    @let k = kpi();
    <button type="button" class="kpi" [class]="k.tone" [class.static]="!k.drillDown?.length" (click)="k.drillDown?.length && drill.emit({ filters: k.drillDown!, label: k.label })"
      [matTooltip]="(k.description ? k.description + ' ' : '') + (k.drillDown?.length ? 'Click to filter the report.' : '')" [attr.aria-label]="k.label + ': ' + k.display">
      <span class="ic"><mat-icon>{{ k.icon }}</mat-icon></span>
      <span class="txt"><span class="label">{{ k.label }}</span><span class="value">{{ k.display }}</span></span>
      @if (k.drillDown?.length) { <mat-icon class="go">filter_alt</mat-icon> }
    </button>`,
  styles: [`
    .kpi { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 12px; width: 100%; height: 100%; padding: 14px 16px;
      background: var(--rd-surface); border: 1px solid var(--rd-border); border-radius: var(--rd-radius); box-shadow: var(--rd-shadow); transition: border-color .15s, transform .15s; }
    .kpi:hover:not(.static), .kpi:focus-visible { border-color: var(--rd-primary); transform: translateY(-1px); }
    .kpi.static { cursor: default; }
    .ic { width: 40px; height: 40px; border-radius: 11px; display: grid; place-items: center; flex: none; background: var(--rd-surface-2); color: var(--rd-muted); }
    .good .ic { background: var(--rd-good-bg); color: var(--rd-good); } .bad .ic { background: var(--rd-bad-bg); color: var(--rd-bad); }
    .warn .ic { background: var(--rd-warn-bg); color: var(--rd-warn); } .info .ic { background: var(--rd-info-bg); color: var(--rd-info); }
    .txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .label { font-size: 12px; color: var(--rd-muted); font-weight: 500; }
    .value { font-size: 24px; font-weight: 700; letter-spacing: -.02em; }
    .go { color: var(--rd-muted); font-size: 18px; width: 18px; height: 18px; opacity: 0; transition: opacity .15s; }
    .kpi:hover .go { opacity: 1; }
  `],
})
export class ReportKpiComponent {
  readonly kpi = input.required<KpiValue>();
  readonly drill = output<DrillEvent>();
}

/** Chart card built from a server ChartDto. Clicking a bar/slice/point emits its drill-down filter. */
@Component({
  selector: 'app-analytics-chart',
  imports: [ChartComponent, MatIconModule, MatTooltipModule],
  template: `
    @let c = chart();
    <section class="card cc">
      <div class="head">
        <div class="t">{{ c.title }}</div>
        @if (c.description) { <mat-icon class="info" [matTooltip]="c.description">info</mat-icon> }
        @if (drillable()) { <span class="hint">click to filter</span> }
      </div>
      @if (c.points.length) {
        <app-chart [type]="chartType()" [labels]="labels()" [series]="series()" [horizontal]="c.type === 'hbar'" [stacked]="c.seriesNames.length > 1 && c.type === 'bar'"
          [percent]="c.format === 'percent'" [height]="height()" [clickable]="drillable()" [legend]="c.type === 'donut' || c.seriesNames.length > 1" [ariaLabel]="c.title"
          (pointClick)="onClick($event.index)" />
      } @else {
        <div class="empty">No data for the current filters.</div>
      }
    </section>`,
  styles: [`
    .cc { padding: 14px 16px; height: 100%; display: flex; flex-direction: column; gap: 6px; }
    .head { display: flex; align-items: center; gap: 6px; }
    .t { font-weight: 600; font-size: 14px; flex: 1; }
    .info { font-size: 16px; width: 16px; height: 16px; color: var(--rd-muted); }
    .hint { font-size: 11px; color: var(--rd-muted); }
    .empty { color: var(--rd-muted); font-size: 13px; padding: 40px 0; text-align: center; }
  `],
})
export class AnalyticsChartComponent {
  readonly chart = input.required<ChartDto>();
  readonly drill = output<DrillEvent>();
  readonly chartType = computed(() => (this.chart().type === 'donut' ? 'doughnut' : this.chart().type === 'line' ? 'line' : 'bar'));
  readonly labels = computed(() => this.chart().points.map((p) => p.label));
  readonly series = computed<ChartSeries[]>(() => {
    const c = this.chart();
    const colors = c.seriesNames.length > 1 ? ['var(--rd-chart-good)', 'var(--rd-chart-bad)'] : [CHART_COLORS[0]];
    return c.seriesNames.map((name, i) => ({ label: name, data: c.points.map((p) => p.values[i] ?? 0), color: colors[i], fill: c.type === 'line' }));
  });
  readonly drillable = computed(() => this.chart().points.some((p) => p.drillDown?.length));
  readonly height = computed(() => (this.chart().type === 'hbar' ? Math.max(220, 40 + this.chart().points.length * 26) : 240));

  onClick(index: number) {
    const p = this.chart().points[index];
    if (p?.drillDown?.length) this.drill.emit({ filters: p.drillDown, label: `${this.chart().title}: ${p.label}` });
  }
}

/** AI Analysis section: executive summary + findings, trends, BU comparison, unusual patterns, risks, recommendations. */
@Component({
  selector: 'app-ai-analysis',
  imports: [MatIconModule, MatButtonModule, MatTooltipModule, ModeBadgeComponent],
  template: `
    @if (analysis(); as a) {
      <div class="aa" [class.dim]="loading()">
        <div class="summary card">
          <div class="row1">
            <mat-icon class="spark">auto_awesome</mat-icon><h2>Executive summary</h2>
            <app-mode-badge [mode]="a.mode" [model]="a.model" [label]="a.mode === 'live' ? 'Live AI summary' : 'Demo AI (deterministic)'" />
            <span class="spacer"></span>
            @if (!compact()) { <button mat-icon-button (click)="refresh.emit()" matTooltip="Regenerate analysis" aria-label="Regenerate analysis"><mat-icon>refresh</mat-icon></button> }
          </div>
          <p>{{ a.executiveSummary }}</p>
          <div class="meta muted">Based on {{ a.basedOnRecords.toLocaleString() }} records · {{ a.filterSummary }} · {{ ago(a.generatedAt) }} ·
            {{ a.mode === 'live' ? 'facts computed by the server, wording by ' + a.model : 'computed from report data by deterministic rules — no external AI' }}</div>
          @for (w of a.warnings; track w) { <div class="warn"><mat-icon>info</mat-icon>{{ w }}</div> }
        </div>
        <div class="sections" [class.compact]="compact()">
          @for (s of sections(); track s.title) {
            @if (s.items.length) {
              <section class="card sec">
                <h3><mat-icon>{{ s.icon }}</mat-icon>{{ s.title }}</h3>
                @for (item of s.items; track $index) {
                  <div class="item" [class]="item.severity">
                    <div class="ic"><mat-icon>{{ item.icon }}</mat-icon></div>
                    <div class="body">
                      <div class="r1"><strong>{{ item.title }}</strong>@if (item.metric) { <span class="metric">{{ item.metric }}</span> }</div>
                      <div class="detail">{{ item.detail }}</div>
                      @if (item.drillDown?.length) {
                        <button mat-button class="drill" (click)="drill.emit({ filters: item.drillDown!, label: item.title })"><mat-icon>filter_alt</mat-icon>Show these records</button>
                      }
                    </div>
                  </div>
                }
              </section>
            }
          }
        </div>
      </div>
    } @else if (loading()) {
      <div class="card loading"><span class="muted">Analysing the report data…</span></div>
    }`,
  styles: [`
    .aa { display: flex; flex-direction: column; gap: 14px; } .aa.dim { opacity: .6; }
    .summary { padding: 16px 18px; p { margin: 6px 0; line-height: 1.6; font-size: 14px; } }
    .row1 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; h2 { margin: 0; font-size: 16px; } }
    .spark { color: var(--rd-primary); }
    .meta { font-size: 11.5px; }
    .warn { display: flex; gap: 6px; align-items: center; color: var(--rd-warn); font-size: 12px; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .sections { display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 14px; }
    .sections.compact { grid-template-columns: 1fr; }
    .sec { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
    h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 2px; font-size: 14px; mat-icon { color: var(--rd-primary); font-size: 18px; width: 18px; height: 18px; } }
    .item { display: flex; gap: 10px; padding: 9px; border-radius: 10px; background: var(--rd-surface-2); border: 1px solid var(--rd-border); }
    .ic { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; flex: none; background: var(--rd-info-bg); color: var(--rd-info); mat-icon { font-size: 17px; width: 17px; height: 17px; } }
    .item.success .ic { background: var(--rd-good-bg); color: var(--rd-good); } .item.warning .ic { background: var(--rd-warn-bg); color: var(--rd-warn); }
    .item.critical .ic { background: var(--rd-bad-bg); color: var(--rd-bad); }
    .body { flex: 1; min-width: 0; }
    .r1 { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .metric { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .detail { font-size: 12.5px; color: var(--rd-muted); margin-top: 2px; line-height: 1.45; }
    .drill { margin-left: -8px; font-size: 12px; height: 28px; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .loading { padding: 30px; text-align: center; }
  `],
})
export class AiAnalysisComponent {
  readonly analysis = input<ReportAiAnalysis | null | undefined>(null);
  readonly loading = input(false);
  readonly compact = input(false);
  readonly refresh = output<void>();
  readonly drill = output<DrillEvent>();
  readonly sections = computed<{ title: string; icon: string; items: InsightItem[] }[]>(() => {
    const a = this.analysis();
    if (!a) return [];
    return [
      { title: 'Key findings', icon: 'fact_check', items: a.keyFindings },
      { title: 'Risk indicators', icon: 'warning', items: a.riskIndicators },
      { title: 'Important trends', icon: 'trending_up', items: a.trends },
      { title: 'Business unit comparison', icon: 'lan', items: a.businessUnitComparison },
      { title: 'Unusual patterns', icon: 'troubleshoot', items: a.unusualPatterns },
      { title: 'Recommendations', icon: 'lightbulb', items: a.recommendations },
    ];
  });
  private readonly clock = inject(ClockService);
  ago(iso: string) { return relativeTime(iso, this.clock.now()); }
}
