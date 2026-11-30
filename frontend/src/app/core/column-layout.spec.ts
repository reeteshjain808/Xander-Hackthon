import { COLUMNS } from '../testing/fixtures';
import {
  MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, autoFitWidth, defaultLayout, moveColumn, moveColumnByKey, normalizeLayout, resizeColumn,
  sameLayout, setAllVisible, toggleColumn, totalWidth, visibleColumns,
} from './column-layout';

describe('column-layout', () => {
  const base = () => defaultLayout(COLUMNS);

  it('builds the default layout from metadata', () => {
    const layout = base();
    expect(layout.map((c) => c.key)).toEqual(COLUMNS.map((c) => c.key));
    expect(visibleColumns(layout).map((c) => c.key)).toEqual(['vendorName', 'vendorNumber', 'complianceStatus', 'expirationDate']);
  });

  it('normalises: drops unknown keys and duplicates, appends missing columns hidden, clamps widths', () => {
    const result = normalizeLayout(COLUMNS, [
      { key: 'trade', visible: true, width: 5000, order: 0 },
      { key: 'TRADE', visible: false, width: 100, order: 1 },
      { key: 'hacker', visible: true, width: 100, order: 2 },
      { key: 'premium', visible: true, width: 10, order: 3 },
    ]);
    expect(result).toHaveLength(COLUMNS.length);
    expect(result[0]).toEqual({ key: 'trade', visible: true, width: MAX_COLUMN_WIDTH, order: 0 });
    expect(result[1]).toEqual({ key: 'premium', visible: true, width: MIN_COLUMN_WIDTH, order: 1 });
    expect(result.slice(2).every((c) => !c.visible)).toBe(true);
    expect(result.map((c) => c.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('always keeps at least one visible column', () => {
    const hidden = normalizeLayout(COLUMNS, COLUMNS.map((c, i) => ({ key: c.key, visible: false, width: 100, order: i })));
    expect(visibleColumns(hidden)).toHaveLength(1);
    let layout = setAllVisible(base(), false);
    expect(visibleColumns(layout)).toHaveLength(1);
    const only = visibleColumns(layout)[0].key;
    layout = toggleColumn(layout, only, false);
    expect(visibleColumns(layout)).toHaveLength(1);
  });

  it('adds and removes columns (selecting 7 of N or fewer)', () => {
    let layout = toggleColumn(base(), 'premium', true);
    expect(visibleColumns(layout).map((c) => c.key)).toContain('premium');
    layout = toggleColumn(layout, 'vendorNumber', false);
    expect(visibleColumns(layout).map((c) => c.key)).not.toContain('vendorNumber');
    expect(visibleColumns(setAllVisible(layout, true))).toHaveLength(COLUMNS.length);
  });

  it('reorders by index and by key', () => {
    const moved = moveColumn(base(), 0, 2);
    expect(moved.slice(0, 3).map((c) => c.key)).toEqual(['vendorNumber', 'complianceStatus', 'vendorName']);
    const byKey = moveColumnByKey(base(), 'expirationDate', 'vendorName');
    expect(visibleColumns(byKey)[0].key).toBe('expirationDate');
    expect(moveColumn(base(), 0, 99)).toEqual(base());
  });

  it('resizes within bounds and computes total width of visible columns', () => {
    const layout = resizeColumn(base(), 'vendorName', 9999);
    expect(layout.find((c) => c.key === 'vendorName')!.width).toBe(MAX_COLUMN_WIDTH);
    expect(totalWidth(base())).toBe(220 + 150 + 150 + 130);
    expect(sameLayout(base(), base())).toBe(true);
    expect(sameLayout(base(), layout)).toBe(false);
  });

  it('auto-fits to the widest of header and content', () => {
    const measure = (s: string) => s.length * 7;
    expect(autoFitWidth('ID', ['1', '22'], measure)).toBe(Math.max(2 * 7 + 52, 2 * 7 + 28, MIN_COLUMN_WIDTH));
    const long = autoFitWidth('Name', ['x'.repeat(40)], measure);
    expect(long).toBe(40 * 7 + 28);
    expect(autoFitWidth('Name', ['x'.repeat(400)], measure)).toBe(480);
  });
});
