import { Component, ElementRef, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { decodeQuery } from '../core/format';
import { PreferencesService } from '../core/preferences.service';
import { AiChatStore, AiStatusService } from '../core/services';
import { SpeechService } from '../core/speech.service';
import { AiResultComponent } from '../shared/ai-result.component';

const EXAMPLES = [
  'Show all active accounts',
  'Find non-compliant vendors',
  'Show waived deficiencies',
  'Find insurance defaults by business unit',
  'Show certificates expiring within 30 days',
  'Compare compliance across business units',
  'Show defaults older than 90 days',
  'Summarize the compliance report',
];

@Component({
  selector: 'app-ai-assistant',
  imports: [FormsModule, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, AiResultComponent],
  template: `
    <div class="page assistant">
      <div class="page-header">
        <div><h1>AI Report Assistant</h1><p>Ask for report data in plain English. Requests become validated, structured queries — the AI never writes SQL or invents records.</p></div>
        <div class="actions">
          @if (ai.status(); as s) {
            <span class="mode-badge" [class.live]="s.mode === 'live'" [class.demo]="s.mode === 'demo'"><mat-icon>{{ s.mode === 'live' ? 'bolt' : 'science' }}</mat-icon>{{ s.mode === 'live' ? 'Live · ' + s.model : 'Demo mode' }}</span>
          }
          @if (chat.messages().length) { <button mat-stroked-button (click)="chat.clear()"><mat-icon>delete_sweep</mat-icon>Clear chat</button> }
        </div>
      </div>

      @if (ai.status()?.mode === 'demo') {
        <div class="demo-note card"><mat-icon>science</mat-icon>
          <div><strong>Demo mode.</strong> No Anthropic API key is configured on the server, so a deterministic built-in parser interprets your request.
          Every row, count and insight still comes from the database. Configure <span class="mono">ANTHROPIC_API_KEY</span> on the backend to enable Claude.</div>
        </div>
      }

      <div class="thread" #thread>
        @if (!chat.messages().length) {
          <div class="welcome card card-pad">
            <div class="wicon"><mat-icon>auto_awesome</mat-icon></div>
            <h2>What would you like to know?</h2>
            <p class="muted">Pick an example or type your own question{{ reportHint() ? ' about the ' + reportHint() : '' }}.</p>
            <div class="examples">
              @for (e of examples(); track e) { <button class="ex" (click)="send(e)"><mat-icon>north_east</mat-icon>{{ e }}</button> }
            </div>
          </div>
        }
        @for (m of chat.messages(); track m.id) {
          @if (m.role === 'user') {
            <div class="msg user"><div class="bubble">@if (m.source === 'voice') { <mat-icon class="src">mic</mat-icon> }{{ m.text }}</div></div>
          } @else {
            <div class="msg bot">
              <div class="avatar"><mat-icon>auto_awesome</mat-icon></div>
              <div class="bot-body card card-pad">
                @if (m.pending) {
                  <div class="row"><mat-spinner diameter="20" /><span class="muted">Interpreting your request and querying the data…</span></div>
                } @else if (m.error) {
                  <div class="err"><mat-icon>error</mat-icon>{{ m.error }}</div>
                } @else if (m.response) {
                  <app-ai-result [response]="m.response" />
                }
              </div>
            </div>
          }
        }
      </div>

      @if (chat.context(); as ctx) {
        <div class="ctx muted"><mat-icon>link</mat-icon>Follow-up questions refer to the <strong>{{ ctx.reportId }}</strong> view ({{ ctx.query?.filters?.length ?? 0 }} filters) —
          e.g. “only the Northeast Region”, “summarize this report”. <button mat-button (click)="chat.context.set(null)">Start fresh</button></div>
      }
      <form class="composer card" (ngSubmit)="send(text())">
        <button type="button" mat-icon-button class="mic" [class.on]="speech.state() === 'listening'" (click)="toggleMic()"
          [disabled]="!speech.supported" [matTooltip]="speech.supported ? (speech.state() === 'listening' ? 'Stop listening' : 'Speak your question') : 'Voice input is not supported in this browser'" aria-label="Voice input">
          <mat-icon>{{ speech.state() === 'listening' ? 'graphic_eq' : 'mic' }}</mat-icon>
        </button>
        <input name="q" [ngModel]="text()" (ngModelChange)="text.set($event)" [placeholder]="speech.state() === 'listening' ? (speech.interim() || 'Listening…') : 'Ask about policies, accounts, referrals, compliance…'" autocomplete="off" aria-label="Your question" maxlength="500" />
        <button mat-flat-button type="submit" [disabled]="!text().trim() || chat.busy()"><mat-icon>send</mat-icon>Ask</button>
      </form>
      @if (speech.error()) { <div class="muted mic-err">{{ speech.error() }} <a routerLink="/voice">Open voice search</a></div> }
    </div>`,
  styles: [`
    .assistant { max-width: 1240px; display: flex; flex-direction: column; min-height: calc(100vh - 64px); }
    .demo-note { display: flex; gap: 10px; padding: 12px 14px; margin-bottom: 14px; font-size: 13px; background: var(--rd-warn-bg); border-color: transparent; mat-icon { color: var(--rd-warn); } }
    .thread { flex: 1; display: flex; flex-direction: column; gap: 16px; padding-bottom: 16px; }
    .welcome { text-align: center; padding: 32px 20px; }
    .wicon { width: 56px; height: 56px; border-radius: 16px; margin: 0 auto 8px; display: grid; place-items: center; color: white; background: linear-gradient(135deg, var(--rd-brand-1), var(--rd-brand-2)); }
    .welcome h2 { margin: 6px 0 2px; }
    .examples { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; margin-top: 18px; text-align: left; }
    .ex { all: unset; box-sizing: border-box; cursor: pointer; display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--rd-border); background: var(--rd-surface-2); font-size: 13px;
      mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--rd-primary); } &:hover, &:focus-visible { border-color: var(--rd-primary); background: var(--rd-primary-soft); } }
    .msg { display: flex; gap: 10px; }
    .msg.user { justify-content: flex-end; }
    .bubble { background: var(--rd-primary); color: var(--rd-on-primary); padding: 10px 14px; border-radius: 16px 16px 4px 16px; max-width: 70%; font-size: 14px; display: flex; gap: 6px; align-items: center; }
    .src { font-size: 16px; width: 16px; height: 16px; }
    .avatar { width: 34px; height: 34px; border-radius: 10px; flex: none; display: grid; place-items: center; color: white; background: linear-gradient(135deg, var(--rd-brand-1), var(--rd-brand-2)); mat-icon { font-size: 18px; width: 18px; height: 18px; } }
    .bot-body { flex: 1; min-width: 0; }
    .err { display: flex; gap: 6px; align-items: center; color: var(--rd-bad); }
    .composer { position: sticky; bottom: 12px; display: flex; align-items: center; gap: 8px; padding: 8px; box-shadow: var(--rd-shadow-lg);
      input { flex: 1; border: 0; outline: 0; background: transparent; color: var(--rd-text); font: inherit; font-size: 15px; min-width: 0; } }
    .mic.on { color: var(--rd-bad); animation: pulse 1.2s infinite; }
    @keyframes pulse { 50% { opacity: .5; } }
    .mic-err { font-size: 12.5px; margin-top: 6px; }
    .ctx { display: flex; align-items: center; gap: 6px; font-size: 12.5px; margin-bottom: 6px; flex-wrap: wrap; mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    @media (max-width: 700px) { .bubble { max-width: 90%; } .avatar { display: none; } }
  `],
})
export class AiAssistantComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly prefs = inject(PreferencesService);
  readonly chat = inject(AiChatStore);
  readonly ai = inject(AiStatusService);
  readonly speech = inject(SpeechService);
  private readonly thread = viewChild<ElementRef<HTMLElement>>('thread');

  readonly text = signal('');
  readonly examples = signal(EXAMPLES);
  readonly reportHint = signal<string | null>(null);

  constructor() {
    effect(() => {
      // Speech results land in the input for review/editing before sending.
      const t = this.speech.finalText();
      if (t) this.text.set(t);
    });
    effect(() => {
      this.chat.messages();
      setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 50);
    });
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const report = params.get('report');
    if (report) {
      this.api.report(report).subscribe((m) => {
        this.reportHint.set(m.name);
        this.examples.set(['Summarize the currently opened report', ...m.sampleQuestions, ...EXAMPLES.slice(0, 2)]);
      });
      // The report the user came from (with its filters) becomes the conversation context for follow-ups.
      const ctx = decodeQuery(params.get('ctx'));
      this.chat.context.set({ reportId: report, query: { search: ctx?.search ?? null, filters: ctx?.filters ?? [], sort: ctx?.sort ?? [] } });
    }
    const q = params.get('q');
    if (q) {
      this.router.navigate([], { queryParams: { q: null }, queryParamsHandling: 'merge', replaceUrl: true });
      this.send(q);
    }
  }

  send(text: string): void {
    const t = (text ?? '').trim();
    if (!t || this.chat.busy()) return;
    this.speech.stop();
    this.text.set('');
    this.chat.ask(t, 'ai').subscribe({ error: () => undefined });
  }

  toggleMic(): void {
    if (this.speech.state() === 'listening') this.speech.stop();
    else this.speech.start(this.prefs.prefs().voiceLanguage);
  }
}
