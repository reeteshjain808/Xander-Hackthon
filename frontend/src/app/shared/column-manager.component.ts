import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, moveColumn, resizeColumn, setAllVisible, toggleColumn, visibleColumns } from '../core/column-layout';
import { ColumnDefinition, ColumnLayoutItem } from '../core/models';

export type SaveState = 'saved' | 'saving' | 'local' | 'default' | 'error';

const TYPE_ICONS: Record<string, string> = { String: 'text_fields', Enum: 'label', Number: 'tag', Currency: 'attach_money', Date: 'calendar_today' };

/** Add/remove (show/hide), drag-reorder and size report columns. Changes apply to the grid immediately. */
@Component({
  selector: 'app-column-manager',
  imports: [DragDropModule, MatCheckboxModule, MatIconModule, MatButtonModule, MatTooltipModule, FormsModule],
  template: `
    <div class="cm">
      <div class="cm-head">
        <div>
          <div class="title">Columns</div>
          <div class="muted small">{{ visibleCount() }} of {{ layout().length }} shown · drag to reorder</div>
        </div>
        <span class="state" [class]="saveState()">
          @switch (saveState()) {
            @case ('saving') { <mat-icon>sync</mat-icon> Saving… }
            @case ('saved') { <mat-icon>cloud_done</mat-icon> Saved }
            @case ('local') { <mat-icon>save</mat-icon> Saved locally }
            @case ('error') { <mat-icon>error</mat-icon> Not saved }
            @default { <mat-icon>restart_alt</mat-icon> Default layout }
          }
        </span>
      </div>

      <div class="search">
        <mat-icon>search</mat-icon>
        <input [ngModel]="filter()" (ngModelChange)="filter.set($event)" placeholder="Find a column" aria-label="Find a column" />
      </div>

      <div class="bulk">
        <button mat-button (click)="emit(setAll(true))"><mat-icon>visibility</mat-icon>Show all</button>
        <button mat-button (click)="emit(setAll(false))"><mat-icon>visibility_off</mat-icon>Hide all</button>
      </div>

      <div class="list" cdkDropList (cdkDropListDropped)="drop($event)" [cdkDropListDisabled]="!!filter()">
        @for (item of ordered(); track item.key; let i = $index) {
          @if (matches(item.key)) {
            <div class="item" cdkDrag [cdkDragData]="i" [class.hidden-col]="!item.visible">
              <mat-icon class="handle" cdkDragHandle [matTooltip]="filter() ? 'Clear the search to reorder' : 'Drag to reorder'">drag_indicator</mat-icon>
              <mat-checkbox [checked]="item.visible" (change)="emit(toggle(item.key, $event.checked))" [disabled]="item.visible && visibleCount() === 1"
                [attr.aria-label]="'Show ' + header(item.key)"></mat-checkbox>
              <mat-icon class="type" [matTooltip]="def(item.key)?.type ?? ''">{{ typeIcon(item.key) }}</mat-icon>
              <span class="name" [title]="def(item.key)?.description ?? header(item.key)">{{ header(item.key) }}</span>
              <input class="width" type="number" [min]="min" [max]="max" step="10" [value]="item.width"
                (change)="emit(resize(item.key, +$any($event.target).value))" [attr.aria-label]="'Width of ' + header(item.key) + ' in pixels'" />
              <span class="px">px</span>
              <div class="moves">
                <button mat-icon-button (click)="emit(move(i, i - 1))" [disabled]="i === 0 || !!filter()" aria-label="Move up"><mat-icon>keyboard_arrow_up</mat-icon></button>
                <button mat-icon-button (click)="emit(move(i, i + 1))" [disabled]="i === ordered().length - 1 || !!filter()" aria-label="Move down"><mat-icon>keyboard_arrow_down</mat-icon></button>
              </div>
            </div>
          }
        }
      </div>

      <div class="cm-actions">
        <button mat-stroked-button (click)="autoFit.emit()" matTooltip="Fit visible columns to their content"><mat-icon>fit_width</mat-icon>Auto-fit</button>
        <button mat-stroked-button (click)="reset.emit()"><mat-icon>restart_alt</mat-icon>Reset to default</button>
      </div>
    </div>`,
  styles: [`
    .cm { display: flex; flex-direction: column; gap: 10px; height: 100%; min-height: 0; }
    .cm-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .title { font-weight: 600; font-size: 15px; }
    .small { font-size: 12px; }
    .state { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--rd-muted); white-space: nowrap;
      mat-icon { font-size: 16px; width: 16px; height: 16px; } &.saved { color: var(--rd-good); } &.error { color: var(--rd-bad); } &.local { color: var(--rd-warn); } }
    .search { display: flex; align-items: center; gap: 6px; border: 1px solid var(--rd-border); border-radius: 10px; padding: 0 10px; height: 38px; background: var(--rd-surface-2);
      input { border: 0; outline: 0; background: transparent; flex: 1; color: var(--rd-text); font: inherit; } mat-icon { color: var(--rd-muted); font-size: 20px; width: 20px; height: 20px; } }
    .bulk { display: flex; gap: 4px; }
    .list { flex: 1; overflow-y: auto; min-height: 120px; border: 1px solid var(--rd-border); border-radius: 12px; }
    .item { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 4px; border-bottom: 1px solid var(--rd-border); background: var(--rd-surface); font-size: 13px; }
    .item:last-child { border-bottom: 0; }
    .item.hidden-col .name, .item.hidden-col .type { opacity: .5; }
    .handle { cursor: grab; color: var(--rd-muted); font-size: 20px; width: 20px; height: 20px; }
    .type { color: var(--rd-muted); font-size: 16px; width: 16px; height: 16px; }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .width { width: 58px; border: 1px solid var(--rd-border); border-radius: 6px; padding: 3px 4px; background: var(--rd-surface-2); color: var(--rd-text); font: inherit; font-size: 12px; text-align: right; }
    .px { font-size: 11px; color: var(--rd-muted); }
    .moves { display: flex; } .moves button { --mat-icon-button-state-layer-size: 28px; width: 28px; height: 28px; padding: 2px; }
    .cm-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .cdk-drag-preview { box-shadow: var(--rd-shadow-lg); border-radius: 8px; display: flex; align-items: center; gap: 6px; padding: 4px 8px; background: var(--rd-surface); }
    .cdk-drag-placeholder { opacity: .35; }
    .cdk-drag-animating, .list.cdk-drop-list-dragging .item:not(.cdk-drag-placeholder) { transition: transform 200ms cubic-bezier(0, 0, .2, 1); }
  `],
})
export class ColumnManagerComponent {
  readonly columns = input.required<ColumnDefinition[]>();
  readonly layout = input.required<ColumnLayoutItem[]>();
  readonly saveState = input<SaveState>('default');
  readonly layoutChange = output<ColumnLayoutItem[]>();
  readonly reset = output<void>();
  readonly autoFit = output<void>();

