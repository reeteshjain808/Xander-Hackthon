import { ColumnDefinition, ReportMetadata } from '../core/models';

function col(key: string, header: string, type: ColumnDefinition['type'], defaultVisible: boolean, extra: Partial<ColumnDefinition> = {}): ColumnDefinition {
  const ops: Record<string, string[]> = {
    String: ['eq', 'neq', 'contains', 'startsWith', 'endsWith', 'in', 'isEmpty', 'isNotEmpty'],
    Enum: ['eq', 'neq', 'in'],
    Number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'],
    Currency: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'],
    Date: ['eq', 'gt', 'gte', 'lt', 'lte', 'between'],
  };
  return {
    key, header, type, defaultVisible, defaultWidth: 150, sortable: true, filterable: true, groupable: false, nullable: false,
    lookup: false, aliases: [], computed: false, operators: ops[type], ...extra,
  };
}

export const COLUMNS: ColumnDefinition[] = [
  col('vendorName', 'Vendor Name', 'String', true, { defaultWidth: 220 }),
  col('vendorNumber', 'Vendor Number', 'String', true),
  col('complianceStatus', 'Compliance Status', 'Enum', true, { options: ['Compliant', 'Non-Compliant', 'Partially Compliant', 'Under Review'] }),
  col('expirationDate', 'Expiration Date', 'Date', true, { defaultWidth: 130 }),
  col('deficiencyCount', 'Deficiency Count', 'Number', false),
  col('premium', 'Premium', 'Currency', false),
  col('trade', 'Trade', 'String', false, { lookup: true }),
];

export const META: ReportMetadata = {
  id: 'compliance', name: 'Compliance Report', category: 'Risk', description: 'Vendor COI compliance', icon: 'gpp_maybe',
  primaryDateColumn: 'expirationDate', defaultSortColumn: 'expirationDate', defaultSortDescending: false,
  columns: COLUMNS, keywords: [], sampleQuestions: ['Show non-compliant vendors'],
};

export const ROWS = [
  { id: 1, vendorName: 'Anderson Glazing Inc.', vendorNumber: 'VEN-30001', complianceStatus: 'Non-Compliant', expirationDate: '2026-12-15T00:00:00', deficiencyCount: 3, premium: 1200.5, trade: 'Glazing' },
  { id: 2, vendorName: 'Brightline Electrical LLC with an extraordinarily long trading name', vendorNumber: 'VEN-30002', complianceStatus: 'Compliant', expirationDate: '2027-03-01T00:00:00', deficiencyCount: 0, premium: 99, trade: 'Electrical' },
];

export function ok<T>(data: T) {
  return { success: true, data, errors: [] };
}

/** jsdom has no canvas; text measurement falls back to an estimate. Silences jsdom "not implemented" noise. */
export function stubCanvas() {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
}
