import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { autoFitWidth, clampWidth, moveColumnByKey, resizeColumn, visibleColumns } from '../../core/column-layout';
import { formatCell, statusTone } from '../../core/format';
import { ColumnDefinition, ColumnLayoutItem, ReportRow, SortSpec } from '../../core/models';
import { PreferencesService } from '../../core/preferences.service';

interface GridColumn { def: ColumnDefinition; layout: ColumnLayoutItem; }

/**
 * Data grid with server-side sorting/pagination, drag-and-drop column reordering, resizable headers,
 * auto-fit, sticky header and horizontal scrolling. Layout changes are emitted so the parent can persist them.
 */
@Component({
  selector: 'app-report-grid',
  imports: [MatPaginatorModule, MatIconModule, MatProgressBarModule, MatTooltipModule],
  templateUrl: './report-grid.component.html',
  styleUrl: './report-grid.component.scss',
})
export class ReportGridComponent {
  private readonly prefs = inject(PreferencesService);

  readonly columns = input.required<ColumnDefinition[]>();
  readonly layout = input.required<ColumnLayoutItem[]>();
  readonly rows = input<ReportRow[]>([]);
  readonly total = input(0);
  readonly page = input(1);
  readonly pageSize = input(25);
  readonly sort = input<SortSpec[]>([]);
  readonly loading = input(false);
  readonly maxHeight = input<string>('calc(100vh - 360px)');
  readonly pageSizeOptions = input<number[]>([10, 25, 50, 100]);
  readonly showPaginator = input(true);

  readonly layoutChange = output<ColumnLayoutItem[]>();
  readonly sortChange = output<SortSpec[]>();
  readonly pageChange = output<{ page: number; pageSize: number }>();

  /** Widths overridden while the user is dragging a resize handle (smooth, no emit per pixel). */
  private readonly liveWidths = signal<Record<string, number>>({});
  readonly dragKey = signal<string | null>(null);
  readonly dropKey = signal<string | null>(null);
  /** Column being resized; header drag-and-drop is disabled meanwhile so the browser does not start a native drag. */
  readonly resizingKey = signal<string | null>(null);
  private resizing = false;

  readonly gridColumns = computed<GridColumn[]>(() => {
    const defs = new Map(this.columns().map((c) => [c.key, c]));
    return visibleColumns(this.layout())
      .filter((l) => defs.has(l.key))
      .map((l) => ({ def: defs.get(l.key)!, layout: l }));
  });

  readonly tableWidth = computed(() => this.gridColumns().reduce((s, c) => s + this.width(c), 0));
  readonly dateFormat = computed(() => this.prefs.prefs().dateFormat);

  width(c: GridColumn): number {
    return Math.max(this.liveWidths()[c.def.key] ?? c.layout.width, headerMinWidth(c.def.header));
  }

  sortIndex(key: string): number {
    return this.sort().findIndex((s) => s.field === key);
  }

  sortDir(key: string): 'asc' | 'desc' | null {
    return this.sort().find((s) => s.field === key)?.direction ?? null;
  }

  ariaSort(key: string): string {
    const d = this.sortDir(key);
    return d === 'asc' ? 'ascending' : d === 'desc' ? 'descending' : 'none';
  }

  /** Click: asc → desc → none. Shift+click adds a secondary sort. */
  toggleSort(col: ColumnDefinition, event: MouseEvent | KeyboardEvent): void {
    if (!col.sortable || this.resizing) return;
    const current = this.sortDir(col.key);
    const next: 'asc' | 'desc' | null = current === null ? 'asc' : current === 'asc' ? 'desc' : null;
    let sort = event.shiftKey ? this.sort().filter((s) => s.field !== col.key) : [];
    if (next) sort = event.shiftKey ? [...sort, { field: col.key, direction: next }] : [{ field: col.key, direction: next }];
    this.sortChange.emit(sort);
  }

