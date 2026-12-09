import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { RECOMMENDED_CHARTS, CHART_PRESETS, ChartBoard, ChartSettingsService, ChartSource, ChartVisual, MODERN_CHARTS, buildChartBoard, metricById, metricsFor } from '../core/chart-settings';
import { DashboardSummary } from '../core/models';
import { NotifyService, errorMessage } from '../core/services';
import { ChartGalleryComponent } from '../shared/chart-gallery.component';

@Component({
  selector: 'app-chart-settings',
  imports: [FormsModule, RouterLink, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatIconModule, ChartGalleryComponent],
  template: `
    <div class="page narrow">
      <div class="page-header">
        <div>
          <h1>Chart settings</h1>
          <p>Choose which charts appear on the dashboard. The choice applies to every user. The figures are always the real report data.</p>
        </div>
        <div class="actions">
          <a mat-stroked-button routerLink="/dashboard"><mat-icon>space_dashboard</mat-icon>Dashboard</a>
          <button mat-stroked-button (click)="restore()" [disabled]="!settings.canEdit() || settings.saving()"><mat-icon>restart_alt</mat-icon>Restore defaults</button>
        </div>
      </div>

      <div class="summary card" data-testid="chart-count">
        <mat-icon>dashboard_customize</mat-icon>
        <div>
          <strong>{{ settings.count() }} {{ settings.count() === 1 ? 'chart' : 'charts' }} on the dashboard</strong>
          <span class="muted">{{ recommended.min }}–{{ recommended.max }} recommended so the dashboard stays quick to read.
            @if (settings.count() > recommended.max) { Turning some off will make the dashboard shorter. }
            @if (settings.updatedBy()) { Last changed by {{ settings.updatedBy() }}. }</span>
        </div>
      </div>
      @if (!settings.canEdit()) {
        <div class="readonly" role="note" data-testid="charts-readonly"><mat-icon>lock</mat-icon>Only an administrator can change which charts appear on the dashboard. You can preview every chart type below.</div>
      }

      <section class="card card-pad">
        <h2>Chart list</h2>
        <p class="muted intro">Turn a chart on to show it on the dashboard. Six charts are on by default.</p>
        @for (chart of settings.catalog; track chart.id) {
          <div class="pref">
            <div class="copy">
              <strong><mat-icon>{{ chart.icon }}</mat-icon>{{ chart.name }}</strong>
              <span class="muted">{{ chart.description }}</span>
            </div>
            <button mat-stroked-button [class.on]="settings.enabled().includes(chart.id)" (click)="toggle(chart.id, chart.name)" [disabled]="!settings.canEdit() || settings.saving()" [attr.data-chart]="chart.id">
              <mat-icon>{{ settings.enabled().includes(chart.id) ? 'check' : 'add' }}</mat-icon>
              {{ settings.enabled().includes(chart.id) ? 'On dashboard' : 'Add' }}
            </button>
          </div>
        }
      </section>

      <section class="card card-pad">
        <h2>Chart types</h2>
        <p class="muted intro">Every chart type, drawn from the real report figures. Only the ones turned on appear on the dashboard, under More charts.</p>
        @if (!loaded()) { <p class="muted">Loading the report figures…</p> }
        @else if (!modernBoards().length) { <p class="muted">The report figures could not be loaded, so the chart types cannot be drawn yet.</p> }
        <h3>Modern chart types</h3>
        <div class="type-grid">
          @for (chart of modernBoards(); track chart.id) {
            <article class="type-card" [class.on]="settings.enabled().includes(chart.id)">
              <div class="type-head">
                <span class="type-copy"><strong>{{ chart.title }}</strong><span class="muted">{{ chart.subtitle }}</span></span>
                <button mat-stroked-button class="type-toggle" [class.on]="settings.enabled().includes(chart.id)" (click)="toggle(chart.id, chart.title)" [disabled]="!settings.canEdit() || settings.saving()" [attr.data-chart]="chart.id">
                  <mat-icon>{{ settings.enabled().includes(chart.id) ? 'check' : 'add' }}</mat-icon>{{ settings.enabled().includes(chart.id) ? 'On dashboard' : 'Add' }}
                </button>
              </div>
              <app-chart-gallery [type]="chart.visual" [labels]="chart.labels" [series]="chart.series" [percent]="chart.percent" [height]="260" [ariaLabel]="chart.title" />
            </article>
          }
        </div>
        <h3>Bar chart types</h3>
        <div class="type-grid">
          @for (chart of barBoards(); track chart.id) {
            <article class="type-card" [class.on]="settings.enabled().includes(chart.id)">
              <div class="type-head">
                <span class="type-copy"><strong>{{ chart.title }}</strong><span class="muted">{{ chart.subtitle }}</span></span>
                <button mat-stroked-button class="type-toggle" [class.on]="settings.enabled().includes(chart.id)" (click)="toggle(chart.id, chart.title)" [disabled]="!settings.canEdit() || settings.saving()" [attr.data-chart]="chart.id">
                  <mat-icon>{{ settings.enabled().includes(chart.id) ? 'check' : 'add' }}</mat-icon>{{ settings.enabled().includes(chart.id) ? 'On dashboard' : 'Add' }}
                </button>
              </div>
              <app-chart-gallery [type]="chart.visual" [labels]="chart.labels" [series]="chart.series" [percent]="chart.percent" [height]="260" [ariaLabel]="chart.title" />
            </article>
          }
        </div>
      </section>

      <section class="card card-pad">
        <h2>Custom chart</h2>
        <p class="muted intro">Build a chart from a chart type, the data and the measures you want. It is added to the dashboard. Percentages stay separate from counts.</p>
        @if (!settings.canEdit()) { <p class="muted"><mat-icon class="inline-ic">lock</mat-icon>Only an administrator can add charts.</p> }
        <div class="form">
          <mat-form-field appearance="outline" class="wide">
            <mat-label>Chart name</mat-label>
            <input matInput [ngModel]="name()" (ngModelChange)="name.set($event)" maxlength="60" placeholder="West region compliance" />
          </mat-form-field>
          <mat-form-field appearance="outline" class="wide">
            <mat-label>Chart type</mat-label>
            <mat-select [value]="visual()" (selectionChange)="visual.set($event.value)">
              <mat-optgroup label="Modern charts">
                @for (t of modernCharts; track t.id) { <mat-option [value]="t.id">{{ t.name }}</mat-option> }
              </mat-optgroup>
              <mat-optgroup label="Bar charts">
                @for (t of barCharts; track t.id) { <mat-option [value]="t.id">{{ t.name }}</mat-option> }
              </mat-optgroup>
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" class="wide">
            <mat-label>Data</mat-label>
            <mat-select [value]="source()" (selectionChange)="setSource($event.value)">
              <mat-option value="trend">Monthly trends</mat-option>
              <mat-option value="business-unit">Business units</mat-option>
              <mat-option value="usage">Report usage</mat-option>
              <mat-option value="vendor-risk">Vendor risk</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" class="wide">
            <mat-label>Measures</mat-label>
            <mat-select multiple [value]="metricIds()" (selectionChange)="metricIds.set($event.value)">
              @for (m of measureChoices(); track m.id) {
                <mat-option [value]="m.id">{{ m.name }}{{ m.percent ? ' (%)' : '' }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (formError()) { <p class="err">{{ formError() }}</p> }
          <button mat-flat-button (click)="add()" [disabled]="!settings.canEdit() || settings.saving()"><mat-icon>add_chart</mat-icon>Add custom chart</button>
        </div>
      </section>

      <section class="card card-pad">
        <h2>Custom charts</h2>
        <p class="muted intro">Charts built above, with the data and measures used to draw them.</p>
        <h3>Modern charts</h3>
        @for (chart of modernCustom(); track chart.id) {
          <div class="pref">
            <div class="copy">
              <strong><mat-icon>{{ iconFor(chart.visual) }}</mat-icon>{{ chart.name }}</strong>
              <span class="muted">Data: {{ sourceLabel(chart.source) }} · Measures: {{ measureNames(chart.metricIds) }}</span>
            </div>
            <span class="pair">
              <button mat-stroked-button [class.on]="settings.enabled().includes(chart.id)" (click)="toggle(chart.id, chart.name)" [disabled]="!settings.canEdit() || settings.saving()">
                <mat-icon>{{ settings.enabled().includes(chart.id) ? 'check' : 'add' }}</mat-icon>{{ settings.enabled().includes(chart.id) ? 'On dashboard' : 'Add' }}
              </button>
              <button mat-stroked-button (click)="remove(chart.id)" [disabled]="!settings.canEdit() || settings.saving()"><mat-icon>delete</mat-icon>Remove</button>
            </span>
          </div>
        } @empty { <p class="muted">No custom modern charts.</p> }
        <h3>Bar charts</h3>
        @for (chart of barCustom(); track chart.id) {
          <div class="pref">
            <div class="copy">
              <strong><mat-icon>{{ iconFor(chart.visual) }}</mat-icon>{{ chart.name }}</strong>
              <span class="muted">Data: {{ sourceLabel(chart.source) }} · Measures: {{ measureNames(chart.metricIds) }}</span>
            </div>
            <span class="pair">
              <button mat-stroked-button [class.on]="settings.enabled().includes(chart.id)" (click)="toggle(chart.id, chart.name)" [disabled]="!settings.canEdit() || settings.saving()">
                <mat-icon>{{ settings.enabled().includes(chart.id) ? 'check' : 'add' }}</mat-icon>{{ settings.enabled().includes(chart.id) ? 'On dashboard' : 'Add' }}
              </button>
              <button mat-stroked-button (click)="remove(chart.id)" [disabled]="!settings.canEdit() || settings.saving()"><mat-icon>delete</mat-icon>Remove</button>
            </span>
          </div>
        } @empty { <p class="muted">No custom bar charts.</p> }
      </section>
    </div>`,
  styles: [`
    .narrow { max-width: 1100px; }
    .summary { display: flex; align-items: center; gap: 12px; padding: 14px 16px; margin-bottom: 12px; mat-icon { color: var(--rd-primary); } strong { display: block; } span { font-size: 12.5px; } }
    .readonly { display: flex; align-items: center; gap: 8px; padding: 10px 14px; margin-bottom: 12px; border-radius: 12px; background: var(--rd-info-bg); color: var(--rd-info); font-size: 13px; }
    .type-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    .type-copy { min-width: 0; }
    .type-toggle { flex: none; }
    .type-card.on { border-color: color-mix(in srgb, var(--rd-primary) 55%, var(--rd-border)); box-shadow: 0 0 0 1px color-mix(in srgb, var(--rd-primary) 30%, transparent); }
    .pair { display: inline-flex; gap: 8px; flex-wrap: wrap; }
    .inline-ic { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }
    .type-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 12px; }
    .type-card { border: 1px solid var(--rd-border); border-radius: 12px; padding: 12px; min-width: 0; .type-copy strong { display: block; margin-bottom: 2px; } .type-copy > span { display: block; font-size: 12px; } }
    @media (max-width: 800px) { .type-grid { grid-template-columns: 1fr; } }
    section { margin-bottom: 16px; }
    h2 { font-size: 15px; margin: 0 0 6px; }
    h3 { font-size: 13px; margin: 14px 0 0; color: var(--rd-muted); }
    .intro { margin: 0 0 4px; font-size: 13px; }
    .pref { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 0; border-top: 1px solid var(--rd-border); flex-wrap: wrap; }
    .copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; strong { display: flex; align-items: center; gap: 8px; } mat-icon { color: var(--rd-primary); font-size: 18px; width: 18px; height: 18px; } span { font-size: 12.5px; } }
    .on { border-color: var(--rd-primary); color: var(--rd-primary); }
    .form { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 12px; }
    .wide { width: min(520px, 100%); }
    .field { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--rd-muted); }
    .err { margin: 0; color: var(--rd-bad); font-size: 13px; }
  `],
})
export class ChartSettingsComponent implements OnInit {
  readonly settings = inject(ChartSettingsService);
  private readonly notify = inject(NotifyService);
  private readonly api = inject(ApiService);
  private readonly summary = signal<DashboardSummary | null>(null);
  readonly loaded = signal(false);
  readonly recommended = RECOMMENDED_CHARTS;

