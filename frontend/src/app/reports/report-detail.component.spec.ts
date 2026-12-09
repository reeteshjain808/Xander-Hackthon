import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultLayout, moveColumnByKey, resizeColumn, toggleColumn } from '../core/column-layout';
import { ReportAnalytics } from '../core/models';
import { ExportService } from '../core/services';
import { COLUMNS, META, ROWS, ok, stubCanvas } from '../testing/fixtures';
import { ReportDetailComponent } from './report-detail.component';

const ANALYTICS: ReportAnalytics = {
  reportId: 'compliance', reportName: 'Compliance Report', totalRecords: 2, filterSummary: 'All records', generatedAt: new Date().toISOString(), isDemoData: true,
  kpis: [
    { key: 'total', label: 'Total vendors', icon: 'storefront', value: 2, display: '2', format: 'number', tone: 'neutral' },
    { key: 'nonCompliant', label: 'Non-compliant vendors', icon: 'gpp_bad', value: 1, display: '1', format: 'number', tone: 'bad', drillDown: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }] },
  ],
  charts: [
    { key: 'byStatus', title: 'Compliance distribution', type: 'donut', seriesNames: ['Records'], format: 'number', drillField: 'complianceStatus',
      points: [{ label: 'Compliant', values: [1], drillDown: [{ field: 'complianceStatus', operator: 'eq', value: 'Compliant' }] }, { label: 'Non-Compliant', values: [1], drillDown: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }] }] },
  ],
};

// Each test renders the full report page with every overview chart, which is slow when the whole suite runs in parallel.
describe('ReportDetailComponent', { timeout: 15_000 }, () => {
  beforeAll(() => stubCanvas());
  let http: HttpTestingController;

  const searchResult = (body: unknown, rows = ROWS) => ok({ reportId: 'compliance', reportName: 'Compliance Report', rows, total: rows.length, page: 1, pageSize: 25, totalPages: 1, appliedQuery: body, durationMs: 3 });

  async function setup() {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [ReportDetailComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReportDetailComponent);
    fixture.componentRef.setInput('reportId', 'compliance');
    fixture.detectChanges();
    await fixture.whenStable();

    http.expectOne('/api/reports/compliance').flush(ok(META));
    http.expectOne('/api/columns/compliance').flush(ok({ reportId: 'compliance', isDefault: true, columns: defaultLayout(COLUMNS) }));
    http.expectOne('/api/filters/compliance').flush(ok({ reportId: 'compliance', fields: [], dateTokens: [] }));
    fixture.detectChanges();
    const search = http.expectOne((r) => r.url === '/api/reports/compliance/search');
    expect(search.request.body.filters).toEqual([]);
    search.flush(searchResult(search.request.body));
    await new Promise((r) => setTimeout(r, 200));
    http.expectOne((r) => r.url === '/api/reports/compliance/analytics').flush(ok(ANALYTICS));
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  afterEach(() => http?.verify({ ignoreCancelled: true }));

  it('loads metadata, layout, rows and overview analytics', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    expect(c.meta()?.name).toBe('Compliance Report');
    expect(c.result()?.rows).toHaveLength(2);
    expect(c.analytics()?.kpis).toHaveLength(2);
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toContain('Compliance Report');
  });

  it('drilling into a KPI or chart filters the grid and the analytics together and opens the data tab', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    c.drill({ filters: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], label: 'Non-compliant vendors' });
    expect(c.tab()).toBe(1);
    const req = http.expectOne((r) => r.url === '/api/reports/compliance/search');
    expect(req.request.body.filters).toEqual([{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }]);
    req.flush(searchResult(req.request.body, [ROWS[0]]));
    await new Promise((r) => setTimeout(r, 200));
    const an = http.expectOne((r) => r.url === '/api/reports/compliance/analytics');
    expect(JSON.parse(an.request.params.get('q')!).filters).toEqual([{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }]);
    an.flush(ok(ANALYTICS));
  });

  it('quick business-unit filter replaces any existing filter on that field', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    c.setQuick('businessUnit', 'Construction Services');
    c.setQuick('businessUnit', 'Public Works');
    expect(c.query().filters).toEqual([{ field: 'businessUnit', operator: 'eq', value: 'Public Works' }]);
    http.match((r) => r.url === '/api/reports/compliance/search').filter((r) => !r.cancelled).forEach((r) => r.flush(searchResult(r.request.body)));
    await new Promise((r) => setTimeout(r, 200));
    http.match((r) => r.url === '/api/reports/compliance/analytics').filter((r) => !r.cancelled).forEach((r) => r.flush(ok(ANALYTICS)));
  });

  it('the AI Analysis tab requests analysis for the current filters', async () => {
    const fixture = await setup();
    fixture.componentInstance.onTab(2);
    await new Promise((r) => setTimeout(r, 200));
    const req = http.expectOne('/api/reports/compliance/ai-analysis');
    expect(req.request.body.filters).toEqual([]);
    req.flush(ok({ reportId: 'compliance', reportName: 'Compliance Report', mode: 'demo', provider: 'demo', generatedAt: new Date().toISOString(), basedOnRecords: 2, filterSummary: 'All records',
      executiveSummary: 'Summary', summarySource: 'template', keyFindings: [], trends: [], businessUnitComparison: [], unusualPatterns: [], riskIndicators: [], recommendations: [], warnings: [] }));
    expect(fixture.componentInstance.analysis()?.executiveSummary).toBe('Summary');
  });

  it('persists column changes and exports exactly the visible columns in order with widths, filters and sort', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    let layout = toggleColumn(c.layout(), 'premium', true);
    layout = toggleColumn(layout, 'vendorNumber', false);
    layout = moveColumnByKey(layout, 'premium', 'vendorName');
    layout = resizeColumn(layout, 'vendorName', 333);
    c.onLayout(layout);

    await new Promise((r) => setTimeout(r, 800));
    const save = http.expectOne('/api/columns/preferences');
    save.flush(ok({ reportId: 'compliance', isDefault: false, columns: layout }));
    expect(c.saveState()).toBe('saved');

    c.onSort([{ field: 'expirationDate', direction: 'desc' }]);
    http.expectOne((r) => r.url === '/api/reports/compliance/search').flush(searchResult({}));

    const exporter = TestBed.inject(ExportService);
    const spy = vi.spyOn(exporter, 'run').mockImplementation(() => undefined);
    c.export({ format: 'xlsx', kind: 'analytics' });
    const [reportId, request] = spy.mock.calls[0];
    expect(reportId).toBe('compliance');
    expect(request.format).toBe('xlsx');
    expect(request.kind).toBe('analytics');
    expect(request.columns).toEqual([
      { key: 'premium', width: 150 },
      { key: 'vendorName', width: 333 },
      { key: 'complianceStatus', width: 150 },
      { key: 'expirationDate', width: 130 },
    ]);
    expect(request.query.sort).toEqual([{ field: 'expirationDate', direction: 'desc' }]);
  });
});
