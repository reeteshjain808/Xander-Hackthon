import { TestBed } from '@angular/core/testing';
import { ChartDto, KpiValue } from '../core/models';
import { stubCanvas } from '../testing/fixtures';
import { AnalyticsChartComponent, DrillEvent, ReportKpiComponent } from './analytics.components';

describe('analytics components', () => {
  beforeAll(() => stubCanvas());

  it('a KPI with a drill-down emits its filter when clicked; one without does not', async () => {
    await TestBed.configureTestingModule({ imports: [ReportKpiComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ReportKpiComponent);
    const events: DrillEvent[] = [];
    const kpi: KpiValue = { key: 'non', label: 'Non-compliant vendors', icon: 'gpp_bad', value: 75, display: '75', format: 'number', tone: 'bad', drillDown: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }] };
    fixture.componentRef.setInput('kpi', kpi);
    fixture.componentInstance.drill.subscribe((e) => events.push(e));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    expect(events[0].filters[0].value).toBe('Non-Compliant');
    expect(fixture.nativeElement.textContent).toContain('75');

    fixture.componentRef.setInput('kpi', { ...kpi, drillDown: undefined });
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    expect(events).toHaveLength(1);
  });

  it('a chart point click emits the drill-down for that point', async () => {
    await TestBed.configureTestingModule({ imports: [AnalyticsChartComponent] }).compileComponents();
    const fixture = TestBed.createComponent(AnalyticsChartComponent);
    const chart: ChartDto = {
      key: 'byBu', title: 'Defaults by business unit', type: 'hbar', seriesNames: ['Records'], format: 'number', drillField: 'businessUnit',
      points: [{ label: 'Public Works', values: [12], drillDown: [{ field: 'businessUnit', operator: 'eq', value: 'Public Works' }] }, { label: '(blank)', values: [1] }],
    };
    const events: DrillEvent[] = [];
    fixture.componentRef.setInput('chart', chart);
    fixture.componentInstance.drill.subscribe((e) => events.push(e));
    fixture.detectChanges();
    expect(fixture.componentInstance.drillable()).toBe(true);
    expect(fixture.componentInstance.labels()).toEqual(['Public Works', '(blank)']);
    fixture.componentInstance.onClick(0);
    fixture.componentInstance.onClick(1);
    expect(events).toHaveLength(1);
    expect(events[0].label).toContain('Public Works');
  });
});
