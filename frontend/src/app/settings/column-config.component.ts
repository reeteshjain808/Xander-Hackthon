import { Component, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../core/api.service';
import { defaultLayout, normalizeLayout, totalWidth, visibleColumns } from '../core/column-layout';
import { ColumnLayoutItem, ReportMetadata, ReportSearchResult, ReportSummary, emptyQuery } from '../core/models';
import { NotifyService, errorMessage } from '../core/services';
import { ColumnManagerComponent, SaveState } from '../shared/column-manager.component';
import { ReportGridComponent } from '../shared/report-grid/report-grid.component';

/** Full-page column configuration with a live preview of the first rows. */
@Component({
  selector: 'app-column-config',
  imports: [FormsModule, RouterLink, MatButtonModule, MatIconModule, MatSelectModule, MatFormFieldModule, ColumnManagerComponent, ReportGridComponent],
  template: `
    <div class="page">
      <div class="page-header">
        <div><h1>Column Configuration</h1><p>Choose, order and size the columns for each report. Layouts are saved to your profile and used by the grid and every export.</p></div>
        <div class="actions">
          <mat-form-field appearance="outline" class="dense sel">
            <mat-label>Report</mat-label>
            <mat-select [ngModel]="reportId()" (ngModelChange)="select($event)">
              @for (r of reports(); track r.id) { <mat-option [value]="r.id">{{ r.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          @if (meta()) { <a mat-stroked-button [routerLink]="['/reports', reportId()]"><mat-icon>open_in_new</mat-icon>Open report</a> }
          <button mat-flat-button (click)="save()" [disabled]="!dirty()"><mat-icon>save</mat-icon>Save layout</button>
        </div>
      </div>

      @if (meta(); as m) {
        <div class="layout">
          <div class="card card-pad manager">
            <app-column-manager [columns]="m.columns" [layout]="layout()" [saveState]="state()" (layoutChange)="change($event)" (reset)="reset()" (autoFit)="grid()?.autoFitAll()" />
          </div>
          <div class="card preview">
            <div class="pv-head">
              <strong>Live preview</strong>
              <span class="muted">{{ visible() }} visible columns · {{ width() }} px wide{{ width() > 1100 ? ' · scrolls horizontally' : '' }}</span>
            </div>
            <app-report-grid [columns]="m.columns" [layout]="layout()" [rows]="preview()?.rows ?? []" [total]="preview()?.total ?? 0" [showPaginator]="false"
              [page]="1" [pageSize]="10" maxHeight="520px" (layoutChange)="change($event)" />
          </div>
        </div>
      }
    </div>`,
  styles: [`
    .sel { width: 260px; }
    .layout { display: grid; grid-template-columns: 420px minmax(0, 1fr); gap: 16px; align-items: start; }
    .manager { height: calc(100vh - 210px); min-height: 480px; }
    .preview { overflow: hidden; min-width: 0; }
    .pv-head { display: flex; gap: 10px; align-items: baseline; padding: 14px 16px; flex-wrap: wrap; }
    @media (max-width: 1100px) { .layout { grid-template-columns: 1fr; } .manager { height: 560px; } }
  `],
})
export class ColumnConfigComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  readonly grid = viewChild(ReportGridComponent);
  readonly reports = signal<ReportSummary[]>([]);
  readonly reportId = signal('');
  readonly meta = signal<ReportMetadata | null>(null);
  readonly layout = signal<ColumnLayoutItem[]>([]);
  readonly preview = signal<ReportSearchResult | null>(null);
  readonly state = signal<SaveState>('default');
  readonly dirty = signal(false);

  readonly visible = () => visibleColumns(this.layout()).length;
  readonly width = () => totalWidth(this.layout());

  ngOnInit(): void {
    this.api.reports().subscribe((r) => {
      this.reports.set(r);
      if (r.length) this.select(r[0].id);
    });
  }

  select(id: string) {
    this.reportId.set(id);
    this.dirty.set(false);
    forkJoin({ meta: this.api.report(id), prefs: this.api.columns(id), rows: this.api.search(id, emptyQuery(10)) }).subscribe({
      next: ({ meta, prefs, rows }) => {
        this.meta.set(meta);
        this.layout.set(normalizeLayout(meta.columns, prefs.isDefault ? defaultLayout(meta.columns) : prefs.columns));
        this.state.set(prefs.isDefault ? 'default' : 'saved');
        this.preview.set(rows);
      },
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }

  change(layout: ColumnLayoutItem[]) { this.layout.set(layout); this.dirty.set(true); this.state.set('local'); }

  save() {
    this.state.set('saving');
    this.api.saveColumns(this.reportId(), this.layout()).subscribe({
      next: () => { this.state.set('saved'); this.dirty.set(false); this.notify.success('Column layout saved.'); },
      error: (e) => { this.state.set('error'); this.notify.error(errorMessage(e)); },
    });
  }

  reset() {
    this.api.resetColumns(this.reportId()).subscribe({
      next: (p) => { this.layout.set(normalizeLayout(this.meta()!.columns, p.columns)); this.state.set('default'); this.dirty.set(false); this.notify.success('Reset to the default layout.'); },
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }
}
