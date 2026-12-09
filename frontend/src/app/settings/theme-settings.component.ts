import { Component, ElementRef, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { NotifyService, errorMessage } from '../core/services';
import { CustomTheme, newThemeId } from '../core/theme-custom';
import {
  DEFAULT_THEME, THEME_MODES, THEME_PALETTES, ThemeMode, ThemePaletteOption, ThemeSelection, ThemeService, sameTheme, themeLabel,
} from '../core/theme.service';
import { AiBackdropComponent } from '../shared/ai-backdrop.component';
import { ConfirmDialogComponent } from '../shared/ui.components';
import { CustomThemeEditorComponent } from './custom-theme-editor.component';

/**
 * Theme studio: choose a theme and an appearance (light / dark / system), see them in the live previews, then Apply.
 * Choosing only changes the previews (each is drawn with the chosen theme's own CSS variables, scoped by
 * data-palette and color-scheme); Apply changes the whole application, including the sign-in page.
 */
@Component({
  selector: 'app-theme-settings',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, AiBackdropComponent, CustomThemeEditorComponent],
  template: `
    @let sel = pending();
    @let active = theme.active();
    <section class="studio" id="theme" aria-labelledby="theme-heading">
      <header class="hero" [attr.data-palette]="previewBase()" [style.color-scheme]="scheme()" [style]="previewVars()">
        <app-ai-backdrop variant="lite" [themeKey]="previewKey()" [animation]="previewAnim()" />
        <div class="hero-inner">
          <div class="hero-text">
            <span class="eyebrow"><mat-icon>auto_awesome</mat-icon>Theme studio</span>
            <h2 id="theme-heading">Theme</h2>
            <p>Choose a theme and an appearance. The previews update as you choose; <strong>Apply theme</strong> restyles the whole application, including the sign-in page. You can also design your own themes. Your themes are saved to your account.</p>
          </div>
          <span class="active-chip" data-testid="active-theme"><mat-icon>check_circle</mat-icon>Active: {{ theme.label() }}</span>
        </div>
      </header>

      <div class="body">
        <fieldset>
          <legend>Theme</legend>
          <div class="theme-grid">
            @for (p of palettes; track p.id) {
              @let on = sel.palette === p.id && !draft();
              <label class="tcard" [class.selected]="on" [class.locked]="!!draft()" [attr.data-palette-option]="p.id" [attr.data-palette]="p.id" [style.color-scheme]="cardScheme(p)">
                <input type="radio" name="theme-palette" [value]="p.id" [checked]="on" [disabled]="!!draft()" (change)="selectPalette(p)" [attr.aria-describedby]="'tdesc-' + p.id" />
                <span class="tc-visual" aria-hidden="true">
                  <app-ai-backdrop variant="lite" />
                  <span class="tc-app">
                    <span class="tc-side"><i class="lg"></i><i class="on"></i><i></i><i></i><i></i></span>
                    <span class="tc-main">
                      <span class="tc-top"><i></i></span>
                      <span class="tc-kpis"><i></i><i></i><i></i></span>
                      <span class="tc-chart">
                        @for (h of miniBars; track $index) { <i [style.height.%]="h" [style.background]="'var(--rd-chart-' + ($index + 1) + ')'"></i> }
                      </span>
                    </span>
                  </span>
                </span>
                <span class="tc-body">
                  <span class="tc-name">
                    <strong>{{ p.name }}</strong>
                    @if (p.preferredMode) {
                      <span class="by-design"><mat-icon>{{ p.preferredMode === 'dark' ? 'dark_mode' : 'light_mode' }}</mat-icon>{{ p.preferredMode === 'dark' ? 'Dark' : 'Light' }} by design</span>
                    }
                  </span>
                  <small [id]="'tdesc-' + p.id">{{ p.description }}</small>
                  <span class="tc-swatches" aria-hidden="true">
                    <i style="background: var(--rd-brand-1)"></i><i style="background: var(--rd-brand-2)"></i><i style="background: var(--rd-brand-3)"></i>
                    <i style="background: var(--rd-primary)"></i><i style="background: var(--rd-sidebar)"></i><i style="background: var(--rd-bg)"></i>
                  </span>
                </span>
                @if (active.palette === p.id) { <span class="tag">Active</span> }
                @if (on) { <span class="check" aria-hidden="true"><mat-icon>check</mat-icon></span> }
              </label>
            }
          </div>
        </fieldset>

        <fieldset data-testid="custom-themes">
          <legend>Your themes <span class="muted">· {{ theme.customThemes().length }} of {{ maxCustom }}</span></legend>
          <div class="theme-grid">
            @for (c of customCards(); track c.theme.id) {
              @let t = c.theme;
              @let on = sel.palette === 'custom' && sel.customId === t.id && !draft();
              <div class="tcard custom" [class.selected]="on" [class.locked]="!!draft()" [attr.data-custom-option]="t.id" [attr.data-palette]="t.base" [style.color-scheme]="c.scheme" [style]="c.vars">
                <label class="tc-hit">
                  <input type="radio" name="theme-palette" [value]="t.id" [checked]="on" [disabled]="!!draft()" (change)="selectCustom(t)" />
                  <span class="tc-visual" aria-hidden="true">
                    <app-ai-backdrop variant="lite" [themeKey]="c.key" [animation]="t.animation" />
                    <span class="tc-app">
                      <span class="tc-side"><i class="lg"></i><i class="on"></i><i></i><i></i><i></i></span>
                      <span class="tc-main">
                        <span class="tc-top"><i></i></span>
                        <span class="tc-kpis"><i></i><i></i><i></i></span>
                        <span class="tc-chart">
                          @for (h of miniBars; track $index) { <i [style.height.%]="h" [style.background]="'var(--rd-chart-' + ($index + 1) + ')'"></i> }
                        </span>
                      </span>
                    </span>
                  </span>
                  <span class="tc-body">
                    <span class="tc-name"><strong>{{ t.name }}</strong><span class="by-design"><mat-icon>palette</mat-icon>Custom</span></span>
                    <small>Based on {{ baseName(t.base) }} · {{ modeName(t.appearance) }}</small>
                    <span class="tc-swatches" aria-hidden="true">
                      <i style="background: var(--rd-brand-1)"></i><i style="background: var(--rd-brand-2)"></i><i style="background: var(--rd-brand-3)"></i>
                      <i style="background: var(--rd-primary)"></i><i style="background: var(--rd-sidebar)"></i><i style="background: var(--rd-bg)"></i>
                    </span>
                  </span>
                </label>
                <span class="tc-actions">
                  <button type="button" mat-icon-button (click)="edit(t)" [disabled]="!!draft()" matTooltip="Edit" [attr.aria-label]="'Edit ' + t.name"><mat-icon>edit</mat-icon></button>
                  <button type="button" mat-icon-button (click)="duplicate(t)" [disabled]="!!draft() || atLimit()" matTooltip="Duplicate" [attr.aria-label]="'Duplicate ' + t.name"><mat-icon>content_copy</mat-icon></button>
                  <button type="button" mat-icon-button (click)="remove(t)" [disabled]="!!draft()" matTooltip="Delete" [attr.aria-label]="'Delete ' + t.name"><mat-icon>delete</mat-icon></button>
                </span>
                @if (active.palette === 'custom' && active.customId === t.id) { <span class="tag">Active</span> }
                @if (on) { <span class="check" aria-hidden="true"><mat-icon>check</mat-icon></span> }
              </div>
            }
            <button type="button" class="create" (click)="create()" [disabled]="!!draft() || atLimit()" data-testid="create-theme">
              <span class="create-icon"><mat-icon>add</mat-icon></span>
              <strong>Create your own theme</strong>
              <small>{{ atLimit() ? 'You have reached the limit of ' + maxCustom + ' themes.' : 'Pick colours, a gradient, chart colours, background animation and corner radius.' }}</small>
            </button>
          </div>
          @if (draft(); as d) {
            <div #editorAnchor>
              <app-custom-theme-editor [theme]="d" (themeChange)="draft.set($event)" [base]="editorBase()" [isNew]="draftIsNew()"
                (save)="saveDraft(false)" (saveApply)="saveDraft(true)" (cancel)="cancelEdit()" />
            </div>
          }
        </fieldset>

        <fieldset>
          <legend>Appearance</legend>
          <div class="modes">
            @for (m of modes; track m.id) {
              <label class="mode" [class.selected]="sel.mode === m.id" [attr.data-mode]="m.id">
                <input type="radio" name="theme-mode" [value]="m.id" [checked]="sel.mode === m.id" (change)="selectMode(m.id)" />
                <span class="m-icon"><mat-icon>{{ m.icon }}</mat-icon></span>
                <span class="m-text">
                  <strong>{{ m.name }}</strong>
                  <small>{{ m.description }}@if (m.id === 'system') { Currently {{ theme.systemDark() ? 'dark' : 'light' }}. }</small>
                </span>
                @if (active.mode === m.id) { <span class="tag">Active</span> }
              </label>
            }
          </div>
        </fieldset>

        <div class="preview-head">
          <strong><mat-icon>visibility</mat-icon>Live preview</strong>
          <span class="muted">{{ previewLabel() }}{{ draft() ? ' — unsaved changes' : isActive() ? ' — active' : ' — not applied yet' }}</span>
        </div>
        <div class="previews" data-testid="theme-preview" [attr.data-palette]="previewBase()" [style.color-scheme]="scheme()" [style]="previewVars()"
          role="img" [attr.aria-label]="'Preview of the sign-in page and dashboard in the ' + previewLabel() + ' theme'">
          <figure class="pv">
            <figcaption><mat-icon>login</mat-icon>Sign-in page</figcaption>
            <div class="frame login-frame">
              <app-ai-backdrop [themeKey]="previewKey()" [animation]="previewAnim()" />
              <div class="lg-brand"><i class="lg-logo"></i><span><b>Insight Reports</b><small>AI Insurance Intelligence</small></span></div>
              <div class="lg-card">
                <b>Welcome Back</b>
                <small>Sign in to your AI-powered platform.</small>
                <span class="lg-field">demo.admin</span>
                <span class="lg-field">••••••••••</span>
                <span class="lg-btn">Sign in<mat-icon>arrow_forward</mat-icon></span>
              </div>
            </div>
          </figure>
          <figure class="pv">
            <figcaption><mat-icon>dashboard</mat-icon>Dashboard</figcaption>
            <div class="frame app">
              <div class="pv-side">
                <span class="pv-logo"></span>
                <span class="pv-nav on"></span><span class="pv-nav"></span><span class="pv-nav"></span><span class="pv-nav"></span><span class="pv-nav"></span>
              </div>
              <div class="pv-main">
                <div class="pv-top"><span class="pv-search"><mat-icon>auto_awesome</mat-icon>Ask about your data…</span><span class="pv-avatar">DA</span></div>
                <div class="pv-kpis">
                  <div class="pv-card"><small>Active accounts</small><b>368</b><span class="chip good">On track</span></div>
                  <div class="pv-card"><small>Default records</small><b>141</b><span class="chip bad">Attention</span></div>
                  <div class="pv-card"><small>Compliance rate</small><b>79.6%</b><span class="chip warn">Watch</span></div>
                </div>
                <div class="pv-row">
                  <div class="pv-card pv-chart">
                    <small>Records by business unit</small>
                    <div class="bars">
                      @for (h of bars; track $index) { <i [style.height.%]="h" [style.background]="'var(--rd-chart-' + ($index + 1) + ')'"></i> }
                    </div>
                  </div>
                  <div class="pv-card pv-donut">
                    <small>Vendor compliance</small>
                    <span class="donut"><b>80%</b></span>
                  </div>
                  <div class="pv-card pv-table">
                    <div class="tr th"><span>Vendor</span><span>Status</span></div>
                    <div class="tr"><span>Whitfield Property</span><span class="chip good">Compliant</span></div>
                    <div class="tr"><span>Northgate Builders</span><span class="chip bad">Non-compliant</span></div>
                    <div class="tr"><span>Harbor Services</span><span class="chip info">Pending</span></div>
                  </div>
                </div>
                <div class="pv-actions"><span class="pv-btn">Apply filter</span><span class="pv-btn ghost">Export</span><span class="pv-input">Construction Services</span></div>
              </div>
            </div>
          </figure>
        </div>

        <div class="actions">
          @if (!isActive() || draft()) { <span class="muted hint"><mat-icon>visibility</mat-icon>Preview only. Click Apply theme to use it everywhere.</span> }
          <span class="spacer"></span>
          <button mat-stroked-button type="button" (click)="resetToDefault()" [disabled]="theme.isDefault() && isDefault() && !draft()">
            <mat-icon>restart_alt</mat-icon>Reset to default
          </button>
          <button mat-flat-button type="button" class="apply" (click)="apply()" [disabled]="(isActive() && !draft()) || theme.saving() || (!!draft() && !draft()!.name.trim())"><mat-icon>check</mat-icon>Apply theme</button>
        </div>
      </div>
    </section>`,
  styles: [`
    :host { display: block; margin-bottom: 16px; }
    .studio { border-radius: 18px; overflow: hidden; background: var(--rd-surface); border: 1px solid var(--rd-border); box-shadow: var(--rd-shadow); }

    /* ---------- hero ---------- */
    .hero { position: relative; isolation: isolate; color: var(--rd-bd-text); background: var(--rd-bd-1); }
    .hero-inner { position: relative; z-index: 1; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; padding: 22px 24px 20px; }
    .eyebrow { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
      padding: 3px 10px; border-radius: 999px; background: var(--rd-bd-glass); border: 1px solid var(--rd-bd-glass-border); backdrop-filter: blur(8px);
      mat-icon { font-size: 15px; width: 15px; height: 15px; } }
    h2 { margin: 10px 0 4px; font-size: 22px; letter-spacing: -.02em; }
    .hero p { margin: 0; max-width: 640px; color: var(--rd-bd-muted); font-size: 13px; line-height: 1.5; strong { color: var(--rd-bd-text); } }
    .active-chip { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
      background: var(--rd-bd-glass); border: 1px solid var(--rd-bd-glass-border); backdrop-filter: blur(10px); color: var(--rd-bd-text);
      mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--rd-bd-good); } }

    .body { padding: 6px 24px 22px; }
    fieldset { border: 0; margin: 0; padding: 14px 0 4px; min-width: 0; }
    legend { font-weight: 600; font-size: 13.5px; padding: 0; margin-bottom: 10px; }
    input[type="radio"] { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }

    /* ---------- theme cards ---------- */
    .theme-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 16px; }
    .tcard {
      position: relative; display: flex; flex-direction: column; border-radius: 16px; cursor: pointer; isolation: isolate;
      background: var(--rd-surface); color: var(--rd-text); border: 1px solid var(--rd-border); box-shadow: var(--rd-shadow);
      transition: transform .3s cubic-bezier(.2, .7, .2, 1), box-shadow .3s ease, border-color .3s ease;
      &:hover { transform: translateY(-4px); box-shadow: var(--rd-shadow-lg), var(--rd-glow); }
      &:focus-within { outline: 2px solid var(--rd-primary); outline-offset: 3px; }
      &.selected { border-color: transparent; box-shadow: var(--rd-shadow-lg), 0 0 40px -6px color-mix(in srgb, var(--rd-brand-1) 60%, transparent); }
      /* Glowing, slowly rotating gradient border on the selected card. */
      &.selected::before {
        content: ''; position: absolute; inset: -2px; border-radius: 18px; padding: 2px; z-index: 3; pointer-events: none;
        background: conic-gradient(from var(--rd-angle), var(--rd-brand-1), var(--rd-brand-2), var(--rd-brand-3), var(--rd-brand-1));
        -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
        animation: border-spin 5s linear infinite;
      }
    }
    @keyframes border-spin { to { --rd-angle: 360deg; } }
    .tc-visual { position: relative; display: block; height: 150px; border-radius: 15px 15px 0 0; overflow: hidden; isolation: isolate; }
    /* Floating mini dashboard drawn with the theme's own colours. */
    .tc-app { position: absolute; z-index: 1; left: 18px; right: 18px; top: 20px; bottom: -6px; display: flex; overflow: hidden; border-radius: 10px;
      border: 1px solid var(--rd-bd-glass-border); box-shadow: 0 16px 40px -12px var(--rd-bd-shadow); transition: transform .35s cubic-bezier(.2, .7, .2, 1); }
    .tcard:hover .tc-app, .tcard.selected .tc-app { transform: translateY(-5px); }
    .tc-side { width: 22%; display: flex; flex-direction: column; gap: 5px; padding: 8px 6px; background: var(--rd-sidebar-bg);
      i { height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--rd-sidebar-text) 30%, transparent); }
      i.lg { width: 14px; height: 14px; border-radius: 4px; background: var(--rd-brand-gradient); margin-bottom: 3px; }
      i.on { background: color-mix(in srgb, var(--rd-brand-1) 65%, transparent); } }
    .tc-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; padding: 0 7px 7px; background: var(--rd-app-bg); }
    .tc-top { height: 14px; margin: 0 -7px; padding: 0 7px; display: flex; align-items: center; background: var(--rd-surface); border-bottom: 1px solid var(--rd-border);
      i { width: 45%; height: 5px; border-radius: 3px; background: var(--rd-surface-2); box-shadow: inset 0 0 0 1px var(--rd-border); } }
    .tc-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px;
      i { position: relative; height: 22px; border-radius: 5px; background: var(--rd-surface); border: 1px solid var(--rd-border); }
      i::before { content: ''; position: absolute; left: 5px; top: 5px; width: 50%; height: 4px; border-radius: 2px; background: var(--rd-text); opacity: .7; }
      i::after { content: ''; position: absolute; left: 5px; bottom: 4px; width: 32%; height: 3px; border-radius: 2px; background: var(--rd-primary); } }
    .tc-chart { flex: 1; display: flex; align-items: flex-end; gap: 3px; padding: 5px; border-radius: 5px; background: var(--rd-surface); border: 1px solid var(--rd-border);
      i { flex: 1; border-radius: 2px 2px 0 0; transform-origin: bottom; transition: transform .4s ease; } }
    .tcard:hover .tc-chart i:nth-child(odd) { transform: scaleY(.82); }
    .tc-body { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px 14px; }
    .tc-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; strong { font-size: 14px; } }
    .by-design { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 600; padding: 1px 8px 1px 6px; border-radius: 999px;
      background: var(--rd-primary-soft); color: var(--rd-primary); mat-icon { font-size: 13px; width: 13px; height: 13px; } }
    .tc-body small { color: var(--rd-muted); font-size: 12px; line-height: 1.4; }
    .tc-swatches { display: flex; gap: 6px; margin-top: 6px;
      i { width: 16px; height: 16px; border-radius: 50%; box-shadow: 0 0 0 2px var(--rd-surface), 0 0 0 3px var(--rd-border); } }
    .tag { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; padding: 2px 8px; border-radius: 999px;
      background: var(--rd-primary); color: var(--rd-on-primary); }
    .tcard .tag { position: absolute; z-index: 4; left: 12px; top: 12px; box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--rd-primary) 70%, transparent); }
    .check { position: absolute; z-index: 4; right: 12px; top: 12px; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; color: #fff;
      background: var(--rd-brand-gradient); box-shadow: 0 0 0 2px rgba(255, 255, 255, .7), 0 6px 18px -4px color-mix(in srgb, var(--rd-brand-1) 80%, transparent);
      animation: pop .35s cubic-bezier(.2, .9, .3, 1.4) both; mat-icon { font-size: 17px; width: 17px; height: 17px; } }
    @keyframes pop { from { transform: scale(.4); opacity: 0; } to { transform: none; opacity: 1; } }

    /* ---------- appearance ---------- */
    .modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .mode { position: relative; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px; cursor: pointer;
      background: var(--rd-surface-2); border: 1px solid var(--rd-border); transition: border-color .2s, box-shadow .2s, background .2s;
      &:hover { border-color: color-mix(in srgb, var(--rd-primary) 45%, var(--rd-border)); }
      &.selected { border-color: var(--rd-primary); background: var(--rd-primary-soft); box-shadow: 0 0 0 1px var(--rd-primary), 0 8px 24px -12px color-mix(in srgb, var(--rd-primary) 60%, transparent); }
      &:focus-within { outline: 2px solid var(--rd-primary); outline-offset: 2px; }
      .tag { margin-left: auto; flex: none; } }
    .m-icon { width: 36px; height: 36px; flex: none; border-radius: 10px; display: grid; place-items: center; color: #fff; background: var(--rd-brand-gradient); }
    .m-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; strong { font-size: 13px; } small { color: var(--rd-muted); font-size: 11.5px; line-height: 1.35; } }

    /* ---------- live preview ---------- */
    .preview-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 18px 0 10px; font-size: 13.5px;
      strong { display: inline-flex; align-items: center; gap: 6px; mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--rd-primary); } } span { font-size: 12px; } }
    .previews { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); gap: 16px; padding: 16px; border-radius: 16px;
      background: var(--rd-app-bg); border: 1px solid var(--rd-border); color: var(--rd-text); font-size: 11px; transition: background .3s; }
    .pv { margin: 0; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    figcaption { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--rd-muted); mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .frame { position: relative; height: 290px; border-radius: 12px; overflow: hidden; isolation: isolate; border: 1px solid var(--rd-border); box-shadow: var(--rd-shadow-lg); }

    .login-frame { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
    .lg-brand { position: absolute; z-index: 1; top: 12px; left: 14px; display: flex; align-items: center; gap: 8px; color: var(--rd-bd-text);
      span { display: flex; flex-direction: column; line-height: 1.2; } b { font-size: 11.5px; } small { font-size: 9.5px; color: var(--rd-bd-muted); } }
    .lg-logo { width: 24px; height: 24px; border-radius: 7px; background: var(--rd-brand-gradient); box-shadow: 0 4px 14px color-mix(in srgb, var(--rd-brand-1) 45%, transparent); }
    .lg-card { position: relative; z-index: 1; width: 68%; max-width: 240px; margin-top: 22px; display: flex; flex-direction: column; gap: 7px; padding: 16px 14px 14px; border-radius: 14px;
      background: color-mix(in srgb, var(--rd-surface) 94%, transparent); backdrop-filter: blur(16px); color: var(--rd-text);
      border: 1px solid color-mix(in srgb, var(--rd-border) 70%, transparent);
      box-shadow: 0 20px 50px -10px var(--rd-bd-shadow), 0 0 44px -10px color-mix(in srgb, var(--rd-brand-1) 50%, transparent);
      b { font-size: 15px; letter-spacing: -.01em; } small { color: var(--rd-muted); font-size: 10px; margin-bottom: 2px; } }
    .lg-card::before { content: ''; position: absolute; inset: -1px; border-radius: inherit; padding: 1px; pointer-events: none;
      background: linear-gradient(140deg, color-mix(in srgb, var(--rd-brand-1) 80%, transparent), transparent 35%, transparent 65%, color-mix(in srgb, var(--rd-brand-2) 80%, transparent));
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
    .lg-field { height: 26px; display: flex; align-items: center; padding: 0 9px; border-radius: 7px; border: 1px solid var(--rd-border); font-size: 10.5px; color: var(--rd-text); }
    .lg-btn { height: 28px; margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 4px; border-radius: 8px; color: #fff; font-weight: 600; font-size: 11px;
      background: linear-gradient(135deg, color-mix(in srgb, var(--rd-brand-1) 88%, black), color-mix(in srgb, var(--rd-brand-1) 72%, black) 50%, color-mix(in srgb, var(--rd-brand-2) 62%, black));
      box-shadow: 0 8px 18px -6px color-mix(in srgb, var(--rd-brand-1) 60%, transparent); mat-icon { font-size: 14px; width: 14px; height: 14px; } }

    .app { display: flex; background: var(--rd-app-bg); color: var(--rd-text); }
    .pv-side { width: 58px; flex: none; background: var(--rd-sidebar-bg); display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 0; }
    .pv-logo { width: 26px; height: 26px; border-radius: 8px; margin-bottom: 6px; background: var(--rd-brand-gradient); }
    .pv-nav { width: 38px; height: 8px; border-radius: 4px; background: color-mix(in srgb, var(--rd-sidebar-text) 24%, transparent);
      &.on { background: color-mix(in srgb, var(--rd-brand-1) 60%, transparent); box-shadow: inset 3px 0 0 var(--rd-sidebar-accent); } }
    .pv-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 0 10px 10px; }
    .pv-top { display: flex; align-items: center; gap: 8px; height: 36px; margin: 0 -10px; padding: 0 10px; background: color-mix(in srgb, var(--rd-surface) 88%, transparent); border-bottom: 1px solid var(--rd-border); }
    .pv-search { flex: 1; max-width: 240px; display: flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 8px; background: var(--rd-surface-2); border: 1px solid var(--rd-border); color: var(--rd-muted);
      mat-icon { font-size: 13px; width: 13px; height: 13px; color: var(--rd-primary); } }
    .pv-avatar { margin-left: auto; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 9px; font-weight: 700; color: white; background: var(--rd-brand-gradient); }
    .pv-card { background: var(--rd-surface); border: 1px solid var(--rd-border); border-radius: 9px; padding: 7px 9px; min-width: 0; box-shadow: var(--rd-shadow);
      small { display: block; color: var(--rd-muted); font-size: 10px; } b { display: block; font-size: 16px; margin: 1px 0 3px; } }
    .pv-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; .chip { font-size: 9.5px; padding: 0 7px; line-height: 16px; } }
    .pv-row { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.1fr .8fr 1.4fr; gap: 8px; }
    .pv-chart { display: flex; flex-direction: column; }
    .bars { flex: 1; display: flex; align-items: flex-end; gap: 5px; padding-top: 6px; border-bottom: 1px solid var(--rd-border); i { flex: 1; border-radius: 3px 3px 0 0; } }
    .pv-donut { display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .donut { flex: 1; aspect-ratio: 1; max-height: 70px; border-radius: 50%; display: grid; place-items: center;
      background: radial-gradient(closest-side, var(--rd-surface) 64%, transparent 65%), conic-gradient(var(--rd-chart-good) 0 80%, var(--rd-chart-bad) 80% 100%);
      b { font-size: 12px; margin: 0; } }
    .pv-table { padding: 0; overflow: hidden; }
    .tr { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 3px 8px; border-bottom: 1px solid var(--rd-border);
      &.th { background: var(--rd-surface-2); color: var(--rd-muted); font-weight: 600; }
      &:last-child { border-bottom: 0; }
      .chip { font-size: 9px; padding: 0 6px; line-height: 15px; } span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } }
    .pv-actions { display: flex; gap: 6px; align-items: center; }
    .pv-btn { padding: 4px 10px; border-radius: 7px; background: var(--rd-primary); color: var(--rd-on-primary); font-weight: 600;
      &.ghost { background: transparent; color: var(--rd-primary); box-shadow: inset 0 0 0 1px var(--rd-border); } }
    .pv-input { padding: 4px 10px; border-radius: 7px; border: 1px solid var(--rd-border); background: var(--rd-surface); color: var(--rd-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }

    .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
    .hint { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; mat-icon { font-size: 18px; width: 18px; height: 18px; } }
    .apply:not([disabled]) { box-shadow: var(--rd-glow); }

    .tcard.locked { opacity: .55; cursor: default; pointer-events: none; }
    .tcard.custom { cursor: default; }
    .tc-hit { display: flex; flex-direction: column; cursor: pointer; flex: 1; }
    .tc-actions { display: flex; justify-content: flex-end; gap: 2px; padding: 0 8px 8px; margin-top: -6px;
      button { --mdc-icon-button-state-layer-size: 34px; width: 34px; height: 34px; padding: 5px; color: var(--rd-muted); mat-icon { font-size: 19px; width: 19px; height: 19px; } } }
    .tcard.custom .tc-actions { pointer-events: auto; }
    .create { all: unset; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 230px; padding: 20px; text-align: center;
      border-radius: 16px; cursor: pointer; border: 2px dashed color-mix(in srgb, var(--rd-primary) 40%, var(--rd-border)); background: color-mix(in srgb, var(--rd-primary) 4%, var(--rd-surface));
      transition: border-color .2s, transform .2s, box-shadow .2s;
      strong { font-size: 14px; } small { color: var(--rd-muted); font-size: 12px; max-width: 220px; line-height: 1.4; }
      &:hover:not([disabled]) { border-color: var(--rd-primary); transform: translateY(-3px); box-shadow: var(--rd-glow); }
      &:focus-visible { outline: 2px solid var(--rd-primary); outline-offset: 3px; }
      &[disabled] { opacity: .55; cursor: default; } }
    .create-icon { width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; color: #fff; background: var(--rd-brand-gradient); box-shadow: var(--rd-glow); }
    legend .muted { font-weight: 400; }
    @media (max-width: 1100px) { .previews { grid-template-columns: 1fr; } }
    @media (max-width: 760px) { .modes { grid-template-columns: 1fr; } .pv-row { grid-template-columns: 1fr 1fr; } .pv-table { display: none; } }
    @media (max-width: 560px) {
      .hero-inner, .body { padding-left: 16px; padding-right: 16px; }
      .theme-grid { grid-template-columns: 1fr; }
      .pv-side { width: 40px; } .pv-nav { width: 24px; } .pv-row { grid-template-columns: 1fr; } .pv-donut { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .tcard, .tc-app, .tc-chart i, .create { transition: none; }
      .tcard:hover, .tcard:hover .tc-app, .tcard.selected .tc-app, .tcard:hover .tc-chart i { transform: none; }
      .tcard.selected::before, .check { animation: none; }
    }
  `],
})
export class ThemeSettingsComponent {
  readonly theme = inject(ThemeService);
  private readonly notify = inject(NotifyService);
  readonly modes = THEME_MODES;
  readonly palettes = THEME_PALETTES;
  readonly bars = [62, 88, 45, 74, 55, 92];
  readonly miniBars = [55, 80, 40, 92, 64, 72, 48];

