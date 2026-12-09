import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '../core/api.service';
import { AiQueryResponse } from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { errorMessage } from '../core/services';
import { SpeechService } from '../core/speech.service';
import { AiResultComponent } from '../shared/ai-result.component';

@Component({
  selector: 'app-voice-search',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatProgressBarModule, AiResultComponent],
  template: `
    <div class="page voice">
      <div class="page-header">
        <div><h1>Voice Search</h1><p>Speak a request, review or edit the recognised text, then run it through the AI assistant.</p></div>
        <div class="actions">
          <mat-form-field appearance="outline" class="dense lang">
            <mat-label>Language</mat-label>
            <mat-select [ngModel]="prefs.prefs().voiceLanguage" (ngModelChange)="prefs.update({ voiceLanguage: $event })">
              <mat-option value="en-US">English (US)</mat-option>
              <mat-option value="en-GB">English (UK)</mat-option>
              <mat-option value="en-IN">English (India)</mat-option>
              <mat-option value="en-AU">English (Australia)</mat-option>
            </mat-select>
          </mat-form-field>
        </div>
      </div>

      <div class="card stage">
        @if (!speech.supported) {
          <div class="unsupported">
            <mat-icon>mic_off</mat-icon>
            <h3>Voice input isn't supported in this browser</h3>
            <p class="muted">Speech recognition works in Chrome, Edge and Safari. You can still type your request below.</p>
          </div>
        } @else {
          <button class="mic-btn" [class.listening]="listening()" (click)="toggle()" [attr.aria-pressed]="listening()" [attr.aria-label]="listening() ? 'Stop listening' : 'Start listening'">
            <span class="ring"></span><span class="ring r2"></span>
            <mat-icon>{{ listening() ? 'stop' : 'mic' }}</mat-icon>
          </button>
          <div class="status" aria-live="polite">
            @switch (speech.state()) {
              @case ('listening') { <strong>Listening…</strong> <span class="muted">speak now, then pause</span> }
              @case ('denied') { <strong class="bad">Microphone blocked</strong> }
              @case ('error') { <strong class="bad">Something went wrong</strong> }
              @default { <strong>Tap the microphone and speak</strong> }
            }
          </div>
          @if (speech.interim()) { <div class="interim">“{{ speech.interim() }}”</div> }
          @if (speech.error()) { <div class="err">{{ speech.error() }}</div> }
        }

        <div class="editor">
          <mat-form-field appearance="outline" class="full">
            <mat-label>Recognised text (editable)</mat-label>
            <textarea matInput [ngModel]="text()" (ngModelChange)="text.set($event)" rows="2" maxlength="500" placeholder="e.g. Find policies expiring in the next 30 days" (keydown.control.enter)="submit()"></textarea>
          </mat-form-field>
          <div class="row wrap">
            <button mat-flat-button (click)="submit()" [disabled]="!text().trim() || busy()"><mat-icon>auto_awesome</mat-icon>Search with AI</button>
            <button mat-button (click)="text.set(''); response.set(null)" [disabled]="!text()">Clear</button>
            <span class="spacer"></span>
            <span class="muted small">Audio is processed by your browser; only the text is sent to the server.</span>
          </div>
        </div>

        <div class="examples">
          <span class="muted">Try saying:</span>
          @for (e of examples; track e) { <button class="chip ex" (click)="text.set(e)">“{{ e }}”</button> }
        </div>
      </div>

      @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
      @if (error()) { <div class="card card-pad err-card">{{ error() }}</div> }
      @if (response(); as r) { <div class="card card-pad result"><app-ai-result [response]="r" /></div> }
    </div>`,
  styles: [`
    .voice { max-width: 1240px; }
    .lang { width: 200px; }
    .stage { padding: 28px 24px; display: flex; flex-direction: column; align-items: center; gap: 12px; margin-bottom: 16px; }
    .unsupported { text-align: center; mat-icon { font-size: 44px; width: 44px; height: 44px; color: var(--rd-muted); } h3 { margin: 6px 0 2px; } }
    .mic-btn { position: relative; width: 104px; height: 104px; border-radius: 50%; border: 0; cursor: pointer; color: white;
      background: linear-gradient(135deg, var(--rd-brand-1), var(--rd-brand-2)); box-shadow: 0 10px 30px color-mix(in srgb, var(--rd-brand-1) 35%, transparent); display: grid; place-items: center;
      mat-icon { font-size: 44px; width: 44px; height: 44px; position: relative; z-index: 1; }
      &:focus-visible { outline: 3px solid var(--rd-primary); outline-offset: 4px; }
      &.listening { background: linear-gradient(135deg, var(--rd-chart-bad), var(--rd-chart-warn)); } }
    .ring { position: absolute; inset: 0; border-radius: 50%; border: 2px solid currentColor; opacity: 0; }
    .listening .ring { animation: ripple 1.6s infinite; color: var(--rd-chart-bad); } .listening .r2 { animation-delay: .8s; }
    @keyframes ripple { 0% { transform: scale(1); opacity: .6; } 100% { transform: scale(1.7); opacity: 0; } }
    .status { font-size: 15px; } .bad { color: var(--rd-bad); }
    .interim { font-size: 18px; color: var(--rd-muted); font-style: italic; }
    .err { color: var(--rd-bad); font-size: 13px; text-align: center; max-width: 520px; }
    .editor { width: 100%; max-width: 760px; display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
    .full { width: 100%; } .small { font-size: 11.5px; }
    .examples { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; align-items: center; max-width: 900px; }
    .ex { cursor: pointer; } .ex:hover { border-color: var(--rd-primary); color: var(--rd-primary); }
    .err-card { color: var(--rd-bad); margin-top: 12px; }
    .result { margin-top: 12px; }
  `],
})
export class VoiceSearchComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  readonly prefs = inject(PreferencesService);
  readonly speech = inject(SpeechService);
  readonly text = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly response = signal<AiQueryResponse | null>(null);
  readonly listening = computed(() => this.speech.state() === 'listening');
  readonly examples = ['Show all active accounts', 'Find non-compliant vendors', 'Show all waived deficiencies', "Generate this month's compliance report"];

  constructor() {
    effect(() => {
      const t = this.speech.finalText();
      if (t) this.text.set(t);
    });
  }

  ngOnDestroy(): void { this.speech.stop(); }

  toggle(): void {
    if (this.listening()) this.speech.stop();
    else this.speech.start(this.prefs.prefs().voiceLanguage);
  }

  submit(): void {
    const t = this.text().trim();
    if (!t) return;
    this.speech.stop();
    this.busy.set(true);
    this.error.set(null);
    this.api.aiQuery(t, 'voice').subscribe({
      next: (r) => { this.response.set(r); this.busy.set(false); },
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); },
    });
  }
}
