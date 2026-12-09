// Shapes mirror the ASP.NET Core DTOs (camelCase JSON).

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  errors: string[];
  traceId?: string;
}

export type ColumnType = 'String' | 'Enum' | 'Number' | 'Currency' | 'Date';

export interface ColumnDefinition {
  key: string;
  header: string;
  type: ColumnType;
  defaultWidth: number;
  defaultVisible: boolean;
  sortable: boolean;
  filterable: boolean;
  groupable: boolean;
  nullable: boolean;
  lookup: boolean;
  options?: string[];
  description?: string;
  aliases: string[];
  computed: boolean;
  operators: string[];
}

export interface ReportMetadata {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  primaryDateColumn: string;
  defaultSortColumn: string;
  defaultSortDescending: boolean;
  columns: ColumnDefinition[];
  keywords: string[];
  sampleQuestions: string[];
  businessUnitColumn?: string;
  statusColumn?: string;
  sourceRule?: string;
}

export interface ReportSummary {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  columnCount: number;
  defaultVisibleColumns: number;
  totalRecords: number;
  lastRunAt?: string;
  runCount: number;
}

export interface FilterSpec {
  field: string;
  operator: string;
  value?: string | null;
  valueTo?: string | null;
  values?: string[] | null;
}

export interface SortSpec {
  field: string;
  direction: 'asc' | 'desc';
}

export interface ReportQuery {
  search?: string | null;
  filters: FilterSpec[];
  sort: SortSpec[];
  page: number;
  pageSize: number;
}

export type ReportRow = Record<string, unknown> & { id?: number };

export interface ReportSearchResult {
  reportId: string;
  reportName: string;
  rows: ReportRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  appliedQuery: ReportQuery;
  durationMs: number;
}

export interface FilterField {
  key: string;
  header: string;
  type: ColumnType;
  operators: string[];
  options?: string[];
}

export interface ReportFilters {
  reportId: string;
  fields: FilterField[];
  dateTokens: string[];
}

export interface ColumnLayoutItem {
  key: string;
  visible: boolean;
  width: number;
  order: number;
}

export interface ColumnPreferences {
  reportId: string;
  columns: ColumnLayoutItem[];
  isDefault: boolean;
  updatedAt?: string;
}

export interface InsightItem {
  title: string;
  detail: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
  metric?: string;
  icon: string;
  drillDown?: FilterSpec[];
}

/** Structured AI analysis of a report view (all figures computed by the server). */
export interface ReportAiAnalysis {
  reportId: string;
  reportName: string;
  mode: 'demo' | 'live';
  provider: string;
  model?: string;
  generatedAt: string;
  basedOnRecords: number;
  filterSummary: string;
  executiveSummary: string;
  summarySource: 'template' | 'live';
  keyFindings: InsightItem[];
  trends: InsightItem[];
  businessUnitComparison: InsightItem[];
  unusualPatterns: InsightItem[];
  riskIndicators: InsightItem[];
  recommendations: InsightItem[];
  warnings: string[];
}

export interface KpiValue {
  key: string;
  label: string;
  icon: string;
  value: number;
  display: string;
  format: 'number' | 'percent' | 'currency';
  tone: 'neutral' | 'good' | 'bad' | 'warn' | 'info';
  description?: string;
  drillDown?: FilterSpec[];
}

export interface ChartPointDto {
  label: string;
  values: number[];
  drillDown?: FilterSpec[];
}

export interface ChartDto {
  key: string;
  title: string;
  type: 'bar' | 'hbar' | 'donut' | 'line';
  seriesNames: string[];
  points: ChartPointDto[];
  format: 'number' | 'percent';
  description?: string;
  drillField?: string;
}

export interface ReportAnalytics {
  reportId: string;
  reportName: string;
  totalRecords: number;
  kpis: KpiValue[];
  charts: ChartDto[];
  filterSummary: string;
  sourceRule?: string;
  generatedAt: string;
  isDemoData: boolean;
}

export interface AnalyticsPoint {
  label: string;
  count: number;
  total: number;
}

