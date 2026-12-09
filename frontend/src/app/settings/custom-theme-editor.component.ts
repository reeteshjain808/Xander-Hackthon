import { Component, computed, input, model, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { THEME_MODES, THEME_PALETTES } from '../core/theme.service';
import {
  BACKGROUND_ANIMATIONS, CHART_SLOTS, COLOR_FIELDS, COLOR_PRESETS, CustomTheme, ThemeColorKey, ThemeMode, ThemePalette, contrastWarnings, isHex,
} from '../core/theme-custom';

/**
 * Editor for a custom theme. It edits a draft (two-way bound); nothing is applied or saved until the user clicks
 * Save or Save & apply. Every colour can be reset on its own to the base theme's value; "Reset all" clears them all.
 */
@Component({
  selector: 'app-custom-theme-editor',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  template: `
    @let t = theme();
    <section class="editor" aria-labelledby="editor-title" data-testid="theme-editor">
      <header class="ed-head">
        <h3 id="editor-title"><mat-icon>brush</mat-icon>{{ isNew() ? 'Create your theme' : 'Edit theme' }}</h3>
        <span class="muted">Changes show in the live preview below. Nothing is applied until you save or apply.</span>
      </header>

      <div class="row-fields">
        <label class="field name">
          <span>Theme name</span>
          <input type="text" maxlength="40" [value]="t.name" (input)="set('name', $any($event.target).value)" placeholder="e.g. Brand blue" data-testid="theme-name" />
        </label>
        <label class="field">
          <span>Start from</span>
          <select [value]="t.base" (change)="setBase($any($event.target).value)">
            @for (p of palettes; track p.id) { <option [value]="p.id" [selected]="p.id === t.base">{{ p.name }}</option> }
          </select>
        </label>
        <div class="field">
          <span>Appearance</span>
          <div class="seg" role="radiogroup" aria-label="Appearance">
            @for (m of modes; track m.id) {
              <button type="button" role="radio" [attr.aria-checked]="t.appearance === m.id" [class.on]="t.appearance === m.id" (click)="set('appearance', m.id)">
                <mat-icon>{{ m.icon }}</mat-icon>{{ m.id === 'system' ? 'System' : m.name }}
              </button>
            }
          </div>
        </div>
      </div>

      <div class="block">
        <span class="block-title">Professional colour combinations</span>
        <div class="combos">
          @for (c of combos; track c.id) {
            <button type="button" class="combo" (click)="useCombo(c.id)" [attr.data-combo]="c.id">
              <span class="combo-sw" aria-hidden="true">
                <i [style.background]="c.colors.sidebar"></i><i [style.background]="c.colors.background"></i><i [style.background]="c.colors.primary"></i>
                <i [style.background]="'linear-gradient(135deg,' + c.colors.gradientStart + ',' + c.colors.gradientEnd + ')'"></i>
              </span>
              {{ c.name }}
            </button>
          }
        </div>
      </div>

      <div class="block">
        <span class="block-title">Colours <span class="muted">· a dot marks colours you changed</span></span>
        <div class="colors">
          @for (f of fields; track f.key) {
            @let value = t.colors[f.key] ?? base()[f.key] ?? '#888888';
            @let changed = !!t.colors[f.key];
            <div class="color" [class.changed]="changed" [attr.data-color]="f.key">
              <input type="color" [value]="value" (input)="setColor(f.key, $any($event.target).value)" [attr.aria-label]="f.label + ' colour'" />
              <span class="c-text"><strong>{{ f.label }}@if (changed) { <i class="dot" aria-label="changed"></i> }</strong><small>{{ f.hint }}</small></span>
              <input class="hex" type="text" maxlength="7" [value]="value" (change)="setHex(f.key, $any($event.target))" [attr.aria-label]="f.label + ' hex value'" spellcheck="false" />
              <button type="button" mat-icon-button class="reset" (click)="resetColor(f.key)" [disabled]="!changed" [matTooltip]="'Reset ' + f.label.toLowerCase()" [attr.aria-label]="'Reset ' + f.label.toLowerCase()">
                <mat-icon>restart_alt</mat-icon>
              </button>
            </div>
          }
        </div>
        <div class="gradient">
          <span class="g-bar" [style.background]="'linear-gradient(90deg,' + (t.colors.gradientStart ?? base().gradientStart) + ',' + (t.colors.gradientEnd ?? base().gradientEnd) + ')'"></span>
          <button type="button" mat-stroked-button (click)="swapGradient()"><mat-icon>swap_horiz</mat-icon>Swap gradient</button>
        </div>
      </div>

      <div class="block">
        <span class="block-title">Chart colours
          <button type="button" mat-button class="inline" (click)="resetChart()" [disabled]="!t.chart.length"><mat-icon>restart_alt</mat-icon>Reset chart colours</button>
        </span>
        <div class="chart-row">
          @for (c of chartSlots(); track $index) {
            <label class="swatch" [attr.aria-label]="'Chart colour ' + ($index + 1)">
              <input type="color" [value]="c" (input)="setChart($index, $any($event.target).value)" />
              <span class="bar" [style.background]="c" [style.height.%]="40 + (($index * 37) % 60)"></span>
            </label>
          }
        </div>
      </div>

      <div class="row-fields">
        <div class="field grow">
          <span>Background animation</span>
          <div class="anims" role="radiogroup" aria-label="Background animation">
            @for (a of animations; track a.id) {
              <button type="button" role="radio" class="anim" [attr.aria-checked]="t.animation === a.id" [class.on]="t.animation === a.id" (click)="set('animation', a.id)" [attr.data-anim]="a.id">
                <strong>{{ a.name }}</strong><small>{{ a.description }}</small>
              </button>
            }
          </div>
        </div>
        <label class="field radius">
          <span>Corner radius <b>{{ t.radius }} px</b></span>
          <input type="range" min="4" max="24" step="1" [value]="t.radius" (input)="set('radius', +$any($event.target).value)" />
          <span class="radius-demo" [style.border-radius.px]="t.radius"></span>
        </label>
      </div>

      @if (warnings().length) {
        <div class="warn" role="status"><mat-icon>contrast</mat-icon><div>@for (w of warnings(); track w) { <p>{{ w }}</p> }</div></div>
      }

      <footer class="ed-actions">
        <button type="button" mat-button (click)="resetAll()"><mat-icon>restart_alt</mat-icon>Reset all</button>
        <span class="spacer"></span>
        <button type="button" mat-button (click)="cancel.emit()">Cancel</button>
        <button type="button" mat-stroked-button (click)="save.emit()" [disabled]="!valid()"><mat-icon>save</mat-icon>Save theme</button>
        <button type="button" mat-flat-button (click)="saveApply.emit()" [disabled]="!valid()"><mat-icon>check</mat-icon>Save &amp; apply</button>
      </footer>
    </section>`,
  styles: [`
    .editor { margin-top: 16px; padding: 18px; border-radius: 16px; border: 1px solid color-mix(in srgb, var(--rd-primary) 35%, var(--rd-border));
      background: linear-gradient(180deg, color-mix(in srgb, var(--rd-primary) 6%, var(--rd-surface)), var(--rd-surface)); box-shadow: var(--rd-glow);
      animation: open .35s cubic-bezier(.2, .7, .2, 1) both; }
    @keyframes open { from { opacity: 0; transform: translateY(-6px); } }
    .ed-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 12px;
      h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; mat-icon { color: var(--rd-primary); } } span { font-size: 12px; } }
    .row-fields { display: flex; gap: 14px; flex-wrap: wrap; align-items: flex-start; margin-bottom: 14px; }
    .field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; font-weight: 600; color: var(--rd-muted); min-width: 0;
      input[type="text"], select { height: 38px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--rd-border); background: var(--rd-surface-2); color: var(--rd-text); font: inherit; font-weight: 500; font-size: 13.5px; }
      input:focus-visible, select:focus-visible { outline: 2px solid var(--rd-primary); outline-offset: 1px; } }
    .name { flex: 1 1 220px; }
    .grow { flex: 1 1 420px; }
    .seg { display: inline-flex; padding: 3px; gap: 3px; border-radius: 10px; background: var(--rd-surface-2); border: 1px solid var(--rd-border);
      button { all: unset; display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: 8px; cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--rd-muted);
        mat-icon { font-size: 16px; width: 16px; height: 16px; } &.on { background: var(--rd-primary); color: var(--rd-on-primary); } &:focus-visible { outline: 2px solid var(--rd-primary); } } }
    .block { margin-bottom: 14px; }
    .block-title { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 600; margin-bottom: 8px; .muted { font-weight: 400; } .inline { margin-left: auto; } }
    .combos { display: flex; gap: 8px; flex-wrap: wrap; }
    .combo { all: unset; display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px 6px 6px; border-radius: 999px; cursor: pointer; font-size: 12.5px; font-weight: 600;
      border: 1px solid var(--rd-border); background: var(--rd-surface-2); transition: border-color .15s, transform .15s;
      &:hover { border-color: var(--rd-primary); transform: translateY(-1px); } &:focus-visible { outline: 2px solid var(--rd-primary); } }
    .combo-sw { display: inline-flex; border-radius: 999px; overflow: hidden; box-shadow: 0 0 0 1px var(--rd-border); i { width: 12px; height: 22px; } }
    .colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; }
    .color { display: grid; grid-template-columns: auto 1fr auto auto; align-items: center; gap: 8px; padding: 7px 6px 7px 8px; border-radius: 12px;
      border: 1px solid var(--rd-border); background: var(--rd-surface); &.changed { border-color: color-mix(in srgb, var(--rd-primary) 45%, var(--rd-border)); }
      input[type="color"] { width: 34px; height: 34px; padding: 0; border: 0; border-radius: 9px; background: none; cursor: pointer; }
      input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; } input[type="color"]::-webkit-color-swatch { border: 1px solid var(--rd-border); border-radius: 9px; }
      .hex { width: 78px; height: 30px; padding: 0 6px; border-radius: 8px; border: 1px solid var(--rd-border); background: var(--rd-surface-2); color: var(--rd-text); font: 12px ui-monospace, Consolas, monospace; } }
    .c-text { display: flex; flex-direction: column; min-width: 0; strong { display: flex; align-items: center; gap: 5px; font-size: 12.5px; } small { color: var(--rd-muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--rd-primary); display: inline-block; }
    .reset { width: 32px; height: 32px; padding: 4px; --mdc-icon-button-state-layer-size: 32px; mat-icon { font-size: 18px; width: 18px; height: 18px; } }
    .gradient { display: flex; align-items: center; gap: 10px; margin-top: 10px; .g-bar { flex: 1; height: 14px; border-radius: 999px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .08); } }
    .chart-row { display: flex; gap: 8px; align-items: flex-end; height: 74px; padding: 8px 10px; border-radius: 12px; border: 1px solid var(--rd-border); background: var(--rd-surface-2); }
    .swatch { position: relative; flex: 1; height: 100%; display: flex; align-items: flex-end; cursor: pointer;
      input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
      .bar { width: 100%; border-radius: 6px 6px 2px 2px; transition: transform .15s; } &:hover .bar { transform: scaleY(1.06); transform-origin: bottom; }
      &:focus-within .bar { outline: 2px solid var(--rd-primary); outline-offset: 2px; } }
    .anims { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
    .anim { all: unset; display: flex; flex-direction: column; gap: 2px; padding: 9px 11px; border-radius: 12px; cursor: pointer; border: 1px solid var(--rd-border); background: var(--rd-surface);
      strong { font-size: 12.5px; color: var(--rd-text); } small { font-size: 11px; color: var(--rd-muted); font-weight: 400; line-height: 1.35; }
      &.on { border-color: var(--rd-primary); box-shadow: 0 0 0 1px var(--rd-primary); background: var(--rd-primary-soft); } &:focus-visible { outline: 2px solid var(--rd-primary); } }
    .radius { flex: 0 1 200px; b { color: var(--rd-text); } input { accent-color: var(--rd-primary); } }
    .radius-demo { width: 100%; height: 34px; border: 2px solid var(--rd-primary); background: var(--rd-primary-soft); transition: border-radius .15s; }
    .warn { display: flex; gap: 10px; padding: 10px 12px; border-radius: 12px; background: var(--rd-warn-bg); color: var(--rd-warn); font-size: 12.5px; margin-bottom: 12px;
      p { margin: 0 0 2px; } mat-icon { flex: none; } }
    .ed-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--rd-border); padding-top: 12px; }
    @media (prefers-reduced-motion: reduce) { .editor { animation: none; } .combo, .swatch .bar { transition: none; } }
  `],
})
export class CustomThemeEditorComponent {
  /** The draft being edited. */
  readonly theme = model.required<CustomTheme>();
  /** The base theme's colours (for defaults and resets). */
  readonly base = input.required<Partial<Record<ThemeColorKey, string>> & { chart: string[] }>();
  readonly isNew = input(false);
  readonly save = output<void>();
  readonly saveApply = output<void>();
  readonly cancel = output<void>();

  readonly fields = COLOR_FIELDS;
  readonly palettes = THEME_PALETTES;
  readonly modes = THEME_MODES;
  readonly animations = BACKGROUND_ANIMATIONS;
  readonly combos = COLOR_PRESETS;

  readonly chartSlots = computed(() => Array.from({ length: CHART_SLOTS }, (_, i) => this.theme().chart[i] ?? this.base().chart[i] ?? '#888888'));
  readonly warnings = computed(() => contrastWarnings(this.theme(), this.base()));
  readonly valid = computed(() => this.theme().name.trim().length > 0);

  set<K extends keyof CustomTheme>(key: K, value: CustomTheme[K]): void {
    this.theme.update((t) => ({ ...t, [key]: value }));
  }

  setBase(base: ThemePalette): void {
    this.set('base', base);
  }

  setColor(key: ThemeColorKey, value: string): void {
    if (!isHex(value)) return;
    this.theme.update((t) => ({ ...t, colors: { ...t.colors, [key]: value.toLowerCase() } }));
  }

  setHex(key: ThemeColorKey, el: HTMLInputElement): void {
    const v = el.value.trim().startsWith('#') ? el.value.trim() : `#${el.value.trim()}`;
    if (isHex(v)) this.setColor(key, v);
    else el.value = this.theme().colors[key] ?? this.base()[key] ?? '';
  }

  resetColor(key: ThemeColorKey): void {
    this.theme.update((t) => { const colors = { ...t.colors }; delete colors[key]; return { ...t, colors }; });
  }

  swapGradient(): void {
    const t = this.theme();
    const start = t.colors.gradientStart ?? this.base().gradientStart;
    const end = t.colors.gradientEnd ?? this.base().gradientEnd;
    if (start && end) this.theme.update((x) => ({ ...x, colors: { ...x.colors, gradientStart: end, gradientEnd: start } }));
  }

  setChart(i: number, value: string): void {
    if (!isHex(value)) return;
    this.theme.update((t) => {
      const chart = Array.from({ length: CHART_SLOTS }, (_, j) => t.chart[j] ?? this.base().chart[j] ?? '#888888');
      chart[i] = value.toLowerCase();
      return { ...t, chart };
    });
  }

  resetChart(): void {
    this.set('chart', []);
  }

  resetAll(): void {
    this.theme.update((t) => ({ ...t, colors: {}, chart: [], animation: 'aurora', radius: 14 }));
  }

  useCombo(id: string): void {
    const c = COLOR_PRESETS.find((x) => x.id === id);
    if (!c) return;
    this.theme.update((t) => ({ ...t, base: c.base, appearance: c.appearance as ThemeMode, colors: { ...c.colors }, chart: [...c.chart], name: t.name || c.name }));
  }
}
