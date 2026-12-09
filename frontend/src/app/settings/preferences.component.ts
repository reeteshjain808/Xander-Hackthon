import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import { formatDate } from '../core/format';
import { DateFormat, PreferencesService } from '../core/preferences.service';
import { NotifyService } from '../core/services';
import { ThemeService } from '../core/theme.service';

@Component({
  selector: 'app-preferences',
  imports: [FormsModule, RouterLink, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatSelectModule, MatSlideToggleModule, MatIconModule],
  template: `
    @let p = prefs.prefs();
    <div class="page narrow">
      <div class="page-header">
        <div><h1>User Preferences</h1><p>Personal display settings, stored in this browser. Column layouts are saved to your profile on the server.</p></div>
        <div class="actions"><button mat-stroked-button (click)="reset()"><mat-icon>restart_alt</mat-icon>Restore defaults</button></div>
      </div>

      <section class="card card-pad">
        <h2>Appearance</h2>
        <div class="pref">
          <div><strong>Theme</strong><span class="muted">Current theme: {{ themeName() }}. Mode and colour theme are chosen, previewed and applied in Settings.</span></div>
          <a mat-stroked-button routerLink="/settings"><mat-icon>palette</mat-icon>Theme settings</a>
        </div>
        <div class="pref">
          <div><strong>Density</strong><span class="muted">Compact rows show more data on screen.</span></div>
          <mat-button-toggle-group [value]="p.density" (change)="prefs.update({ density: $event.value })" aria-label="Density">
            <mat-button-toggle value="comfortable">Comfortable</mat-button-toggle>
            <mat-button-toggle value="compact">Compact</mat-button-toggle>
          </mat-button-toggle-group>
        </div>
      </section>

      <section class="card card-pad">
        <h2>Reports</h2>
        <div class="pref">
          <div><strong>Default page size</strong><span class="muted">Rows per page when a report opens.</span></div>
          <mat-form-field appearance="outline" class="dense ctl">
            <mat-select [value]="p.defaultPageSize" (selectionChange)="prefs.update({ defaultPageSize: $event.value })">
              @for (n of [10, 25, 50, 100]; track n) { <mat-option [value]="n">{{ n }} rows</mat-option> }
            </mat-select>
          </mat-form-field>
        </div>
        <div class="pref">
          <div><strong>Date format</strong><span class="muted">Used in grids. Exports use a standard format.</span></div>
          <mat-form-field appearance="outline" class="dense ctl">
            <mat-select [value]="p.dateFormat" (selectionChange)="prefs.update({ dateFormat: $event.value })">
              @for (f of formats; track f) { <mat-option [value]="f">{{ f }} ({{ sample(f) }})</mat-option> }
            </mat-select>
          </mat-form-field>
        </div>
        <div class="pref">
          <div><strong>Generate insights automatically</strong><span class="muted">Refresh AI insights whenever filters change.</span></div>
          <mat-slide-toggle [checked]="p.autoInsights" (change)="prefs.update({ autoInsights: $event.checked })" aria-label="Generate insights automatically" />
        </div>
        <div class="pref">
          <div><strong>Chart settings</strong><span class="muted">Choose which charts appear on the dashboard, or add a custom chart.</span></div>
          <a mat-stroked-button routerLink="/chart-settings"><mat-icon>insert_chart</mat-icon>Chart settings</a>
        </div>
        <div class="pref">
          <div><strong>Show AI recommendations</strong><span class="muted">Data-driven suggestions on the dashboard.</span></div>
          <mat-slide-toggle [checked]="p.showRecommendations" (change)="prefs.update({ showRecommendations: $event.checked })" aria-label="Show AI recommendations" />
        </div>
      </section>

      <section class="card card-pad">
        <h2>Voice</h2>
        <div class="pref">
          <div><strong>Recognition language</strong><span class="muted">Language used by browser speech recognition.</span></div>
          <mat-form-field appearance="outline" class="dense ctl">
            <mat-select [value]="p.voiceLanguage" (selectionChange)="prefs.update({ voiceLanguage: $event.value })">
              <mat-option value="en-US">English (US)</mat-option>
              <mat-option value="en-GB">English (UK)</mat-option>
              <mat-option value="en-IN">English (India)</mat-option>
              <mat-option value="en-AU">English (Australia)</mat-option>
            </mat-select>
          </mat-form-field>
        </div>
      </section>
    </div>`,
  styles: [`
    .narrow { max-width: 900px; }
    section { margin-bottom: 16px; }
    h2 { font-size: 15px; margin: 0 0 6px; }
    .pref { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 0; border-top: 1px solid var(--rd-border); flex-wrap: wrap;
      > div { display: flex; flex-direction: column; gap: 2px; } span { font-size: 12.5px; } }
    .pref:first-of-type { border-top: 0; }
    .ctl { width: 240px; }
    mat-button-toggle mat-icon { font-size: 18px; width: 18px; height: 18px; vertical-align: -4px; }
  `],
})
export class PreferencesComponent {
  readonly prefs = inject(PreferencesService);
  private readonly theme = inject(ThemeService);
  themeName() { return this.theme.label(); }
  private readonly notify = inject(NotifyService);
  readonly formats: DateFormat[] = ['MM/dd/yyyy', 'yyyy-MM-dd', 'dd MMM yyyy'];
  sample(f: DateFormat) { return formatDate(new Date().toISOString().slice(0, 10), f); }
  reset() { this.prefs.reset(); this.notify.success('Preferences restored to defaults.'); }
}
