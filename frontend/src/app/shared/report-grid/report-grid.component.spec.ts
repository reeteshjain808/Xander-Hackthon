import { ComponentFixture, TestBed } from '@angular/core/testing';
import { defaultLayout, moveColumnByKey } from '../../core/column-layout';
import { ColumnLayoutItem, SortSpec } from '../../core/models';
import { COLUMNS, ROWS, stubCanvas } from '../../testing/fixtures';
import { ReportGridComponent, headerMinWidth } from './report-grid.component';

describe('ReportGridComponent', () => {
  beforeAll(() => stubCanvas());
  let fixture: ComponentFixture<ReportGridComponent>;
  let el: HTMLElement;
  let layoutEvents: ColumnLayoutItem[][];
  let sortEvents: SortSpec[][];
  let pageEvents: { page: number; pageSize: number }[];

  async function render(layout = defaultLayout(COLUMNS), sort: SortSpec[] = []) {
    fixture = TestBed.createComponent(ReportGridComponent);
    fixture.componentRef.setInput('columns', COLUMNS);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('rows', ROWS);
    fixture.componentRef.setInput('total', 42);
    fixture.componentRef.setInput('sort', sort);
    layoutEvents = []; sortEvents = []; pageEvents = [];
    fixture.componentInstance.layoutChange.subscribe((l) => layoutEvents.push(l));
    fixture.componentInstance.sortChange.subscribe((s) => sortEvents.push(s));
    fixture.componentInstance.pageChange.subscribe((p) => pageEvents.push(p));
    await fixture.whenStable();
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const headers = () => Array.from(el.querySelectorAll('thead th .th-label')).map((h) => h.textContent?.trim());

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ReportGridComponent] }).compileComponents();
  });

  it('renders only visible columns, in layout order, with their widths', async () => {
    await render(moveColumnByKey(defaultLayout(COLUMNS), 'expirationDate', 'vendorName'));
    expect(headers()).toEqual(['Expiration Date', 'Vendor Name', 'Vendor Number', 'Compliance Status']);
    const cols = Array.from(el.querySelectorAll('colgroup col')) as HTMLElement[];
    // Layout widths, raised where needed so the longest header word fits (headers wrap only between words).
    const expected = [['Expiration Date', 130], ['Vendor Name', 220], ['Vendor Number', 150], ['Compliance Status', 150]] as const;
    expect(cols.map((c) => c.style.width)).toEqual(expected.map(([h, w]) => Math.max(w, headerMinWidth(h)) + 'px'));
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(el.querySelector('tbody td .chip')?.textContent?.trim()).toBe('Non-Compliant');
  });

  it('never makes a column narrower than its longest header word plus the header controls', () => {
    expect(headerMinWidth('Outstanding Deficiencies')).toBe(headerMinWidth('Deficiencies'));
    expect(headerMinWidth('Deficiencies')).toBeGreaterThan(headerMinWidth('Unit'));
    expect(headerMinWidth('Insured / Account')).toBe(headerMinWidth('Account'));
  });

  it('cycles sort asc → desc → none when a header is clicked', async () => {
    await render();
    (el.querySelector('thead th .th-btn') as HTMLButtonElement).click();
    expect(sortEvents.at(-1)).toEqual([{ field: 'vendorName', direction: 'asc' }]);
    await render(defaultLayout(COLUMNS), [{ field: 'vendorName', direction: 'asc' }]);
    (el.querySelector('thead th .th-btn') as HTMLButtonElement).click();
    expect(sortEvents.at(-1)).toEqual([{ field: 'vendorName', direction: 'desc' }]);
    expect(el.querySelector('thead th')!.getAttribute('aria-sort')).toBe('ascending');
  });

  it('reorders columns via drag and drop on headers', async () => {
    await render();
    const ths = el.querySelectorAll('thead th');
    const dt = { setData: () => undefined, effectAllowed: '' } as unknown as DataTransfer;
    const ev = (type: string) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: dt });
    ths[3].dispatchEvent(ev('dragstart'));
    ths[0].dispatchEvent(ev('dragover'));
    ths[0].dispatchEvent(ev('drop'));
    const visible = layoutEvents.at(-1)!.filter((c) => c.visible).sort((a, b) => a.order - b.order).map((c) => c.key);
    expect(visible).toEqual(['expirationDate', 'vendorName', 'vendorNumber', 'complianceStatus']);
  });

  it('resizes a column with the keyboard and auto-fits on double-click', async () => {
    await render();
    const handle = el.querySelector('thead th .resize-handle') as HTMLElement;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(layoutEvents.at(-1)!.find((c) => c.key === 'vendorName')!.width).toBe(230);
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const fitted = layoutEvents.at(-1)!.find((c) => c.key === 'vendorName')!.width;
    expect(fitted).toBeGreaterThan(220); // long vendor name in the data
  });

  it('auto-fits all visible columns', async () => {
    await render();
    const result = fixture.componentInstance.autoFitAll();
    expect(layoutEvents).toHaveLength(1);
    expect(result.filter((c) => c.visible).every((c) => c.width >= 60 && c.width <= 480)).toBe(true);
  });

  it('emits page changes from the paginator and shows an empty state', async () => {
    await render();
    fixture.componentInstance.onPage({ pageIndex: 2, pageSize: 50, length: 42 });
    expect(pageEvents.at(-1)).toEqual({ page: 3, pageSize: 50 });
    fixture.componentRef.setInput('rows', []);
    fixture.detectChanges();
    expect(el.textContent).toContain('No matching records');
  });
});
