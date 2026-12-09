import { VERSION as NG_VERSION, Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { AiStatusService, NotifyService, errorMessage } from '../core/services';
import { SpeechService } from '../core/speech.service';
import { ConfirmDialogComponent, ModeBadgeComponent } from '../shared/ui.components';
import { ThemeSettingsComponent } from './theme-settings.component';

@Component({
  selector: 'app-settings',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, ModeBadgeComponent, ThemeSettingsComponent],
  template: `
    <div class="page narrow">
      <div class="page-header"><div><h1>Settings</h1><p>Theme, AI provider status, system health and demo data.</p></div></div>

      <app-theme-settings />

      <section class="card card-pad">
        <h2><mat-icon>auto_awesome</mat-icon>AI provider</h2>
        @if (ai.status(); as s) {
          <div class="kv"><span>Mode</span><app-mode-badge [mode]="s.mode" [model]="s.model" /></div>
          <div class="kv"><span>Provider</span><strong>{{ s.provider === 'claude' ? 'Anthropic Claude' : 'Built-in deterministic parser' }}</strong></div>
          @if (s.model) { <div class="kv"><span>Model</span><strong class="mono">{{ s.model }}</strong></div> }
          <div class="kv"><span>API key on server</span><strong>{{ s.apiKeyConfigured ? 'Configured' : 'Not configured' }}</strong></div>
          <p class="muted note">{{ s.message }}</p>
          <div class="howto">
            <strong>Enable live AI</strong>
            <ol>
              <li>Set <span class="mono">ANTHROPIC_API_KEY</span> as an environment variable on the API server, or run<br /><span class="mono">dotnet user-secrets set "Ai:ApiKey" "&lt;key&gt;"</span> in <span class="mono">backend/ReportingDashboard.API</span>.</li>
              <li>Restart the API. The key is read only by the backend and is never sent to the browser.</li>
            </ol>
          </div>
        } @else { <mat-spinner diameter="24" /> }
      </section>

      <section class="card card-pad">
        <h2><mat-icon>monitor_heart</mat-icon>System</h2>
        <div class="kv"><span>API health</span>
          <strong [class.good]="health() === 'Healthy'" [class.bad]="health() && health() !== 'Healthy'">{{ health() ?? 'Checking…' }}</strong>
          <button mat-button (click)="checkHealth()">Re-check</button>
        </div>
        <div class="kv"><span>API documentation</span><a href="swagger" target="_blank" rel="noopener">Swagger UI</a></div>
        <div class="kv"><span>Frontend</span><strong>Angular {{ ngVersion }}</strong></div>
        <div class="kv"><span>Voice recognition</span><strong>{{ speechSupported ? 'Supported in this browser' : 'Not supported in this browser' }}</strong></div>
      </section>

      <section class="card card-pad danger-zone">
        <h2><mat-icon>restart_alt</mat-icon>Demo data</h2>
        <p class="muted">All reports run on deterministic demo data (fixed random seed; dates relative to the day of seeding). Resetting re-creates every table — including saved reports, column preferences and history — and re-anchors dates to today.</p>
        @if (auth.isAdmin()) {
          <button mat-flat-button class="danger" (click)="reset()" [disabled]="resetting()">
            @if (resetting()) { <mat-spinner diameter="16" class="sp" /> } @else { <mat-icon>restart_alt</mat-icon> } Reset demo data
          </button>
        } @else {
          <p class="muted"><mat-icon class="lock">lock</mat-icon> Only administrators can reset demo data. You are signed in as {{ auth.user()?.role }}.</p>
        }
      </section>
    </div>`,
  styles: [`
    .narrow { max-width: 900px; }
    section { margin-bottom: 16px; }
    h2 { display: flex; gap: 8px; align-items: center; font-size: 15px; margin: 0 0 10px; mat-icon { color: var(--rd-primary); } }
    .kv { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--rd-border); font-size: 13.5px; > span:first-child { width: 180px; color: var(--rd-muted); } }
    .note { font-size: 12.5px; }
    .howto { background: var(--rd-surface-2); border: 1px solid var(--rd-border); border-radius: 12px; padding: 12px 14px; font-size: 13px; ol { margin: 6px 0 0; padding-left: 18px; line-height: 1.7; } }
    .good { color: var(--rd-good); } .bad { color: var(--rd-bad); }
    .danger { --mat-button-filled-container-color: var(--rd-bad); --mat-button-filled-label-text-color: var(--rd-on-primary); }
    .sp { display: inline-block; margin-right: 6px; }
    .lock { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }
  `],
})
export class SettingsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(MatDialog);
  private readonly notify = inject(NotifyService);
  readonly ai = inject(AiStatusService);
  readonly auth = inject(AuthService);
  readonly health = signal<string | null>(null);
  readonly resetting = signal(false);
  readonly ngVersion = NG_VERSION.full;
  readonly speechSupported = SpeechService.isSupported();

  ngOnInit(): void {
    this.ai.load();
    this.checkHealth();
  }

  checkHealth() {
    this.health.set(null);
    this.api.health().subscribe({ next: (h) => this.health.set(h), error: () => this.health.set('Unreachable') });
  }

  reset() {
    this.dialog.open(ConfirmDialogComponent, {
      data: { title: 'Reset demo data?', message: 'This drops and re-creates all demo data, saved reports, column preferences and history. This cannot be undone.', confirm: 'Reset everything', danger: true },
    }).afterClosed().subscribe((ok) => {
      if (!ok) return;
      this.resetting.set(true);
      this.api.resetDemoData().subscribe({
        next: () => { this.resetting.set(false); this.notify.success('Demo data has been reset.'); },
        error: (e) => { this.resetting.set(false); this.notify.error(errorMessage(e)); },
      });
    });
  }
}
