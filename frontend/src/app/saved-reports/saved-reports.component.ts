import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { ClockService } from '../core/clock.service';
import { describeFilter, relativeTime } from '../core/format';
import { SavedReport } from '../core/models';
import { NotifyService, errorMessage } from '../core/services';
import { ConfirmDialogComponent, SaveReportData, SaveReportDialogComponent } from '../shared/ui.components';

@Component({
  selector: 'app-saved-reports',
  imports: [RouterLink, FormsModule, MatButtonModule, MatIconModule, MatMenuModule, MatProgressBarModule, MatTooltipModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div><h1>Saved Reports</h1><p>Named report configurations — filters, sort and column layout — ready to run again.</p></div>
        <div class="actions">
          <div class="search"><mat-icon>search</mat-icon><input [ngModel]="term()" (ngModelChange)="term.set($event)" placeholder="Search saved reports" aria-label="Search saved reports" /></div>
          <a mat-flat-button routerLink="/reports"><mat-icon>add</mat-icon>New from a report</a>
        </div>
      </div>
      @if (loading()) { <mat-progress-bar mode="indeterminate" /> }
      <div class="cards">
        @for (s of filtered(); track s.id) {
          <div class="card scard">
            <div class="top">
              <span class="chip primary"><mat-icon>table_chart</mat-icon>{{ s.reportName }}</span>
              <span class="spacer"></span>
              <button mat-icon-button (click)="toggleFavorite(s)" [matTooltip]="s.isFavorite ? 'Remove favorite' : 'Mark as favorite'" [attr.aria-label]="s.isFavorite ? 'Remove favorite' : 'Mark as favorite'">
                <mat-icon [class.fav]="s.isFavorite">{{ s.isFavorite ? 'star' : 'star_outline' }}</mat-icon>
              </button>
              <button mat-icon-button [matMenuTriggerFor]="menu" aria-label="More actions"><mat-icon>more_vert</mat-icon></button>
              <mat-menu #menu="matMenu" xPosition="before">
                <button mat-menu-item (click)="rename(s)"><mat-icon>edit</mat-icon>Rename / describe</button>
                <button mat-menu-item (click)="remove(s)"><mat-icon>delete</mat-icon>Delete</button>
              </mat-menu>
            </div>
            <h3>{{ s.name }}</h3>
            @if (s.description) { <p class="muted desc">{{ s.description }}</p> }
            <div class="filters">
              @for (f of filterText(s); track f) { <span class="filter-chip">{{ f }}</span> } @empty { <span class="muted small">All records</span> }
            </div>
            <div class="foot">
              <span class="muted small">{{ s.columns?.length ? (visibleCount(s) + ' columns · ') : '' }}{{ s.lastRunAt ? 'Last run ' + ago(s.lastRunAt) : 'Created ' + ago(s.createdAt) }}</span>
              <span class="spacer"></span>
              <button mat-flat-button (click)="run(s)"><mat-icon>play_arrow</mat-icon>Run</button>
            </div>
          </div>
        } @empty {
          @if (!loading()) {
            <div class="card empty-state full"><mat-icon>bookmarks</mat-icon><h3>No saved reports</h3><p>Open any report, set filters and columns, then click <strong>Save</strong>.</p></div>
          }
        }
      </div>
    </div>`,
  styles: [`
    .search { display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--rd-border); background: var(--rd-surface);
      input { border: 0; outline: 0; background: transparent; color: var(--rd-text); font: inherit; } mat-icon { color: var(--rd-muted); } }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; }
    .scard { padding: 16px 18px; display: flex; flex-direction: column; gap: 8px; }
    .top { display: flex; align-items: center; gap: 2px; }
    .fav { color: var(--rd-chart-warn); font-variation-settings: 'FILL' 1; }
    h3 { margin: 0; font-size: 16px; } .desc { margin: 0; font-size: 13px; }
    .filters { display: flex; gap: 6px; flex-wrap: wrap; min-height: 26px; }
    .foot { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--rd-border); padding-top: 10px; margin-top: auto; }
    .small { font-size: 12px; }
    .full { grid-column: 1 / -1; }
  `],
})
export class SavedReportsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly notify = inject(NotifyService);
  readonly items = signal<SavedReport[]>([]);
  readonly loading = signal(true);
  readonly term = signal('');
  readonly filtered = computed(() => {
    const t = this.term().toLowerCase();
    return this.items().filter((s) => !t || `${s.name} ${s.description} ${s.reportName}`.toLowerCase().includes(t));
  });

  ngOnInit(): void { this.load(); }

  load() {
    this.api.savedReports().subscribe({
      next: (s) => { this.items.set(s); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.notify.error(errorMessage(e)); },
    });
  }

  filterText(s: SavedReport) {
    const q = s.query;
    return [...(q.search ? [`Search “${q.search}”`] : []), ...q.filters.map((f) => describeFilter(f))];
  }
  visibleCount(s: SavedReport) { return s.columns?.filter((c) => c.visible).length ?? 0; }
  private readonly clock = inject(ClockService);
  ago(iso: string) { return relativeTime(iso, this.clock.now()); }

  run(s: SavedReport) { this.router.navigate(['/reports', s.reportId], { queryParams: { saved: s.id } }); }

  private update(s: SavedReport, patch: Partial<SavedReport>) {
    const next = { ...s, ...patch };
    this.api.updateSavedReport(s.id, { name: next.name, description: next.description, reportId: next.reportId, query: next.query, columns: next.columns, isFavorite: next.isFavorite })
      .subscribe({ next: () => this.load(), error: (e) => this.notify.error(errorMessage(e)) });
  }

  toggleFavorite(s: SavedReport) { this.update(s, { isFavorite: !s.isFavorite }); }

  rename(s: SavedReport) {
    const data: SaveReportData = { title: 'Edit saved report', name: s.name, description: s.description, isFavorite: s.isFavorite };
    this.dialog.open(SaveReportDialogComponent, { data }).afterClosed().subscribe((r?: SaveReportData) => {
      if (r) this.update(s, { name: r.name.trim(), description: r.description, isFavorite: r.isFavorite });
    });
  }

  remove(s: SavedReport) {
    this.dialog.open(ConfirmDialogComponent, { data: { title: 'Delete saved report?', message: `“${s.name}” will be permanently deleted.`, confirm: 'Delete', danger: true } })
      .afterClosed().subscribe((ok) => {
        if (!ok) return;
        this.api.deleteSavedReport(s.id).subscribe({ next: () => { this.notify.success('Saved report deleted.'); this.load(); }, error: (e) => this.notify.error(errorMessage(e)) });
      });
  }
}
