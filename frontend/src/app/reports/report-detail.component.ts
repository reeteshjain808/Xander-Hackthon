import { Component, DestroyRef, OnInit, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, Subject, Subscription, catchError, debounceTime, forkJoin, of, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { defaultLayout, normalizeLayout, sameLayout, visibleColumns } from '../core/column-layout';
import { decodeQuery, describeFilter, encodeQuery } from '../core/format';
import {
  AiQueryResponse, ColumnLayoutItem, FilterSpec, ReportAiAnalysis, ReportAnalytics, ReportMetadata, ReportQuery, ReportSearchResult, SortSpec, emptyQuery,
} from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { ExportService, NotifyService, errorMessage } from '../core/services';
import { AiAnalysisComponent, AnalyticsChartComponent, DrillEvent, ReportKpiComponent } from '../shared/analytics.components';
import { ColumnManagerComponent, SaveState } from '../shared/column-manager.component';
import { DATE_PRESETS, FilterBarComponent } from '../shared/filter-bar.component';
import { AnalyticsViewComponent, ExportMenuComponent, ExportPick } from '../shared/insights.components';
import { ReportGridComponent } from '../shared/report-grid/report-grid.component';
import { SaveReportData, SaveReportDialogComponent } from '../shared/ui.components';

const LOCAL_LAYOUT_KEY = (id: string) => `rd.layout.${id}`;
const TAB_NAMES = ['overview', 'data', 'ai'] as const;

/** Date presets for the overview quick filter (applied to the report's primary date column). */
const PERIODS: { label: string; from: string; to: string }[] = [
  { label: 'This month', from: 'startOfMonth', to: 'endOfMonth' },
  { label: 'Last month', from: 'startOfLastMonth', to: 'endOfLastMonth' },
  { label: 'Last 30 days', from: 'today-30', to: 'today' },
  { label: 'Last 90 days', from: 'today-90', to: 'today' },
  { label: 'This year', from: 'startOfYear', to: 'endOfYear' },
  { label: 'Last year', from: 'startOfLastYear', to: 'endOfLastYear' },
  { label: 'Next 30 days', from: 'today', to: 'today+30' },
];

@Component({
  selector: 'app-report-detail',
  imports: [
    RouterLink, FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, MatSidenavModule, MatTabsModule, MatSelectModule, MatFormFieldModule,
    ReportGridComponent, ColumnManagerComponent, FilterBarComponent, ExportMenuComponent, ReportKpiComponent, AnalyticsChartComponent,
    AiAnalysisComponent, AnalyticsViewComponent,
  ],
  templateUrl: './report-detail.component.html',
  styleUrl: './report-detail.component.scss',
})
export class ReportDetailComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly snack = inject(MatSnackBar);
  private readonly exporter = inject(ExportService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  readonly prefs = inject(PreferencesService);

  readonly reportId = input.required<string>();
  private readonly grid = viewChild(ReportGridComponent);

  readonly meta = signal<ReportMetadata | null>(null);
  readonly layout = signal<ColumnLayoutItem[]>([]);
  readonly query = signal<ReportQuery>(emptyQuery());
  readonly result = signal<ReportSearchResult | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly lookups = signal<Record<string, string[]>>({});
  lookupOptions(field: string): string[] { return this.lookups()[field] ?? []; }
  readonly analytics = signal<ReportAnalytics | null>(null);
  readonly analyticsLoading = signal(false);
  readonly analysis = signal<ReportAiAnalysis | null>(null);
  readonly analysisLoading = signal(false);
  readonly saveState = signal<SaveState>('default');
  readonly columnsOpen = signal(false);
  readonly savedReportName = signal<string | null>(null);
  readonly tab = signal(0);
  readonly followUp = signal('');
  readonly followUpBusy = signal(false);
  readonly followUpAnswer = signal<AiQueryResponse | null>(null);
  readonly periods = PERIODS;

  readonly columns = computed(() => this.meta()?.columns ?? []);
  readonly visibleCount = computed(() => visibleColumns(this.layout()).length);
  readonly buColumn = computed(() => this.meta()?.businessUnitColumn ?? null);
  readonly statusColumn = computed(() => (this.meta()?.statusColumn ? this.meta()!.columns.find((c) => c.key === this.meta()!.statusColumn) ?? null : null));
  readonly dateColumn = computed(() => (this.meta() ? this.meta()!.columns.find((c) => c.key === this.meta()!.primaryDateColumn) ?? null : null));
  readonly buValue = computed(() => this.filterValue(this.buColumn()));
  readonly statusValue = computed(() => this.filterValue(this.statusColumn()?.key ?? null));
  readonly periodValue = computed(() => {
    const d = this.dateColumn();
    const f = d ? this.query().filters.find((x) => x.field === d.key && x.operator === 'between') : null;
    return f ? PERIODS.find((p) => p.from === f.value && p.to === f.valueTo)?.label ?? 'custom' : '';
  });
  readonly filterChips = computed(() => this.query().filters.map((f) => describeFilter(f, this.columns().find((c) => c.key === f.field), this.prefs.prefs().dateFormat)));

  private readonly search$ = new Subject<void>();
  private readonly layoutSave$ = new Subject<ColumnLayoutItem[]>();
  private readonly analytics$ = new Subject<void>();
  private readonly analysis$ = new Subject<void>();
  private loadSub?: Subscription;
  private analysisStale = true;

  constructor() {
    effect(() => {
      const id = this.reportId();
      untracked(() => this.load(id));
    });
  }

  ngOnInit(): void {
    this.search$.pipe(
      switchMap(() => {
        this.loading.set(true);
        this.error.set(null);
        return this.api.search(this.reportId(), this.query(), this.savedReportName() ? 'saved' : undefined).pipe(
          catchError((e) => { this.loading.set(false); this.error.set(errorMessage(e)); return EMPTY; }),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => { this.result.set(r); this.loading.set(false); });

    this.analytics$.pipe(
      debounceTime(150),
      switchMap(() => {
        this.analyticsLoading.set(true);
        return this.api.analytics(this.reportId(), this.query()).pipe(catchError(() => { this.analyticsLoading.set(false); return EMPTY; }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((a) => { this.analytics.set(a); this.analyticsLoading.set(false); });

    this.analysis$.pipe(
      debounceTime(150),
      switchMap(() => {
        this.analysisLoading.set(true);
        this.analysisStale = false;
        return this.api.aiAnalysis(this.reportId(), this.query()).pipe(catchError(() => { this.analysisLoading.set(false); return EMPTY; }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((a) => { this.analysis.set(a); this.analysisLoading.set(false); });

    // Column layout auto-save (debounced). Falls back to a local copy when the API is unavailable.
    this.layoutSave$.pipe(
      debounceTime(700),
      switchMap((layout) => {
        this.saveState.set('saving');
        return this.api.saveColumns(this.reportId(), layout).pipe(catchError(() => { this.saveState.set('local'); return EMPTY; }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => { this.saveState.set('saved'); this.clearLocalLayout(); });
  }

  private load(id: string): void {
    this.loadSub?.unsubscribe();
    this.meta.set(null);
    this.result.set(null);
    this.analytics.set(null);
    this.analysis.set(null);
    this.followUpAnswer.set(null);
    this.error.set(null);
    this.savedReportName.set(null);
    const params = this.route.snapshot.queryParamMap;
    const fromUrl = decodeQuery(params.get('q'));
    const savedId = Number(params.get('saved')) || null;
    const tabName = params.get('tab');
    this.tab.set(Math.max(0, TAB_NAMES.indexOf((tabName ?? 'overview') as (typeof TAB_NAMES)[number])));

    this.loadSub = forkJoin({
      meta: this.api.report(id),
      prefs: this.api.columns(id),
      filters: this.api.filters(id),
      saved: savedId ? this.api.savedReport(savedId).pipe(catchError(() => of(null))) : of(null),
    }).subscribe({
      next: ({ meta, prefs, filters, saved }) => {
        this.meta.set(meta);
        const lookups: Record<string, string[]> = {};
        for (const f of filters.fields) if (f.options?.length) lookups[f.key] = f.options;
        this.lookups.set(lookups);

        // Column layout: saved report layout > server preferences > unsynced local copy > metadata default.
        let layout = prefs.isDefault ? defaultLayout(meta.columns) : prefs.columns;
        this.saveState.set(prefs.isDefault ? 'default' : 'saved');
        const local = this.readLocalLayout(id);
        if (local) { layout = local; this.saveState.set('local'); }
        if (saved?.columns?.length) layout = saved.columns;
        this.layout.set(normalizeLayout(meta.columns, layout));

        const base = emptyQuery(this.prefs.prefs().defaultPageSize);
        const q = saved?.query ?? fromUrl;
        this.query.set({ ...base, search: q?.search ?? null, filters: q?.filters ?? [], sort: q?.sort ?? [] });
        if (saved) {
          this.savedReportName.set(saved.name);
          this.tab.set(1);
          this.api.markSavedRun(saved.id).subscribe({ error: () => undefined });
        }
        this.refreshAll(false);
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  /** Every section uses the same filters: grid, overview analytics and AI analysis refresh together. */
  refreshAll(syncUrl = true): void {
    if (syncUrl) this.syncUrl();
    this.search$.next();
    this.analytics$.next();
    this.analysisStale = true;
    if (this.tab() === 2) this.analysis$.next();
  }

  onTab(index: number) {
    this.tab.set(index);
    if (index === 2 && (this.analysisStale || !this.analysis())) this.analysis$.next();
    this.syncUrl();
  }

  // ---------------- filters ----------------
  onFilters(filters: FilterSpec[]) {
    this.query.update((q) => ({ ...q, filters, page: 1 }));
    this.refreshAll();
  }

  onSearch(search: string) {
    this.query.update((q) => ({ ...q, search: search || null, page: 1 }));
    this.refreshAll();
  }

  onSort(sort: SortSpec[]) {
    this.query.update((q) => ({ ...q, sort, page: 1 }));
    this.syncUrl();
    this.search$.next(); // sorting does not change analytics
  }

  onPage(e: { page: number; pageSize: number }) {
    this.query.update((q) => ({ ...q, page: e.page, pageSize: e.pageSize }));
    this.search$.next();
  }

  private filterValue(field: string | null): string {
    if (!field) return '';
    const f = this.query().filters.find((x) => x.field === field && x.operator === 'eq');
    return f?.value ?? (this.query().filters.some((x) => x.field === field) ? '__other' : '');
  }

  /** Overview quick filters (business unit / status / period) replace any filter on the same field. */
  setQuick(field: string | null | undefined, value: string, kind: 'eq' | 'period' = 'eq') {
    if (!field) return;
    const others = this.query().filters.filter((f) => f.field !== field);
    let added: FilterSpec[] = [];
    if (value && kind === 'eq') added = [{ field, operator: 'eq', value }];
    if (value && kind === 'period') {
      const p = PERIODS.find((x) => x.label === value);
      if (p) added = [{ field, operator: 'between', value: p.from, valueTo: p.to }];
    }
    this.onFilters([...others, ...added]);
  }

  /** Chart / KPI / insight click: apply its filter to every section, show the matching records, offer undo. */
  drill(e: DrillEvent) {
    const previous = this.query().filters;
    const merged = [...previous.filter((f) => !e.filters.some((d) => d.field === f.field)), ...e.filters];
    this.onFilters(merged);
    this.tab.set(1);
    this.syncUrl();
    this.snack.open(`Filtered by ${e.label}`, 'Undo', { duration: 6000 }).onAction().subscribe(() => this.onFilters(previous));
  }

  removeFilter(index: number) { this.onFilters(this.query().filters.filter((_, i) => i !== index)); }
  clearFilters() { this.query.update((q) => ({ ...q, search: null })); this.onFilters([]); }

  private syncUrl() {
    const q = this.query();
    const hasState = !!(q.search || q.filters.length || q.sort.length);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: hasState ? encodeQuery(q) : null, saved: null, tab: TAB_NAMES[this.tab()] === 'overview' ? null : TAB_NAMES[this.tab()] },
      replaceUrl: true,
    });
  }

  // ---------------- column layout ----------------
  onLayout(layout: ColumnLayoutItem[]) {
    if (sameLayout(layout, this.layout())) return;
    this.layout.set(layout);
    this.writeLocalLayout(layout);
    this.saveState.set('saving');
    this.layoutSave$.next(layout);
  }

  resetLayout() {
    this.api.resetColumns(this.reportId()).subscribe({
      next: (p) => {
        this.layout.set(normalizeLayout(this.columns(), p.columns));
        this.clearLocalLayout();
        this.saveState.set('default');
        this.notify.success('Column layout reset to default.');
      },
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }

  autoFit() { this.grid()?.autoFitAll(); }

  private readLocalLayout(id: string): ColumnLayoutItem[] | null {
    try { const raw = localStorage.getItem(LOCAL_LAYOUT_KEY(id)); return raw ? JSON.parse(raw) : null; } catch { return null; }
  }
  private writeLocalLayout(layout: ColumnLayoutItem[]) {
    try { localStorage.setItem(LOCAL_LAYOUT_KEY(this.reportId()), JSON.stringify(layout)); } catch { /* ignore */ }
  }
  private clearLocalLayout() {
    try { localStorage.removeItem(LOCAL_LAYOUT_KEY(this.reportId())); } catch { /* ignore */ }
  }

  // ---------------- export / save ----------------
  export(pick: ExportPick) {
    const meta = this.meta();
    if (!meta) return;
    const columns = visibleColumns(this.layout()).map((c) => ({ key: c.key, width: c.width }));
    this.exporter.run(meta.id, {
      format: pick.format,
      kind: pick.kind,
      query: { ...this.query(), page: 1 },
      columns,
      title: this.savedReportName() ?? meta.name,
    }, pick.format === 'html');
  }

  saveReport() {
    const meta = this.meta();
    if (!meta) return;
    const data: SaveReportData = { title: 'Save report', name: this.savedReportName() ?? `${meta.name} – ${new Date().toLocaleDateString()}`, description: '', isFavorite: false };
    this.dialog.open(SaveReportDialogComponent, { data, autoFocus: 'first-tabbable' }).afterClosed().subscribe((r?: SaveReportData) => {
      if (!r) return;
      this.api.createSavedReport({
        name: r.name.trim(), description: r.description, isFavorite: r.isFavorite, reportId: meta.id,
        query: { ...this.query(), page: 1 }, columns: this.layout(),
      }).subscribe({
        next: (s) => { this.savedReportName.set(s.name); this.notify.success(`Saved “${s.name}”.`); },
        error: (e) => this.notify.error(errorMessage(e)),
      });
    });
  }

  refreshAnalysis() { this.analysis$.next(); }

  /** Follow-up question about the report currently open (context = this report + current filters). */
  askFollowUp(text?: string) {
    const t = (text ?? this.followUp()).trim();
    if (!t || this.followUpBusy()) return;
    this.followUpBusy.set(true);
    this.api.aiQuery(t, 'ai', { reportId: this.reportId(), query: { search: this.query().search, filters: this.query().filters, sort: this.query().sort } }).subscribe({
      next: (r) => {
        this.followUpBusy.set(false);
        this.followUp.set('');
        this.followUpAnswer.set(r);
        if (r.analysis && r.reportId === this.reportId() && r.intent === 'analysis') this.analysis.set(r.analysis);
      },
      error: (e) => { this.followUpBusy.set(false); this.notify.error(errorMessage(e)); },
    });
  }

  /** Apply the AI's answer (report + filters) to this page. */
  applyAnswer(r: AiQueryResponse) {
    if (!r.reportId || !r.query) return;
    if (r.reportId !== this.reportId()) {
      this.router.navigate(['/reports', r.reportId], { queryParams: { q: encodeQuery(r.query), tab: 'data' } });
      return;
    }
    this.query.update((q) => ({ ...q, search: r.query!.search ?? null, filters: r.query!.filters, sort: r.query!.sort, page: 1 }));
    this.refreshAll();
    this.tab.set(1);
  }

  askAssistant() {
    this.router.navigate(['/assistant'], { queryParams: { report: this.reportId(), ctx: encodeQuery(this.query()) } });
  }

  datePresets = DATE_PRESETS;
}
