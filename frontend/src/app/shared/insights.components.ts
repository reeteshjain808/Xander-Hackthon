import { Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { formatCurrency, formatNumber } from '../core/format';
import { AnalyticsResult, ExportFormat, ExportKind } from '../core/models';
import { ExportService } from '../core/services';
import { ChartComponent } from './chart.component';

/** Renders analytics returned by the AI assistant (rankings, period comparisons) as a chart + table. */
@Component({
  selector: 'app-analytics-view',
  imports: [ChartComponent, MatIconModule],
  template: `
    @if (analytics(); as a) {
      <div class="an">
        <div class="an-title"><mat-icon>{{ a.type === 'groupBy' ? 'leaderboard' : 'compare_arrows' }}</mat-icon>{{ a.title }}</div>
        @if (a.summary) { <div class="muted sum">{{ a.summary }}</div> }
        <div class="an-body">
          <app-chart [type]="'bar'" [labels]="labels()" [series]="series()" [horizontal]="a.type === 'groupBy'" [money]="a.metric === 'sum' && isMoney()" [height]="a.type === 'groupBy' ? 40 + a.points.length * 34 : 220" />
          <table class="mini">
            <thead><tr><th>{{ a.groupByHeader ?? 'Period' }}</th><th class="num">Records</th>@if (a.metric === 'sum') { <th class="num">{{ a.metricHeader }}</th> }</tr></thead>
            <tbody>@for (p of a.points; track p.label) {
              <tr><td>{{ p.label }}</td><td class="num">{{ num(p.count) }}</td>@if (a.metric === 'sum') { <td class="num">{{ isMoney() ? money(p.total) : num(p.total) }}</td> }</tr>
            }</tbody>
          </table>
        </div>
      </div>
    }`,
  styles: [`
    .an { display: flex; flex-direction: column; gap: 8px; }
    .an-title { display: flex; align-items: center; gap: 8px; font-weight: 600; mat-icon { color: var(--rd-primary); } }
    .sum { font-size: 12.5px; }
    .an-body { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(220px, 1fr); gap: 16px; align-items: start; }
    .mini { width: 100%; border-collapse: collapse; font-size: 12.5px;
      th { text-align: left; color: var(--rd-muted); font-weight: 600; padding: 6px 8px; border-bottom: 1px solid var(--rd-border); }
      td { padding: 6px 8px; border-bottom: 1px solid var(--rd-border); } .num { text-align: right; font-variant-numeric: tabular-nums; } }
    @media (max-width: 800px) { .an-body { grid-template-columns: 1fr; } }
  `],
})
export class AnalyticsViewComponent {
  readonly analytics = input<AnalyticsResult | null | undefined>(null);
  readonly labels = computed(() => this.analytics()?.points.map((p) => p.label) ?? []);
  readonly isMoney = computed(() => /premium|amount/i.test(this.analytics()?.metricHeader ?? ''));
  readonly series = computed(() => {
    const a = this.analytics();
    if (!a) return [];
    return a.metric === 'sum'
      ? [{ label: a.metricHeader ?? 'Total', data: a.points.map((p) => p.total) }]
      : [{ label: 'Records', data: a.points.map((p) => p.count) }];
  });
  num(v: number) { return formatNumber(v); }
  money(v: number) { return formatCurrency(v); }
}

export interface ExportPick { format: ExportFormat; kind: ExportKind; }

/** Export dropdown with two options: report data and report analytics. Both use the current filters, sort, columns, order and widths. */
@Component({
  selector: 'app-export-menu',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule],
  template: `
    <button mat-flat-button [matMenuTriggerFor]="menu" [disabled]="disabled() || !!exporter.busy()">
      @if (exporter.busy()) { <mat-spinner diameter="16" class="sp" /> } @else { <mat-icon>download</mat-icon> } Download
    </button>
    <mat-menu #menu="matMenu" xPosition="before" class="export-menu">
      <div class="grp">Download report data</div>
      <div class="hint">Filtered rows · your columns, order and widths</div>
      <button mat-menu-item (click)="pick.emit({ format: 'xlsx', kind: 'data' })"><mat-icon class="x">grid_on</mat-icon>Excel (.xlsx)</button>
      <button mat-menu-item (click)="pick.emit({ format: 'pdf', kind: 'data' })"><mat-icon class="p">picture_as_pdf</mat-icon>PDF</button>
      <button mat-menu-item (click)="pick.emit({ format: 'csv', kind: 'data' })"><mat-icon>csv</mat-icon>CSV</button>
      <button mat-menu-item (click)="pick.emit({ format: 'json', kind: 'data' })"><mat-icon>data_object</mat-icon>JSON</button>
      <button mat-menu-item (click)="pick.emit({ format: 'html', kind: 'data' })"><mat-icon>print</mat-icon>Print data</button>
      @if (analytics()) {
        <div class="grp sep">Download report analytics</div>
        <div class="hint">KPIs, charts, AI observations + data</div>
        <button mat-menu-item (click)="pick.emit({ format: 'xlsx', kind: 'analytics' })"><mat-icon class="x">insert_chart</mat-icon>Analytics Excel</button>
        <button mat-menu-item (click)="pick.emit({ format: 'pdf', kind: 'analytics' })"><mat-icon class="p">picture_as_pdf</mat-icon>Analytics PDF</button>
        <button mat-menu-item (click)="pick.emit({ format: 'csv', kind: 'analytics' })"><mat-icon>csv</mat-icon>Analytics CSV</button>
        <button mat-menu-item (click)="pick.emit({ format: 'html', kind: 'analytics' })"><mat-icon>print</mat-icon>Print analytics</button>
      }
    </mat-menu>`,
  styles: [`.grp { font-size: 12px; font-weight: 700; padding: 8px 16px 0; } .grp.sep { border-top: 1px solid var(--rd-border); margin-top: 6px; padding-top: 10px; }
    .hint { font-size: 11px; color: var(--rd-muted); padding: 0 16px 6px; } .x { color: var(--rd-good); } .p { color: var(--rd-bad); } .sp { display: inline-block; margin-right: 6px; }`],
})
export class ExportMenuComponent {
  readonly exporter = inject(ExportService);
  readonly disabled = input(false);
  readonly analytics = input(true);
  readonly pick = output<ExportPick>();
}
