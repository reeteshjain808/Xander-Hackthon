import { TestBed } from '@angular/core/testing';
import { defaultLayout, visibleColumns } from '../core/column-layout';
import { ColumnLayoutItem, FilterSpec } from '../core/models';
import { COLUMNS } from '../testing/fixtures';
import { ColumnManagerComponent } from './column-manager.component';
import { FilterBarComponent } from './filter-bar.component';

describe('ColumnManagerComponent', () => {
  it('shows/hides columns, reorders with buttons and never hides the last column', async () => {
    await TestBed.configureTestingModule({ imports: [ColumnManagerComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ColumnManagerComponent);
    const events: ColumnLayoutItem[][] = [];
    fixture.componentRef.setInput('columns', COLUMNS);
    fixture.componentRef.setInput('layout', defaultLayout(COLUMNS));
    fixture.componentInstance.layoutChange.subscribe((l) => events.push(l));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.textContent).toContain('4 of 7 shown');
    const c = fixture.componentInstance;
    c.emit(c.toggle('premium', true));
    expect(visibleColumns(events.at(-1)!).map((x) => x.key)).toContain('premium');

    c.emit(c.move(0, 1));
    expect(events.at(-1)!.sort((a, b) => a.order - b.order)[0].key).toBe('vendorNumber');

    const single = defaultLayout(COLUMNS).map((x, i) => ({ ...x, visible: i === 0 }));
    fixture.componentRef.setInput('layout', single);
    fixture.detectChanges();
    const before = events.length;
    c.emit(c.toggle('vendorName', false));
    expect(events.length).toBe(before); // unchanged layout is not emitted
  });

  it('filters the column list by name', async () => {
    await TestBed.configureTestingModule({ imports: [ColumnManagerComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ColumnManagerComponent);
    fixture.componentRef.setInput('columns', COLUMNS);
    fixture.componentRef.setInput('layout', defaultLayout(COLUMNS));
    fixture.componentInstance.filter.set('vendor');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.item')).toHaveLength(2);
  });
});

describe('FilterBarComponent', () => {
  it('applies structured filters, removes chips and debounces search', async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({ imports: [FilterBarComponent] }).compileComponents();
    const fixture = TestBed.createComponent(FilterBarComponent);
    const filters: FilterSpec[][] = [];
    const searches: string[] = [];
    fixture.componentRef.setInput('columns', COLUMNS);
    fixture.componentRef.setInput('filters', [{ field: 'complianceStatus', operator: 'eq', value: 'Compliant' }]);
    fixture.componentInstance.filtersChange.subscribe((f) => filters.push(f));
    fixture.componentInstance.searchChange.subscribe((s) => searches.push(s));
    fixture.detectChanges();
    const c = fixture.componentInstance;

    expect(fixture.nativeElement.textContent).toContain('Compliance Status is Compliant');

    c.toggleEditor();
    c.addDraft();
    const draft = c.drafts()[1];
    c.setField(draft, 'deficiencyCount');
    draft.operator = 'gt';
    draft.value = '2';
    c.apply();
    expect(filters.at(-1)).toEqual([
      { field: 'complianceStatus', operator: 'eq', value: 'Compliant', valueTo: null },
      { field: 'deficiencyCount', operator: 'gt', value: '2', valueTo: null },
    ]);

    c.toggleEditor();
    c.addDraft();
    c.setField(c.drafts().at(-1)!, 'vendorName');
    c.apply(); // empty value -> validation error, nothing emitted
    expect(c.error()).toContain('Vendor Name');

    c.remove(0);
    expect(filters.at(-1)).toEqual([]);

    c.onSearch('glaz');
    c.onSearch('glazing');
    vi.advanceTimersByTime(450);
    expect(searches).toEqual(['glazing']);
    vi.useRealTimers();
  });
});

describe('chart colours', () => {
  it('uses theme variables for the palette and adds transparency to resolved colours', async () => {
    const { CHART_COLORS, withAlpha } = await import('./chart.component');
    expect(CHART_COLORS[0]).toBe('var(--rd-chart-1)');
    expect(CHART_COLORS).toHaveLength(10);
    expect(withAlpha('rgb(37, 99, 235)', 0.13)).toBe('rgba(37, 99, 235, 0.13)');
    expect(withAlpha('#2563eb', 0.5)).toBe('#2563eb80');
    expect(withAlpha('hsl(10 50% 50%)', 0.5)).toBe('hsl(10 50% 50%)');
  });
});