  /** The theme being previewed. Follows the active theme until the user picks something else (and again after Apply). */
  readonly pending = linkedSignal<ThemeSelection>(() => this.theme.active());
  /** The appearance the user chose themselves, restored when they move from a "by design" theme to another one. */
  private readonly chosenMode = linkedSignal<ThemeMode>(() => this.theme.active().mode);
  readonly isActive = computed(() => sameTheme(this.pending(), this.theme.active()));
  readonly isDefault = computed(() => sameTheme(this.pending(), DEFAULT_THEME));
  /** Colour scheme of the previews (System default shows what the OS prefers right now). */
  readonly scheme = computed(() => (this.theme.resolvesDark(this.pending().mode) ? 'dark' : 'light'));

  label = themeLabel;
  readonly maxCustom = 20;
  private readonly dialog = inject(MatDialog);
  private readonly editorAnchor = viewChild<ElementRef<HTMLElement>>('editorAnchor');

  /** The custom theme being created or edited (unsaved). While set, the previews show it. */
  readonly draft = signal<CustomTheme | null>(null);
  readonly draftIsNew = signal(false);
  readonly atLimit = computed(() => this.theme.customThemes().length >= this.maxCustom);

  /** The custom theme shown in the previews: the draft, or the selected saved custom theme. */
  readonly previewCustom = computed<CustomTheme | null>(() => {
    const d = this.draft();
    if (d) return d;
    const p = this.pending();
    return p.palette === 'custom' ? this.theme.customThemes().find((t) => t.id === p.customId) ?? null : null;
  });
  readonly previewBase = computed(() => this.previewCustom()?.base ?? (this.pending().palette === 'custom' ? 'aurora' : this.pending().palette));
  readonly previewVars = computed<Record<string, string>>(() => {
    const c = this.previewCustom();
    return c ? this.theme.varsFor(c, this.scheme() === 'dark') : {};
  });
  readonly previewAnim = computed(() => this.previewCustom()?.animation ?? 'aurora');
  readonly previewKey = computed(() => this.previewBase() + this.scheme() + JSON.stringify(this.previewVars()) + this.previewAnim());
  readonly previewLabel = computed(() => {
    const d = this.draft();
    return d ? `${d.name.trim() || 'New theme'} · ${this.modeName(d.appearance)}` : themeLabel(this.pending(), this.theme.customThemes());
  });
  /** Base colours for the editor (defaults and per-colour reset). */
  readonly editorBase = computed(() => {
    const d = this.draft();
    return d ? this.theme.baseColors(d.base, this.scheme() === 'dark') : { chart: [] };
  });
  readonly customCards = computed(() => this.theme.customThemes().map((t) => {
    const dark = this.theme.resolvesDark(t.appearance);
    const vars = this.theme.varsFor(t, dark);
    return { theme: t, vars, scheme: dark ? 'dark' : 'light', key: t.id + JSON.stringify(vars) };
  }));