  onHeaderKey(col: ColumnDefinition, event: KeyboardEvent): void {
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const visible = this.gridColumns();
      const idx = visible.findIndex((c) => c.def.key === col.key);
      const target = visible[idx + (event.key === 'ArrowLeft' ? -1 : 1)];
      if (target) this.layoutChange.emit(moveColumnByKey(this.layout(), col.key, target.def.key));
    }
  }

  // ---------- drag & drop reordering (native HTML5 DnD on header cells) ----------
  onDragStart(key: string, event: DragEvent): void {
    if (this.resizing) { event.preventDefault(); return; }
    this.dragKey.set(key);
    event.dataTransfer?.setData('text/plain', key);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  onDragOver(key: string, event: DragEvent): void {
    if (!this.dragKey() || this.dragKey() === key) return;
    event.preventDefault();
    this.dropKey.set(key);
  }

  onDrop(key: string, event: DragEvent): void {
    event.preventDefault();
    const from = this.dragKey();
    this.dragKey.set(null);
    this.dropKey.set(null);
    if (from && from !== key) this.layoutChange.emit(moveColumnByKey(this.layout(), from, key));
  }

  onDragEnd(): void {
    this.dragKey.set(null);
    this.dropKey.set(null);
  }

  // ---------- resizing ----------
  startResize(c: GridColumn, event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.resizing = true;
    const handle = event.target as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const startWidth = this.width(c);
    const key = c.def.key;
    this.resizingKey.set(key);
    const move = (e: PointerEvent) => this.liveWidths.update((w) => ({ ...w, [key]: clampWidth(startWidth + e.clientX - startX) }));
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      const finalWidth = this.liveWidths()[key] ?? startWidth;
      this.liveWidths.update((w) => { const { [key]: _, ...rest } = w; return rest; });
      if (finalWidth !== c.layout.width) this.layoutChange.emit(resizeColumn(this.layout(), key, finalWidth));
      this.resizingKey.set(null);
      setTimeout(() => (this.resizing = false), 0);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  onResizeKey(c: GridColumn, event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 40 : 10);
    this.layoutChange.emit(resizeColumn(this.layout(), c.def.key, this.width(c) + delta));
  }

  autoFit(c: GridColumn, event?: Event): void {
    event?.stopPropagation();
    this.layoutChange.emit(resizeColumn(this.layout(), c.def.key, this.fitWidth(c.def)));
  }

  /** Auto-fits every visible column to its header and the rows currently loaded. */
  autoFitAll(): ColumnLayoutItem[] {
    let layout = this.layout();
    for (const c of this.gridColumns()) layout = resizeColumn(layout, c.def.key, this.fitWidth(c.def));
    this.layoutChange.emit(layout);
    return layout;
  }

  private fitWidth(def: ColumnDefinition): number {
    const texts = this.rows().map((r) => this.display(def, r));
    return autoFitWidth(def.header, texts, measureText);
  }

  // ---------- cells ----------
  display(def: ColumnDefinition, row: ReportRow): string {
    return formatCell(def, row[def.key], this.dateFormat());
  }

  tone(value: unknown) {
    return statusTone(value);
  }

  daysTone(value: unknown): string {
    const n = Number(value);
    if (n < 0) return 'bad';
    if (n <= 30) return 'warn';
    if (n <= 60) return 'info';
    return '';
  }

  isNumeric(def: ColumnDefinition): boolean {
    return def.type === 'Number' || def.type === 'Currency';
  }

  onPage(e: PageEvent): void {
    this.pageChange.emit({ page: e.pageIndex + 1, pageSize: e.pageSize });
  }

  trackRow = (index: number, row: ReportRow) => row.id ?? index;
}

/**
 * Narrowest width at which a header still wraps only between words: its longest word plus the header chrome
 * (6px + 14px padding, 16px drag grip, 16px sort icon, two 4px gaps, 2px rounding slack).
 */
const headerMinCache = new Map<string, number>();
export function headerMinWidth(header: string): number {
  let w = headerMinCache.get(header);
  if (w === undefined) {
    const longest = Math.max(...header.split(/[\s/]+/).filter(Boolean).map((word) => measureText(word, true)), 0);
    w = Math.ceil(longest + 62);
    headerMinCache.set(header, w);
  }
  return w;
}

let canvas: HTMLCanvasElement | null = null;
/** Measures rendered text width using the grid fonts. */
export function measureText(text: string, bold = false): number {
  if (typeof document === 'undefined') return text.length * 7.5;
  canvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return text.length * 7.5;
  ctx.font = bold ? '600 12.5px Inter, Roboto, sans-serif' : '13px Inter, Roboto, sans-serif';
  return ctx.measureText(text).width;
}
