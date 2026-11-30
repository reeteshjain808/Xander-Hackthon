import { ColumnDefinition, FilterSpec, ReportQuery } from './models';
import { DateFormat } from './preferences.service';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const currency2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const number = new Intl.NumberFormat('en-US');

/** Parses API dates ("2026-11-30T00:00:00") as calendar dates without timezone shifting. */
export function parseDate(value: unknown): Date | null {
  if (value == null || value === '') return null;
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m && !/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: unknown, fmt: DateFormat = 'MM/dd/yyyy'): string {
  const d = parseDate(value);
  if (!d) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  switch (fmt) {
    case 'yyyy-MM-dd': return `${d.getFullYear()}-${mm}-${dd}`;
    case 'dd MMM yyyy': return `${dd} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    default: return `${mm}/${dd}/${d.getFullYear()}`;
  }
}

export function formatCurrency(value: unknown, cents = false): string {
  const n = Number(value);
  return Number.isFinite(n) ? (cents ? currency2 : currency).format(n) : '';
}

export function formatNumber(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? number.format(n) : '';
}

export function compactNumber(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return number.format(value);
}

export function formatCell(col: ColumnDefinition, value: unknown, dateFormat: DateFormat = 'MM/dd/yyyy'): string {
  if (value == null || value === '') return '';
  switch (col.type) {
    case 'Date': return formatDate(value, dateFormat);
    case 'Currency': return formatCurrency(value, true);
    case 'Number': return formatNumber(value);
    default: return String(value);
  }
}

/** "5 min ago" style label. Pass `now` from ClockService in templates so the value is stable within a render. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  const diff = Math.round((now - then) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** CSS modifier for status-like values so chips get a semantic colour. */
export function statusTone(value: unknown): 'good' | 'bad' | 'warn' | 'neutral' | 'info' {
  const v = String(value ?? '').toLowerCase();
  if (['active', 'compliant', 'completed', 'received', 'renewed', 'low', 'yes'].includes(v)) return 'good';
  if (['non-compliant', 'expired', 'cancelled', 'declined', 'suspended', 'missing', 'critical', 'default', 'open – major', 'major'].includes(v)) return 'bad';
  if (['pending renewal', 'partially compliant', 'on hold', 'high', 'pending', 'pending review', 'open – minor', 'elevated', 'referral'].includes(v)) return 'warn';
  if (['new', 'in progress', 'under review', 'medium', 'waived', 'future', 'moderate', 'minor'].includes(v)) return 'info';
  return 'neutral';
}

const TOKEN_LABELS: Record<string, string> = {
  today: 'today', startOfMonth: 'start of month', endOfMonth: 'end of month', startOfLastMonth: 'start of last month',
  endOfLastMonth: 'end of last month', startOfNextMonth: 'start of next month', endOfNextMonth: 'end of next month',
  startOfYear: 'start of year', endOfYear: 'end of year', startOfLastYear: 'start of last year', endOfLastYear: 'end of last year',
  startOfWeek: 'start of week',
};

export function friendlyValue(value: string | null | undefined, col?: ColumnDefinition, fmt: DateFormat = 'MM/dd/yyyy'): string {
  if (value == null) return '';
  if (TOKEN_LABELS[value]) return TOKEN_LABELS[value];
  const m = /^today([+-])(\d+)$/.exec(value);
  if (m) return m[1] === '+' ? `today + ${m[2]}d` : `today − ${m[2]}d`;
  if (col?.type === 'Date' && /^\d{4}-\d{2}-\d{2}/.test(value)) return formatDate(value, fmt);
  if (col?.type === 'Currency') return formatCurrency(value);
  return value;
}

export const OPERATOR_LABELS: Record<string, string> = {
  eq: 'is', neq: 'is not', contains: 'contains', startsWith: 'starts with', endsWith: 'ends with', in: 'is any of',
  gt: '>', gte: '≥', lt: '<', lte: '≤', between: 'between', isEmpty: 'is empty', isNotEmpty: 'is not empty',
};

export function describeFilter(f: FilterSpec, col?: ColumnDefinition, fmt: DateFormat = 'MM/dd/yyyy'): string {
  const header = col?.header ?? f.field;
  const op = OPERATOR_LABELS[f.operator] ?? f.operator;
  if (f.operator === 'between') return `${header} ${op} ${friendlyValue(f.value, col, fmt)} – ${friendlyValue(f.valueTo, col, fmt)}`;
  if (f.operator === 'in') return `${header} ${op} ${(f.values ?? []).join(', ')}`;
  if (f.operator === 'isEmpty' || f.operator === 'isNotEmpty') return `${header} ${op}`;
  return `${header} ${op} ${friendlyValue(f.value, col, fmt)}`;
}

/** Encodes a query for the URL (?q=...) so report views are shareable and AI results can be opened in the report page. */
export function encodeQuery(q: Partial<ReportQuery>): string {
  const slim = { s: q.search || undefined, f: q.filters?.length ? q.filters : undefined, o: q.sort?.length ? q.sort : undefined };
  return encodeURIComponent(JSON.stringify(slim));
}

export function decodeQuery(raw: string | null | undefined): Partial<ReportQuery> | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(decodeURIComponent(raw));
    return { search: o.s ?? null, filters: Array.isArray(o.f) ? o.f : [], sort: Array.isArray(o.o) ? o.o : [] };
  } catch {
    return null;
  }
}