  readonly modernCharts = MODERN_CHARTS;
  readonly barCharts = CHART_PRESETS.filter((c) => !MODERN_CHARTS.some((m) => m.id === c.visual)).map((c) => ({ id: c.visual, name: c.name }));
  readonly name = signal('');
  readonly visual = signal<ChartVisual>('donut');
  readonly source = signal<ChartSource>('business-unit');
  readonly metricIds = signal<string[]>([]);
  readonly formError = signal<string | null>(null);
  readonly measureChoices = computed(() => metricsFor(this.source()));
  private readonly modernIds = new Set<string>(MODERN_CHARTS.map((c) => c.id));
  readonly modernCustom = computed(() => this.settings.custom().filter((c) => this.modernIds.has(c.visual)));
  readonly barCustom = computed(() => this.settings.custom().filter((c) => !this.modernIds.has(c.visual)));
  private readonly boards = computed(() => {
    const d = this.summary();
    if (!d) return [] as ChartBoard[];
    return CHART_PRESETS.map((preset) => {
      const measures = preset.metricIds.map((id) => metricById(id)?.name ?? id).join(', ');
      const dataName = preset.source === 'trend' ? 'Monthly trends' : preset.source === 'usage' ? 'Report usage' : preset.source === 'vendor-risk' ? 'Vendor risk' : 'Business units';
      return buildChartBoard(preset.id, preset.name, `${dataName} · ${measures}`, preset.visual, preset.source, preset.metricIds, d);
    }).filter((chart): chart is ChartBoard => !!chart);
  });
  readonly modernBoards = computed(() => this.boards().filter((c) => this.modernIds.has(c.visual)));
  readonly barBoards = computed(() => this.boards().filter((c) => !this.modernIds.has(c.visual)));

