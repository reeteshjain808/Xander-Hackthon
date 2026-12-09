import { NgTemplateOutlet } from '@angular/common';
import { Component, OnDestroy, computed, effect, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Subject, Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { OPERATOR_LABELS, describeFilter } from '../core/format';
import { ColumnDefinition, FilterSpec } from '../core/models';
import { DateFormat } from '../core/preferences.service';

export const DATE_PRESETS: { label: string; value: string }[] = [
  { label: 'Today', value: 'today' },
  { label: '7 days ago', value: 'today-7' },
  { label: '30 days ago', value: 'today-30' },
  { label: '90 days ago', value: 'today-90' },
  { label: 'In 7 days', value: 'today+7' },
  { label: 'In 30 days', value: 'today+30' },
  { label: 'In 60 days', value: 'today+60' },
  { label: 'In 90 days', value: 'today+90' },
  { label: 'Start of this month', value: 'startOfMonth' },
  { label: 'End of this month', value: 'endOfMonth' },
  { label: 'Start of last month', value: 'startOfLastMonth' },
  { label: 'End of last month', value: 'endOfLastMonth' },
  { label: 'Start of next month', value: 'startOfNextMonth' },
  { label: 'End of next month', value: 'endOfNextMonth' },
  { label: 'Start of this year', value: 'startOfYear' },
  { label: 'End of this year', value: 'endOfYear' },
];

interface DraftFilter extends FilterSpec { uid: number; }

/** Search box + structured filter builder. Only metadata-defined fields and operators can be chosen. */
@Component({
  selector: 'app-filter-bar',
  imports: [FormsModule, NgTemplateOutlet, MatButtonModule, MatIconModule, MatSelectModule, MatFormFieldModule, MatInputModule, MatTooltipModule],
  template: `
    <div class="fb">
      <div class="top">
        <div class="search">
          <mat-icon>search</mat-icon>
          <input [ngModel]="searchText()" (ngModelChange)="onSearch($event)" placeholder="Search all text columns…" aria-label="Search report" />
          @if (searchText()) { <button class="x" (click)="onSearch('')" aria-label="Clear search"><mat-icon>close</mat-icon></button> }
        </div>
        <button mat-stroked-button (click)="toggleEditor()" [class.active]="editorOpen()">
          <mat-icon>filter_list</mat-icon>Filters @if (filters().length) { <span class="count">{{ filters().length }}</span> }
        </button>
        <div class="chips">
          @for (f of filters(); track $index) {
            <span class="filter-chip">{{ describe(f) }}<button (click)="remove($index)" [attr.aria-label]="'Remove filter ' + describe(f)"><mat-icon>close</mat-icon></button></span>
          }
          @if (filters().length) { <button mat-button class="clear" (click)="clearAll()">Clear all</button> }
        </div>
      </div>

      @if (editorOpen()) {
        <div class="editor card">
          @for (d of drafts(); track d.uid) {
            <div class="frow">
              <mat-form-field appearance="outline" class="dense f-field">
                <mat-label>Field</mat-label>
                <mat-select [ngModel]="d.field" (ngModelChange)="setField(d, $event)">
                  @for (c of filterable(); track c.key) { <mat-option [value]="c.key">{{ c.header }}</mat-option> }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline" class="dense f-op">
                <mat-label>Operator</mat-label>
                <mat-select [(ngModel)]="d.operator" (ngModelChange)="touch()">
                  @for (op of col(d.field)?.operators ?? []; track op) { <mat-option [value]="op">{{ opLabel(op) }}</mat-option> }
                </mat-select>
              </mat-form-field>

              @if (d.operator !== 'isEmpty' && d.operator !== 'isNotEmpty') {
                @let c = col(d.field);
                @if (c && options(c).length && (d.operator === 'in')) {
                  <mat-form-field appearance="outline" class="dense f-val">
                    <mat-label>Values</mat-label>
                    <mat-select multiple [(ngModel)]="d.values">
                      @for (o of options(c); track o) { <mat-option [value]="o">{{ o }}</mat-option> }
                    </mat-select>
                  </mat-form-field>
                } @else if (c && options(c).length && (d.operator === 'eq' || d.operator === 'neq')) {
                  <mat-form-field appearance="outline" class="dense f-val">
                    <mat-label>Value</mat-label>
                    <mat-select [(ngModel)]="d.value">
                      @for (o of options(c); track o) { <mat-option [value]="o">{{ o }}</mat-option> }
                    </mat-select>
                  </mat-form-field>
                } @else if (c?.type === 'Date') {
                  <div class="date-pair">
                    <ng-container *ngTemplateOutlet="dateInput; context: { $implicit: d, prop: 'value' }"></ng-container>
                    @if (d.operator === 'between') {
                      <span class="and">and</span>
                      <ng-container *ngTemplateOutlet="dateInput; context: { $implicit: d, prop: 'valueTo' }"></ng-container>
                    }
                  </div>
                } @else {
                  <mat-form-field appearance="outline" class="dense f-val">
                    <mat-label>{{ d.operator === 'between' ? 'From' : d.operator === 'in' ? 'Values (comma separated)' : 'Value' }}</mat-label>
                    <input matInput [type]="c?.type === 'Number' || c?.type === 'Currency' ? 'number' : 'text'" [(ngModel)]="d.value" (keyup.enter)="apply()" />
                  </mat-form-field>
                  @if (d.operator === 'between') {
                    <mat-form-field appearance="outline" class="dense f-val">
                      <mat-label>To</mat-label>
                      <input matInput type="number" [(ngModel)]="d.valueTo" (keyup.enter)="apply()" />
                    </mat-form-field>
                  }
                }
              }
              <button mat-icon-button (click)="removeDraft(d.uid)" aria-label="Remove filter row"><mat-icon>delete_outline</mat-icon></button>
            </div>
          }
          @if (!drafts().length) { <div class="muted none">No filters. Add one to narrow the report.</div> }
          @if (error()) { <div class="err">{{ error() }}</div> }
          <div class="ed-actions">
            <button mat-button (click)="addDraft()"><mat-icon>add</mat-icon>Add filter</button>
            <span class="spacer"></span>
            <button mat-button (click)="editorOpen.set(false)">Close</button>
            <button mat-flat-button (click)="apply()"><mat-icon>check</mat-icon>Apply filters</button>
          </div>
        </div>
      }
    </div>

    <ng-template #dateInput let-d let-prop="prop">
      <div class="date-ctl">
        <mat-form-field appearance="outline" class="dense f-preset">
          <mat-label>{{ prop === 'valueTo' ? 'To' : d.operator === 'between' ? 'From' : 'Date' }}</mat-label>
          <mat-select [ngModel]="presetOf(d[prop])" (ngModelChange)="setPreset(d, prop, $event)">
            <mat-option value="__custom">Specific date…</mat-option>
            @for (p of presets; track p.value) { <mat-option [value]="p.value">{{ p.label }}</mat-option> }
          </mat-select>
        </mat-form-field>
        @if (presetOf(d[prop]) === '__custom') {
          <input class="native-date" type="date" [ngModel]="d[prop]" (ngModelChange)="d[prop] = $event" [attr.aria-label]="'Pick date'" />
        }
      </div>
    </ng-template>
  `,
  styles: [`
    .fb { display: flex; flex-direction: column; gap: 10px; }
    .top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .search { display: flex; align-items: center; gap: 6px; height: 40px; padding: 0 8px 0 12px; min-width: 240px; flex: 0 1 340px;
      border: 1px solid var(--rd-border); border-radius: 10px; background: var(--rd-surface-2);
      input { border: 0; outline: 0; background: transparent; flex: 1; font: inherit; color: var(--rd-text); min-width: 0; }
      mat-icon { color: var(--rd-muted); font-size: 20px; width: 20px; height: 20px; }
      &:focus-within { border-color: var(--rd-primary); }
      .x { border: 0; background: none; cursor: pointer; color: var(--rd-muted); display: flex; padding: 2px; } }
    .active { background: var(--rd-primary-soft); }
    .count { background: var(--rd-primary); color: var(--rd-on-primary); border-radius: 10px; padding: 0 7px; font-size: 11px; margin-left: 6px; line-height: 18px; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .clear { font-size: 12.5px; }
    .editor { padding: 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: var(--rd-shadow-lg); }
    .frow { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .f-field { width: 210px; } .f-op { width: 150px; } .f-val { width: 220px; } .f-preset { width: 190px; }
    .date-pair { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .date-ctl { display: flex; align-items: center; gap: 6px; }
    .native-date { height: 40px; border: 1px solid var(--rd-border); border-radius: 8px; padding: 0 8px; background: var(--rd-surface-2); color: var(--rd-text); font: inherit; }
    .and { color: var(--rd-muted); font-size: 12px; }
    .none { padding: 6px 2px; }
    .err { color: var(--rd-bad); font-size: 12.5px; }
    .ed-actions { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--rd-border); padding-top: 10px; margin-top: 4px; }
    @media (max-width: 700px) { .f-field, .f-op, .f-val, .f-preset { width: 100%; } .search { flex: 1 1 100%; } }
  `],
})
export class FilterBarComponent implements OnDestroy {
  readonly columns = input.required<ColumnDefinition[]>();
  readonly filters = input<FilterSpec[]>([]);
  readonly search = input<string | null | undefined>('');
  readonly lookups = input<Record<string, string[]>>({});
  readonly dateFormat = input<DateFormat>('MM/dd/yyyy');
  readonly filtersChange = output<FilterSpec[]>();
  readonly searchChange = output<string>();

  readonly presets = DATE_PRESETS;
  readonly editorOpen = signal(false);
  readonly drafts = signal<DraftFilter[]>([]);
  readonly error = signal<string | null>(null);
  readonly searchText = signal('');
  readonly filterable = computed(() => this.columns().filter((c) => c.filterable));
  private uid = 1;
  private readonly search$ = new Subject<string>();
  private readonly sub: Subscription;

  constructor() {
    effect(() => {
      const s = this.search() ?? '';
      untracked(() => this.searchText.set(s));
    });
    this.sub = this.search$.pipe(debounceTime(400), distinctUntilChanged()).subscribe((s) => this.searchChange.emit(s));
  }

  ngOnDestroy(): void { this.sub.unsubscribe(); }

  col(key: string) { return this.columns().find((c) => c.key === key); }
  opLabel(op: string) { return OPERATOR_LABELS[op] ?? op; }
  describe(f: FilterSpec) { return describeFilter(f, this.col(f.field), this.dateFormat()); }
  options(c: ColumnDefinition): string[] { return c.options ?? this.lookups()[c.key] ?? []; }

  onSearch(value: string) {
    this.searchText.set(value);
    this.search$.next(value.trim());
  }

  toggleEditor() {
    if (!this.editorOpen()) {
      this.drafts.set(this.filters().map((f) => ({ ...f, values: f.values ? [...f.values] : f.values, uid: this.uid++ })));
      if (!this.drafts().length) this.addDraft();
      this.error.set(null);
    }
    this.editorOpen.update((v) => !v);
  }

  addDraft() {
    const first = this.filterable()[0];
    if (!first) return;
    this.drafts.update((d) => [...d, { uid: this.uid++, field: first.key, operator: first.operators[0], value: null, valueTo: null, values: [] }]);
  }

  removeDraft(uid: number) { this.drafts.update((d) => d.filter((x) => x.uid !== uid)); }

  setField(d: DraftFilter, key: string) {
    const c = this.col(key);
    d.field = key;
    d.operator = c?.type === 'Date' ? 'between' : c?.operators.includes('eq') ? 'eq' : (c?.operators[0] ?? 'eq');
    d.value = c?.type === 'Date' ? 'today' : null;
    d.valueTo = c?.type === 'Date' ? 'today+30' : null;
    d.values = [];
    this.touch();
  }

  touch() { this.drafts.update((d) => [...d]); }

  presetOf(value: string | null | undefined): string {
    if (!value) return 'today';
    return DATE_PRESETS.some((p) => p.value === value) ? value : '__custom';
  }

  setPreset(d: DraftFilter, prop: 'value' | 'valueTo', preset: string) {
    d[prop] = preset === '__custom' ? new Date().toISOString().slice(0, 10) : preset;
    this.touch();
  }

  apply() {
    const result: FilterSpec[] = [];
    for (const d of this.drafts()) {
      const c = this.col(d.field);
      if (!c) continue;
      const needsValue = !['isEmpty', 'isNotEmpty'].includes(d.operator);
      if (d.operator === 'in') {
        const values = d.values?.length ? d.values : String(d.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        if (!values.length) { this.error.set(`Choose at least one value for ${c.header}.`); return; }
        result.push({ field: d.field, operator: d.operator, values });
        continue;
      }
      if (needsValue && (d.value == null || String(d.value).trim() === '')) { this.error.set(`Enter a value for ${c.header}.`); return; }
      if (d.operator === 'between' && (d.valueTo == null || String(d.valueTo).trim() === '')) { this.error.set(`Enter both values for ${c.header}.`); return; }
      result.push({
        field: d.field,
        operator: d.operator,
        value: needsValue ? String(d.value).trim() : null,
        valueTo: d.operator === 'between' ? String(d.valueTo).trim() : null,
      });
    }
    this.error.set(null);
    this.editorOpen.set(false);
    this.filtersChange.emit(result);
  }

  remove(index: number) { this.filtersChange.emit(this.filters().filter((_, i) => i !== index)); }
  clearAll() { this.filtersChange.emit([]); }
}