export interface AnalyticsResult {
  type: 'groupBy' | 'periodCompare';
  title: string;
  groupByField?: string;
  groupByHeader?: string;
  metric: 'count' | 'sum';
  metricField?: string;
  metricHeader?: string;
  points: AnalyticsPoint[];
  summary?: string;
}

export interface AiConversationContext {
  reportId?: string;
  query?: Partial<ReportQuery>;
  lastQuestion?: string;
}

export interface AiQueryResponse {
  mode: 'demo' | 'live';
  provider: string;
  model?: string;
  text: string;
  interpretation: string;
  confidence: 'high' | 'medium' | 'low';
  reportId?: string;
  reportName?: string;
  query?: ReportQuery;
  result?: ReportSearchResult;
  analytics?: AnalyticsResult;
  analysis?: ReportAiAnalysis;
  intent: 'query' | 'analysis' | 'followUp';
  warnings: string[];
  suggestions: string[];
}

export interface AiStatus {
  mode: 'demo' | 'live';
  provider: string;
  model?: string;
  apiKeyConfigured: boolean;
  message: string;
}

export interface ReportRun {
  id: number;
  reportId: string;
  reportName: string;
  source: 'grid' | 'ai' | 'voice' | 'export' | 'saved';
  exportFormat?: string;
  naturalLanguageQuery?: string;
  query?: ReportQuery;
  recordCount: number;
  durationMs: number;
  runAt: string;
  userName: string;
}

export interface PagedList<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SavedReport {
  id: number;
  name: string;
  description: string;
  reportId: string;
  reportName: string;
  query: ReportQuery;
  columns?: ColumnLayoutItem[];
  isFavorite: boolean;
  createdAt: string;
  lastRunAt?: string;
}

export interface SaveReportRequest {
  name: string;
  description?: string;
  reportId: string;
  query: ReportQuery;
  columns?: ColumnLayoutItem[];
  isFavorite: boolean;
}

export interface DashboardCard {
  key: string;
  label: string;
  value: number;
  display: string;
  icon: string;
  tone: string;
  reportId: string;
  filters: FilterSpec[];
  hint?: string;
}

export interface BusinessUnitStat {
  businessUnit: string;
  masterBusinessUnit: string;
  defaults: number;
  activeAccounts: number;
  compliantVendors: number;
  nonCompliantVendors: number;
  waivedDeficiencies: number;
  complianceRate: number;
  highRisk: number;
  lowRisk: number;
  riskFree: number;
}

export interface DashboardSummary {
  cards: DashboardCard[];
  trendLabels: string[];
  trendMonths: string[];
  monthlyTrends: { name: string; reportId: string; values: number[]; format: string }[];
  businessUnits: BusinessUnitStat[];
  recentlyAccessed: ReportRun[];
  recentlyGenerated: ReportRun[];
  usageByReport: { reportId: string; reportName: string; runs: number }[];
  recentActivity: { id: number; icon: string; title: string; detail: string; at: string; reportId: string; source: string }[];
  recommendations: { title: string; detail: string; severity: string; icon: string; reportId: string; query: ReportQuery; count: number }[];
  savedReports: number;
  runsLast30Days: number;
  generatedAt: string;
  isDemoData: boolean;
}

export type ExportFormat = 'xlsx' | 'pdf' | 'csv' | 'json' | 'html';
export type ExportKind = 'data' | 'analytics';

export interface ExportRequest {
  format: ExportFormat;
  query: ReportQuery;
  columns: { key: string; width: number }[];
  title?: string;
  kind?: ExportKind;
  orientation?: 'auto' | 'portrait' | 'landscape';
}

export function emptyQuery(pageSize = 25): ReportQuery {
  return { search: null, filters: [], sort: [], page: 1, pageSize };
}

/** A suggested AI search question. kind: "predefined" (curated), "data" (built from current report data) or "recent". */
export interface AiSuggestion {
  text: string;
  reportId?: string | null;
  reportName?: string | null;
  kind: 'predefined' | 'data' | 'recent';
  reason?: string | null;
}

export interface AiSuggestionGroup {
  reportId: string;
  reportName: string;
  icon: string;
  suggestions: AiSuggestion[];
}

export interface AiSuggestions {
  predefined: AiSuggestionGroup[];
  data: AiSuggestion[];
  recent: AiSuggestion[];
}