  ngOnInit(): void {
    this.api.dashboard().subscribe({
      next: (d) => { this.summary.set(d); this.loaded.set(true); },
      error: () => { this.summary.set(null); this.loaded.set(true); },
    });
  }

  setSource(source: ChartSource): void {
    this.source.set(source);
    this.metricIds.set([]);
  }

  add(): void {
    const name = this.name().trim();
    const metricIds = this.metricIds();
    if (!name) { this.formError.set('Enter a name for the chart.'); return; }
    if (!metricIds.length) { this.formError.set('Choose at least one measure.'); return; }
    const picked = this.measureChoices().filter((m) => metricIds.includes(m.id));
    if (picked.some((m) => m.percent) && picked.some((m) => !m.percent)) {
      this.formError.set('Keep percentages separate from counts. Add them as two charts.');
      return;
    }
    this.run(this.settings.addCustom({ name, visual: this.visual(), source: this.source(), metricIds }), `${name} was added to the dashboard.`, () => {
      this.name.set('');
      this.metricIds.set([]);
      this.formError.set(null);
    });
  }

  /** Turns a chart on or off on the dashboard (for every user). */
  toggle(id: string, name: string): void {
    const on = this.settings.isOn(id);
    this.run(this.settings.toggle(id), on ? `${name} was removed from the dashboard.` : `${name} was added to the dashboard.`);
  }

  remove(id: string): void {
    this.run(this.settings.removeCustom(id), 'Custom chart removed.');
  }

  restore(): void {
    this.run(this.settings.reset(), 'The default dashboard charts are back.');
  }

  private run(action: Promise<void>, message: string, done?: () => void): void {
    action.then(() => { done?.(); this.notify.success(message); }).catch((e) => this.notify.error(errorMessage(e)));
  }

  iconFor(visual: ChartVisual): string {
    if (visual === 'line' || visual === 'step-line' || visual === 'area' || visual === 'stacked-area') return 'show_chart';
    if (visual === 'bar3d') return 'view_in_ar';
    if (visual.includes('bar') || visual === 'lollipop' || visual === 'bullet' || visual === 'dumbbell') return 'bar_chart';
    return 'pie_chart';
  }

  sourceLabel(source: ChartSource): string {
    return source === 'trend' ? 'Monthly trends' : source === 'usage' ? 'Report usage' : source === 'vendor-risk' ? 'Vendor risk' : 'Business units';
  }

  measureNames(ids: string[]): string {
    return ids.map((id) => metricById(id)?.name ?? id).join(', ');
  }
}