  baseName(id: string): string { return THEME_PALETTES.find((p) => p.id === id)?.name ?? id; }
  modeName(id: string): string { return THEME_MODES.find((m) => m.id === id)?.name ?? id; }

  /** Each card shows its theme as it would look when chosen. */
  cardScheme(p: ThemePaletteOption): 'light' | 'dark' {
    return p.id === this.pending().palette ? this.scheme() : (p.preferredMode ?? this.scheme());
  }

  selectMode(mode: ThemeMode): void {
    this.chosenMode.set(mode);
    this.pending.update((t) => ({ ...t, mode }));
    this.draft.update((d) => (d ? { ...d, appearance: mode } : d));
  }

  selectCustom(t: CustomTheme): void {
    this.pending.set({ palette: 'custom', customId: t.id, mode: t.appearance });
  }

  create(): void {
    const p = this.pending();
    const base = p.palette === 'custom' ? (this.theme.customThemes().find((t) => t.id === p.customId)?.base ?? 'aurora') : p.palette;
    this.draftIsNew.set(true);
    this.draft.set({ id: newThemeId('theme'), name: '', base, appearance: p.mode, colors: {}, chart: [], animation: 'aurora', radius: 14 });
    this.scrollToEditor();
  }

  edit(t: CustomTheme): void {
    this.draftIsNew.set(false);
    this.draft.set(structuredClone(t));
    this.pending.set({ palette: 'custom', customId: t.id, mode: t.appearance });
    this.scrollToEditor();
  }

