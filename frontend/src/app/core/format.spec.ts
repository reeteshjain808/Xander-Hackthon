import { COLUMNS } from '../testing/fixtures';
import { decodeQuery, describeFilter, encodeQuery, formatCell, formatDate, friendlyValue, parseDate, statusTone } from './format';

describe('format helpers', () => {
  it('parses API dates as calendar dates without timezone shift', () => {
    const d = parseDate('2026-12-01T00:00:00')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
    expect(parseDate(null)).toBeNull();
  });

  it('formats dates in each supported format', () => {
    expect(formatDate('2026-03-05T00:00:00')).toBe('03/05/2026');
    expect(formatDate('2026-03-05', 'yyyy-MM-dd')).toBe('2026-03-05');
    expect(formatDate('2026-03-05', 'dd MMM yyyy')).toBe('05 Mar 2026');
  });

  it('formats cells by column type', () => {
    const premium = COLUMNS.find((c) => c.key === 'premium')!;
    const count = COLUMNS.find((c) => c.key === 'deficiencyCount')!;
    expect(formatCell(premium, 1234.5)).toBe('$1,234.50');
    expect(formatCell(count, 12000)).toBe('12,000');
    expect(formatCell(premium, null)).toBe('');
  });

  it('round-trips report queries through the URL encoding', () => {
    const q = { search: 'llc', filters: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], sort: [{ field: 'vendorName', direction: 'desc' as const }] };
    const decoded = decodeQuery(encodeQuery(q))!;
    expect(decoded.search).toBe('llc');
    expect(decoded.filters).toEqual(q.filters);
    expect(decoded.sort).toEqual(q.sort);
    expect(decodeQuery('%%%not-json')).toBeNull();
  });

  it('describes filters with friendly date tokens', () => {
    const exp = COLUMNS.find((c) => c.key === 'expirationDate')!;
    expect(describeFilter({ field: 'expirationDate', operator: 'between', value: 'today', valueTo: 'today+30' }, exp)).toBe('Expiration Date between today – today + 30d');
    expect(describeFilter({ field: 'complianceStatus', operator: 'in', values: ['A', 'B'] })).toBe('complianceStatus is any of A, B');
    expect(friendlyValue('startOfLastMonth')).toBe('start of last month');
  });

  it('maps status values to tones', () => {
    expect(statusTone('Non-Compliant')).toBe('bad');
    expect(statusTone('Active')).toBe('good');
    expect(statusTone('Pending Renewal')).toBe('warn');
    expect(statusTone('In Progress')).toBe('info');
    expect(statusTone('Whatever')).toBe('neutral');
  });
});
