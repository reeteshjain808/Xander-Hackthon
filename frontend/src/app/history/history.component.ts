import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { describeFilter, encodeQuery } from '../core/format';
import { PagedList, ReportRun, ReportSummary } from '../core/models';
import { NotifyService, errorMessage } from '../core/services';
import { ConfirmDialogComponent } from '../shared/ui.components';

@Component({
  selector: 'app-history',
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatSelectModule, MatFormFieldModule, MatPaginatorModule, MatProgressBarModule, MatTooltipModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div><h1>Report History</h1><p>Every report run, AI or voice query and export — re-run any of them with the same filters.</p></div>
        <div class="actions">
          <mat-form-field appearance="outline" class="dense sel">
            <mat-label>Report</mat-label>
            <mat-select [(ngModel)]="reportId" (ngModelChange)="load(1)">
              <mat-option [value]="''">All reports</mat-option>
              @for (r of reports(); track r.id) { <mat-option [value]="r.id">{{ r.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" class="dense sel">
            <mat-label>Source</mat-label>
            <mat-select [(ngModel)]="source" (ngModelChange)="load(1)">
              <mat-option [value]="''">All sources</mat-option>
              <mat-option value="grid">Report grid</mat-option>
              <mat-option value="ai">AI assistant</mat-option>
              <mat-option value="voice">Voice search</mat-option>
              <mat-option value="export">Export</mat-option>
              <mat-option value="saved">Saved report</mat-option>
            </mat-select>
          </mat-form-field>
          <button mat-stroked-button (click)="clear()"><mat-icon>delete_sweep</mat-icon>Clear my history</button>
        </div>
      </div>
      <div class="card">
        @if (loading()) { <mat-progress-bar mode="indeterminate" /> }
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr><th>When</th><th>Report</th><th>Source</th><th>Request / filters</th><th class="num">Records</th><th class="num">Time</th><th>User</th><th></th></tr></thead>
            <tbody>
              @for (r of page()?.items ?? []; track r.id) {
                <tr>
                  <td class="nowrap">{{ r.runAt | date: 'MMM d, h:mm a' }}</td>
                  <td class="nowrap"><strong>{{ r.reportName }}</strong></td>
                  <td><span class="chip" [class.primary]="r.source === 'ai' || r.source === 'voice'" [class.info]="r.source === 'export'">
                    <mat-icon>{{ icon(r.source) }}</mat-icon>{{ r.source }}{{ r.exportFormat ? ' · ' + r.exportFormat.toUpperCase() : '' }}</span></td>
                  <td class="req">{{ r.naturalLanguageQuery ? '“' + r.naturalLanguageQuery + '”' : describe(r) }}</td>
                  <td class="num">{{ r.recordCount.toLocaleString() }}</td>
                  <td class="num muted">{{ r.durationMs }} ms</td>
                  <td class="muted">{{ r.userName }}</td>
                  <td><button mat-icon-button (click)="rerun(r)" matTooltip="Open with these filters" aria-label="Re-run"><mat-icon>replay</mat-icon></button></td>
                </tr>
              }
            </tbody>
          </table>
          @if (!loading() && !(page()?.items?.length)) { <div class="empty-state"><mat-icon>history</mat-icon><h3>No history yet</h3><p>Run a report or ask the AI assistant.</p></div> }
        </div>
        <mat-paginator [length]="page()?.total ?? 0" [pageIndex]="(page()?.page ?? 1) - 1" [pageSize]="pageSize" [pageSizeOptions]="[10, 25, 50, 100]" (page)="onPage($event)" showFirstLastButtons />
      </div>
    </div>`,
  styles: [`
    .sel { width: 190px; }
    .table-wrap { overflow-x: auto; }
    .tbl { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 900px;
      th { text-align: left; font-size: 12px; color: var(--rd-muted); font-weight: 600; padding: 12px 14px; background: var(--rd-surface-2); border-bottom: 1px solid var(--rd-border); }
      td { padding: 8px 14px; border-bottom: 1px solid var(--rd-border); }
      tr:hover td { background: var(--rd-primary-soft); }
      .num { text-align: right; } }
    .nowrap { white-space: nowrap; }
    .req { max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rd-muted); }
  `],
})
export class HistoryComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly notify = inject(NotifyService);
  readonly page = signal<PagedList<ReportRun> | null>(null);
  readonly reports = signal<ReportSummary[]>([]);
  readonly loading = signal(false);
  reportId = '';
  source = '';
  pageSize = 25;

  ngOnInit(): void {
    this.api.reports().subscribe((r) => this.reports.set(r));
    this.load(1);
  }

  load(page: number): void {
    this.loading.set(true);
    this.api.history(page, this.pageSize, this.reportId || undefined, this.source || undefined).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.notify.error(errorMessage(e)); },
    });
  }

  onPage(e: PageEvent) { this.pageSize = e.pageSize; this.load(e.pageIndex + 1); }

  describe(r: ReportRun): string {
    const q = r.query;
    if (!q) return '—';
    const parts = [...(q.search ? [`search “${q.search}”`] : []), ...(q.filters ?? []).map((f) => describeFilter(f))];
    return parts.length ? parts.join(' · ') : 'All records';
  }

  icon(source: string) {
    return ({ grid: 'table_view', ai: 'auto_awesome', voice: 'mic', export: 'download', saved: 'bookmark' } as Record<string, string>)[source] ?? 'history';
  }

  rerun(r: ReportRun) {
    const q = r.query;
    const has = q && (q.filters?.length || q.sort?.length || q.search);
    this.router.navigate(['/reports', r.reportId], { queryParams: has ? { q: encodeQuery(q!) } : {} });
  }

  clear() {
    this.dialog.open(ConfirmDialogComponent, { data: { title: 'Clear history?', message: 'This removes your report history entries. Dashboard usage statistics will change.', confirm: 'Clear history', danger: true } })
      .afterClosed().subscribe((ok) => {
        if (!ok) return;
        this.api.clearHistory().subscribe({ next: (n) => { this.notify.success(`Removed ${n} history entries.`); this.load(1); }, error: (e) => this.notify.error(errorMessage(e)) });
      });
  }
}