  readonly filter = signal('');
  readonly min = MIN_COLUMN_WIDTH;
  readonly max = MAX_COLUMN_WIDTH;
  readonly ordered = computed(() => [...this.layout()].sort((a, b) => a.order - b.order));
  readonly visibleCount = computed(() => visibleColumns(this.layout()).length);
  private readonly defs = computed(() => new Map(this.columns().map((c) => [c.key, c])));

  def(key: string) { return this.defs().get(key); }
  header(key: string) { return this.defs().get(key)?.header ?? key; }
  typeIcon(key: string) { return TYPE_ICONS[this.defs().get(key)?.type ?? 'String']; }
  matches(key: string) {
    const f = this.filter().trim().toLowerCase();
    return !f || this.header(key).toLowerCase().includes(f) || key.toLowerCase().includes(f);
  }

  toggle(key: string, visible: boolean) { return toggleColumn(this.layout(), key, visible); }
  setAll(visible: boolean) { return setAllVisible(this.layout(), visible); }
  resize(key: string, width: number) { return resizeColumn(this.layout(), key, width); }
  move(from: number, to: number) { return moveColumn(this.layout(), from, to); }
  drop(e: CdkDragDrop<unknown>) { this.emit(moveColumn(this.layout(), e.previousIndex, e.currentIndex)); }
  emit(layout: ColumnLayoutItem[]) { if (layout !== this.layout()) this.layoutChange.emit(layout); }
}
