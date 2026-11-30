import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { ClockService } from '../core/clock.service';
import { relativeTime } from '../core/format';
import { ReportSummary } from '../core/models';
import { errorMessage } from '../core/services';

@Component({
  selector: 'app-report-list',
  imports: [RouterLink, MatIconModule, MatButtonModule, MatProgressBarModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div><h1>All Reports</h1><p>Six live reports over shared demo data. Open one to filter, customise columns, export and get AI insights.</p></div>
        <div class="actions">
          <div class="search"><mat-icon>search</mat-icon><input [ngModel]="term()" (ngModelChange)="term.set($event)" placeholder="Filter reports" aria-label="Filter reports" /></div>
        </div>
      </div>
      @if (loading()) { <mat-progress-bar mode="indeterminate" /> }
      @if (error()) { <div class="card empty-state"><mat-icon>cloud_off</mat-icon><h3>Reports unavailable</h3><p>{{ error() }}</p></div> }
      <div class="cards">
        @for (r of filtered(); track r.id) {
          <a class="card rcard" [routerLink]="['/reports', r.id]">
            <div class="top">
              <div class="ricon"><mat-icon>{{ r.icon }}</mat-icon></div>
              <span class="chip">{{ r.category }}</span>
            </div>
            <h3>{{ r.name }}</h3>
            <p class="muted">{{ r.description }}</p>
            <div class="stats">
              <div><strong>{{ r.totalRecords.toLocaleString() }}</strong><span>records</span></div>
              <div><strong>{{ r.columnCount }}</strong><span>columns ({{ r.defaultVisibleColumns }} default)</span></div>
              <div><strong>{{ r.runCount }}</strong><span>runs</span></div>
            </div>
            <div class="foot muted"><mat-icon>schedule</mat-icon>{{ r.lastRunAt ? 'Last run ' + ago(r.lastRunAt) : 'Not run yet' }}<span class="spacer"></span><span class="open">Open <mat-icon>arrow_forward</mat-icon></span></div>
          </a>
        }
      </div>
    </div>`,
  styles: [`
    .search { display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--rd-border); background: var(--rd-surface);
      input { border: 0; outline: 0; background: transparent; color: var(--rd-text); font: inherit; } mat-icon { color: var(--rd-muted); } }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; margin-top: 8px; }
    .rcard { padding: 20px; text-decoration: none; color: inherit; display: flex; flex-direction: column; gap: 8px; transition: transform .15s, box-shadow .15s, border-color .15s; }
    .rcard:hover { transform: translateY(-2px); box-shadow: var(--rd-shadow-lg); border-color: color-mix(in srgb, var(--rd-primary) 40%, var(--rd-border)); }
    .top { display: flex; justify-content: space-between; align-items: center; }
    .ricon { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--rd-primary-soft); color: var(--rd-primary); }
    h3 { margin: 6px 0 0; font-size: 17px; } p { margin: 0; font-size: 13px; line-height: 1.45; min-height: 38px; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 12px 0; border-top: 1px solid var(--rd-border); border-bottom: 1px solid var(--rd-border); margin-top: 4px;
      div { display: flex; flex-direction: column; } strong { font-size: 18px; } span { font-size: 11.5px; color: var(--rd-muted); } }
    .foot { display: flex; align-items: center; gap: 6px; font-size: 12px; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .open { display: inline-flex; align-items: center; gap: 2px; color: var(--rd-primary); font-weight: 600; }
  `],
})
export class ReportListComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly reports = signal<ReportSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly term = signal('');
  readonly filtered = computed(() => {
    const t = this.term().toLowerCase().trim();
    return this.reports().filter((r) => !t || `${r.name} ${r.category} ${r.description}`.toLowerCase().includes(t));
  });

  ngOnInit(): void {
    this.api.reports().subscribe({
      next: (r) => { this.reports.set(r); this.loading.set(false); },
      error: (e) => { this.error.set(errorMessage(e)); this.loading.set(false); },
    });
  }

  private readonly clock = inject(ClockService);
  ago(iso: string) { return relativeTime(iso, this.clock.now()); }
}
