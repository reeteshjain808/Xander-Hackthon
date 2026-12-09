import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  AiQueryResponse, AiStatus, AiSuggestions, ApiResponse, ColumnLayoutItem, ColumnPreferences, DashboardSummary, ExportRequest,
  AiConversationContext, PagedList, ReportAiAnalysis, ReportAnalytics, ReportFilters, ReportMetadata, ReportQuery, ReportRun, ReportSearchResult, ReportSummary,
  SaveReportRequest, SavedReport,
} from './models';

/** Thin typed client over the ASP.NET Core API. All calls go through the dev proxy / same origin at /api. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  private unwrap<T>() {
    return map((r: ApiResponse<T>) => r.data as T);
  }

  dashboard(): Observable<DashboardSummary> {
    return this.http.get<ApiResponse<DashboardSummary>>(`${this.base}/dashboard/summary`).pipe(this.unwrap());
  }

  reports(): Observable<ReportSummary[]> {
    return this.http.get<ApiResponse<ReportSummary[]>>(`${this.base}/reports`).pipe(this.unwrap());
  }

  report(id: string): Observable<ReportMetadata> {
    return this.http.get<ApiResponse<ReportMetadata>>(`${this.base}/reports/${encodeURIComponent(id)}`).pipe(this.unwrap());
  }

  search(id: string, query: ReportQuery, source?: 'saved'): Observable<ReportSearchResult> {
    const params = source ? new HttpParams().set('source', source) : undefined;
    return this.http.post<ApiResponse<ReportSearchResult>>(`${this.base}/reports/${encodeURIComponent(id)}/search`, query, { params }).pipe(this.unwrap());
  }

  export(id: string, request: ExportRequest): Observable<HttpResponse<Blob>> {
    return this.http.post(`${this.base}/reports/${encodeURIComponent(id)}/export`, request, { observe: 'response', responseType: 'blob' });
  }

  filters(id: string): Observable<ReportFilters> {
    return this.http.get<ApiResponse<ReportFilters>>(`${this.base}/filters/${encodeURIComponent(id)}`).pipe(this.unwrap());
  }

  columns(id: string): Observable<ColumnPreferences> {
    return this.http.get<ApiResponse<ColumnPreferences>>(`${this.base}/columns/${encodeURIComponent(id)}`).pipe(this.unwrap());
  }

  saveColumns(reportId: string, columns: ColumnLayoutItem[]): Observable<ColumnPreferences> {
    return this.http.post<ApiResponse<ColumnPreferences>>(`${this.base}/columns/preferences`, { reportId, columns }).pipe(this.unwrap());
  }

  resetColumns(reportId: string): Observable<ColumnPreferences> {
    return this.http.delete<ApiResponse<ColumnPreferences>>(`${this.base}/columns/${encodeURIComponent(reportId)}`).pipe(this.unwrap());
  }

  /** Suggested questions: curated per report, built from current data (checked to be answerable) and the user's recent questions. */
  aiSuggestions(reportId?: string | null): Observable<AiSuggestions> {
    const params = reportId ? new HttpParams().set('reportId', reportId) : undefined;
    return this.http.get<ApiResponse<AiSuggestions>>(`${this.base}/ai/suggestions`, { params }).pipe(this.unwrap());
  }

  aiQuery(text: string, source: 'ai' | 'voice' = 'ai', context?: AiConversationContext, pageSize = 25): Observable<AiQueryResponse> {
    return this.http.post<ApiResponse<AiQueryResponse>>(`${this.base}/ai/query`, { text, source, context, pageSize }).pipe(this.unwrap());
  }

  /** KPIs + chart data for the report view (GET /api/reports/{id}/analytics?q=...). */
  analytics(reportId: string, query: Partial<ReportQuery>): Observable<ReportAnalytics> {
    const q = JSON.stringify({ search: query.search ?? null, filters: query.filters ?? [] });
    return this.http.get<ApiResponse<ReportAnalytics>>(`${this.base}/reports/${encodeURIComponent(reportId)}/analytics`, { params: new HttpParams().set('q', q) }).pipe(this.unwrap());
  }

  /** AI analysis: executive summary, findings, trends, BU comparison, unusual patterns, risks, recommendations. */
  aiAnalysis(reportId: string, query: Partial<ReportQuery>): Observable<ReportAiAnalysis> {
    const body = { search: query.search ?? null, filters: query.filters ?? [], sort: [], page: 1, pageSize: 25 };
    return this.http.post<ApiResponse<ReportAiAnalysis>>(`${this.base}/reports/${encodeURIComponent(reportId)}/ai-analysis`, body).pipe(this.unwrap());
  }

  aiStatus(): Observable<AiStatus> {
    return this.http.get<ApiResponse<AiStatus>>(`${this.base}/ai/status`).pipe(this.unwrap());
  }

  savedReports(): Observable<SavedReport[]> {
    return this.http.get<ApiResponse<SavedReport[]>>(`${this.base}/saved-reports`).pipe(this.unwrap());
  }

  savedReport(id: number): Observable<SavedReport> {
    return this.http.get<ApiResponse<SavedReport>>(`${this.base}/saved-reports/${id}`).pipe(this.unwrap());
  }

  createSavedReport(req: SaveReportRequest): Observable<SavedReport> {
    return this.http.post<ApiResponse<SavedReport>>(`${this.base}/saved-reports`, req).pipe(this.unwrap());
  }

  updateSavedReport(id: number, req: SaveReportRequest): Observable<SavedReport> {
    return this.http.put<ApiResponse<SavedReport>>(`${this.base}/saved-reports/${id}`, req).pipe(this.unwrap());
  }

  deleteSavedReport(id: number): Observable<boolean> {
    return this.http.delete<ApiResponse<boolean>>(`${this.base}/saved-reports/${id}`).pipe(this.unwrap());
  }

  markSavedRun(id: number): Observable<SavedReport> {
    return this.http.post<ApiResponse<SavedReport>>(`${this.base}/saved-reports/${id}/run`, {}).pipe(this.unwrap());
  }

  history(page = 1, pageSize = 25, reportId?: string, source?: string): Observable<PagedList<ReportRun>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (reportId) params = params.set('reportId', reportId);
    if (source) params = params.set('source', source);
    return this.http.get<ApiResponse<PagedList<ReportRun>>>(`${this.base}/history`, { params }).pipe(this.unwrap());
  }

  clearHistory(): Observable<number> {
    return this.http.delete<ApiResponse<number>>(`${this.base}/history`).pipe(this.unwrap());
  }

  resetDemoData(): Observable<boolean> {
    return this.http.post<ApiResponse<boolean>>(`${this.base}/admin/demo-data/reset`, {}).pipe(this.unwrap());
  }

  health(): Observable<string> {
    return this.http.get(`${this.base}/health`, { responseType: 'text' });
  }
}
