import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { defaultLayout, normalizeLayout, visibleColumns } from '../core/column-layout';
import { describeFilter, encodeQuery } from '../core/format';
import { AiQueryResponse, ColumnLayoutItem, FilterSpec, ReportMetadata, ReportSearchResult, SortSpec } from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { ExportService, errorMessage } from '../core/services';
import { AnalyticsViewComponent, ExportMenuComponent, ExportPick } from './insights.components';
import { AiAnalysisComponent } from './analytics.components';
import { ReportGridComponent } from './report-grid/report-grid.component';
import { ModeBadgeComponent } from './ui.components';

/** Renders an AI assistant answer: interpretation, applied filters, analytics, a live result grid and insights. */
@Component({
  selector: 'app-ai-result',
  imports: [MatIconModule, MatButtonModule, MatTooltipModule, ModeBadgeComponent, ReportGridComponent, AnalyticsViewComponent, AiAnalysisComponent, ExportMenuComponent],
  template: `
    @let r = response();
    <div class="res">
      <div class="head">
        <app-mode-badge [mode]="r.mode" [model]="r.model" [label]="r.mode === 'live' ? 'Claude' : 'Demo parser'" />
        @if (r.reportName) { <span class="chip primary"><mat-icon>table_chart</mat-icon>{{ r.reportName }}</span> }
        <span class="chip" [class.good]="r.confidence === 'high'" [class.warn]="r.confidence === 'low'">{{ r.confidence }} confidence</span>
      </div>
      <p class="interp">{{ r.interpretation }}</p>
      @if (filterText().length) {
        <div class="filters">@for (f of filterText(); track f) { <span class="filter-chip">{{ f }}</span> }</div>
      }
      @for (w of r.warnings; track w) { <div class="warn"><mat-icon>info</mat-icon>{{ w }}</div> }

      @if (r.analytics) { <div class="card card-pad section"><app-analytics-view [analytics]="r.analytics" /></div> }

      @if (meta() && result()) {
        <div class="card section grid-card">
          <div class="bar">
            <strong>{{ result()!.total.toLocaleString() }}</strong>&nbsp;matching records
            <span class="spacer"></span>
            <button mat-stroked-button (click)="openInReport()"><mat-icon>open_in_new</mat-icon>Open in report</button>
            <app-export-menu (pick)="export($event)" />
          </div>
          <app-report-grid [columns]="meta()!.columns" [layout]="layout()" [rows]="result()!.rows" [total]="result()!.total"
            [page]="result()!.page" [pageSize]="result()!.pageSize" [sort]="sort()" [loading]="loading()" maxHeight="420px" [pageSizeOptions]="[10, 25, 50]"
            (layoutChange)="layout.set($event)" (sortChange)="onSort($event)" (pageChange)="onPage($event.page, $event.pageSize)" />
        </div>
        @if (error()) { <div class="warn">{{ error() }}</div> }
      }

      @if (r.analysis) { <div class="section"><app-ai-analysis [analysis]="r.analysis" [compact]="r.intent !== 'analysis'" (drill)="openInReport($event.filters)" /></div> }

      @if (!r.reportId && r.suggestions.length) {
        <div class="sugs"><span class="muted">Try:</span>@for (s of r.suggestions; track s) { <span class="chip">{{ s }}</span> }</div>
      }
    </div>`,
  styles: [`
    .res { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .head { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .interp { margin: 0; font-size: 14px; line-height: 1.5; }
    .filters { display: flex; gap: 6px; flex-wrap: wrap; }
    .warn { display: flex; gap: 6px; align-items: center; color: var(--rd-warn); font-size: 12.5px; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .section { margin-top: 4px; }
    .grid-card { overflow: hidden; }
    .bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; font-size: 13px; flex-wrap: wrap; }
    .sugs { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  `],
})
export class AiResultComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly exporter = inject(ExportService);
  private readonly prefs = inject(PreferencesService);
  readonly response = input.required<AiQueryResponse>();

  readonly meta = signal<ReportMetadata | null>(null);
  readonly layout = signal<ColumnLayoutItem[]>([]);
  readonly result = signal<ReportSearchResult | null>(null);
  readonly sort = signal<SortSpec[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly filterText = computed(() => {
    const r = this.response();
    const cols = this.meta()?.columns ?? [];
    return (r.query?.filters ?? []).map((f) => describeFilter(f, cols.find((c) => c.key === f.field), this.prefs.prefs().dateFormat));
  });

  constructor() {
    effect(() => {
      const r = this.response();
      untracked(() => {
        this.result.set(r.result ?? null);
        this.sort.set(r.query?.sort ?? []);
        if (!r.reportId) return;
        this.api.report(r.reportId).subscribe((m) => {
          this.meta.set(m);
          this.api.columns(r.reportId!).subscribe({
            next: (p) => this.layout.set(normalizeLayout(m.columns, p.columns)),
            error: () => this.layout.set(defaultLayout(m.columns)),
          });
        });
      });
    });
  }

  private fetch(page: number, pageSize: number) {
    const r = this.response();
    if (!r.reportId || !r.query) return;
    this.loading.set(true);
    this.api.search(r.reportId, { ...r.query, sort: this.sort(), page, pageSize }).subscribe({
      next: (res) => { this.result.set(res); this.loading.set(false); },
      error: (e) => { this.error.set(errorMessage(e)); this.loading.set(false); },
    });
  }

  onSort(sort: SortSpec[]) { this.sort.set(sort); this.fetch(1, this.result()?.pageSize ?? 25); }
  onPage(page: number, pageSize: number) { this.fetch(page, pageSize); }

  /** Opens the matching records in the relevant report (data tab, or AI Analysis for analysis answers). */
  openInReport(filters?: FilterSpec[]) {
    const r = this.response();
    if (!r.reportId) return;
    const q = { ...r.query!, sort: this.sort(), filters: filters ? [...(r.query?.filters ?? []).filter((f) => !filters.some((d) => d.field === f.field)), ...filters] : r.query?.filters ?? [] };
    this.router.navigate(['/reports', r.reportId], { queryParams: { q: encodeQuery(q), tab: r.intent === 'analysis' && !filters ? 'ai' : 'data' } });
  }

  export(pick: ExportPick) {
    const r = this.response();
    if (!r.reportId || !r.query) return;
    this.exporter.run(r.reportId, {
      format: pick.format,
      kind: pick.kind,
      query: { ...r.query, sort: this.sort(), page: 1 },
      columns: visibleColumns(this.layout()).map((c) => ({ key: c.key, width: c.width })),
      title: `${r.reportName} – ${r.text}`.slice(0, 120),
    }, pick.format === 'html');
  }
}
