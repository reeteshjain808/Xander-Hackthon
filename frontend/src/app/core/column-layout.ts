import { ColumnDefinition, ColumnLayoutItem } from './models';

/** Pure helpers for column layouts (visibility, order, width). Kept framework-free so they are easy to unit test. */
export const MIN_COLUMN_WIDTH = 60;
export const MAX_COLUMN_WIDTH = 800;

export function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return 150;
  return Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width)));
}

/** The default layout derived from report metadata. */
export function defaultLayout(columns: ColumnDefinition[]): ColumnLayoutItem[] {
  return columns.map((c, i) => ({ key: c.key, visible: c.defaultVisible, width: c.defaultWidth, order: i }));
}

/**
 * Ensures every metadata column appears exactly once (unknown keys dropped, missing ones appended hidden),
 * widths are clamped and order values are contiguous.
 */
export function normalizeLayout(columns: ColumnDefinition[], layout: ColumnLayoutItem[] | null | undefined): ColumnLayoutItem[] {
  const known = new Map(columns.map((c) => [c.key.toLowerCase(), c]));
  const seen = new Set<string>();
  const result: ColumnLayoutItem[] = [];
  for (const item of [...(layout ?? [])].sort((a, b) => a.order - b.order)) {
    const col = known.get(item.key.toLowerCase());
    if (!col || seen.has(col.key)) continue;
    seen.add(col.key);
    result.push({ key: col.key, visible: !!item.visible, width: clampWidth(item.width || col.defaultWidth), order: 0 });
  }
  for (const col of columns) {
    if (!seen.has(col.key)) result.push({ key: col.key, visible: false, width: col.defaultWidth, order: 0 });
  }
  if (!result.some((c) => c.visible) && result.length) result[0].visible = true;
  return result.map((c, i) => ({ ...c, order: i }));
}

export function visibleColumns(layout: ColumnLayoutItem[]): ColumnLayoutItem[] {
  return layout.filter((c) => c.visible).sort((a, b) => a.order - b.order);
}

/** Show/hide a column. The last visible column cannot be hidden. */
export function toggleColumn(layout: ColumnLayoutItem[], key: string, visible?: boolean): ColumnLayoutItem[] {
  const target = layout.find((c) => c.key === key);
  if (!target) return layout;
  const next = visible ?? !target.visible;
  if (!next && visibleColumns(layout).length <= 1 && target.visible) return layout;
  return layout.map((c) => (c.key === key ? { ...c, visible: next } : c));
}

export function setAllVisible(layout: ColumnLayoutItem[], visible: boolean): ColumnLayoutItem[] {
  if (visible) return layout.map((c) => ({ ...c, visible: true }));
  return layout.map((c, i) => ({ ...c, visible: i === 0 }));
}

/** Moves the column at index `from` to index `to` within the full ordered layout. */
export function moveColumn(layout: ColumnLayoutItem[], from: number, to: number): ColumnLayoutItem[] {
  const ordered = [...layout].sort((a, b) => a.order - b.order);
  if (from < 0 || from >= ordered.length || to < 0 || to >= ordered.length || from === to) return layout;
  const [item] = ordered.splice(from, 1);
  ordered.splice(to, 0, item);
  return ordered.map((c, i) => ({ ...c, order: i }));
}

/** Moves column `key` so it sits where column `targetKey` is (used by header drag & drop). */
export function moveColumnByKey(layout: ColumnLayoutItem[], key: string, targetKey: string): ColumnLayoutItem[] {
  const ordered = [...layout].sort((a, b) => a.order - b.order);
  return moveColumn(ordered, ordered.findIndex((c) => c.key === key), ordered.findIndex((c) => c.key === targetKey));
}

export function resizeColumn(layout: ColumnLayoutItem[], key: string, width: number): ColumnLayoutItem[] {
  return layout.map((c) => (c.key === key ? { ...c, width: clampWidth(width) } : c));
}

export function totalWidth(layout: ColumnLayoutItem[]): number {
  return visibleColumns(layout).reduce((sum, c) => sum + c.width, 0);
}

export function sameLayout(a: ColumnLayoutItem[], b: ColumnLayoutItem[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x.order - y.order);
  const sb = [...b].sort((x, y) => x.order - y.order);
  return sa.every((c, i) => c.key === sb[i].key && c.visible === sb[i].visible && c.width === sb[i].width);
}

/**
 * Computes a width that fits the header and the given cell texts.
 * `measure` returns the rendered pixel width of a string (canvas measureText in the browser).
 */
export function autoFitWidth(header: string, texts: string[], measure: (s: string, bold?: boolean) => number): number {
  const headerWidth = measure(header, true) + 52; // sort icon + drag handle + padding
  const cellWidth = texts.reduce((max, t) => Math.max(max, measure(t)), 0) + 28;
  return clampWidth(Math.min(Math.max(headerWidth, cellWidth), 480));
}