  async duplicate(t: CustomTheme): Promise<void> {
    const name = `${t.name} copy`.slice(0, 40);
    const copy: CustomTheme = { ...structuredClone(t), id: newThemeId(name), name, updatedAt: null };
    try {
      await this.theme.saveCustom(copy);
      this.notify.success(`Theme duplicated as "${name}".`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    }
  }

  async remove(t: CustomTheme): Promise<void> {
    const ok = await firstValueFrom(this.dialog.open(ConfirmDialogComponent, {
      data: { title: 'Delete theme?', message: `"${t.name}" will be deleted. This cannot be undone.`, confirm: 'Delete', danger: true },
    }).afterClosed());
    if (!ok) return;
    const wasPending = this.pending().palette === 'custom' && this.pending().customId === t.id;
    try {
      await this.theme.deleteCustom(t.id);
      if (wasPending) this.pending.set(this.theme.active());
      this.notify.success(`Theme "${t.name}" deleted.`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    }
  }

  cancelEdit(): void {
    this.draft.set(null);
  }

  /** Saves the draft; optionally applies it right away. */
  async saveDraft(apply: boolean): Promise<void> {
    const d = this.draft();
    if (!d || !d.name.trim()) return;
    const theme: CustomTheme = { ...d, name: d.name.trim() };
    const selection: ThemeSelection = { palette: 'custom', customId: theme.id, mode: theme.appearance };
    try {
      await this.theme.saveCustom(theme);
      this.draft.set(null);
      this.pending.set(selection);
      if (apply) await this.theme.apply(selection);
      this.notify.success(apply ? `Theme "${theme.name}" saved and applied.` : `Theme "${theme.name}" saved.`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    }
  }

  private scrollToEditor(): void {
    setTimeout(() => this.editorAnchor()?.nativeElement.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50);
  }

  /** Themes designed for one appearance switch to it; the appearance can still be changed afterwards. */
  selectPalette(p: ThemePaletteOption): void {
    this.pending.set({ palette: p.id, mode: p.preferredMode ?? this.chosenMode() });
  }

  async apply(): Promise<void> {
    if (this.draft()) return this.saveDraft(true);
    const t = this.pending();
    try {
      await this.theme.apply(t);
      this.notify.success(`Theme applied: ${themeLabel(t, this.theme.customThemes())}.`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    }
  }

  async resetToDefault(): Promise<void> {
    this.draft.set(null);
    this.pending.set(DEFAULT_THEME);
    try {
      await this.theme.reset();
      this.notify.success(`Theme reset to the default (${themeLabel(DEFAULT_THEME)}).`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    }
  }
}
