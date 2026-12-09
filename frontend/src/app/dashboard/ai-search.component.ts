import { booleanAttribute, Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AiSuggestions } from '../core/models';
import { PreferencesService } from '../core/preferences.service';
import { SpeechService } from '../core/speech.service';

const REPORT_TABS = [
  { id: null, name: 'All reports', icon: 'apps' },
  { id: 'insurance-default', name: 'Insurance Default', icon: 'report' },
  { id: 'active-accounts', name: 'Active Accounts', icon: 'how_to_reg' },
  { id: 'compliance', name: 'Compliance', icon: 'verified' },
  { id: 'waived-deficiencies', name: 'Waived Deficiencies', icon: 'verified_user' },
] as const;

/**
 * Dashboard AI search. Typing a question or choosing a suggestion opens Ask AI (/assistant), which runs the existing
 * AI query pipeline. Suggestions come from /api/ai/suggestions: curated questions per report ("Suggested"), questions
 * built from current report data ("From your data"), and the user's recent questions.
 */
@Component({
  selector: 'app-ai-search',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, RouterLink],
  template: `
    <section class="ai-search" [class.card]="!embedded()" [class.embedded]="embedded()" [attr.aria-labelledby]="embedded() ? null : 'ai-search-title'" [attr.aria-label]="embedded() ? 'AI search' : null" data-testid="ai-search">
      @if (!embedded()) { <div class="glow" aria-hidden="true"></div> }
      @if (!embedded()) {
        <div class="top">
          <div class="title">
            <span class="spark" aria-hidden="true"><mat-icon>auto_awesome</mat-icon></span>
            <div>
              <h2 id="ai-search-title">AI search</h2>
              <p class="muted">Ask in plain English. Your question opens in Ask AI and uses real records from your four insurance reports.</p>
            </div>
          </div>
          <div class="top-actions">
            <button type="button" mat-stroked-button class="wrap-toggle" [attr.aria-expanded]="open()"
              (click)="open.set(!open())" data-testid="ai-search-open"
              [attr.aria-controls]="'ai-search-suggestions'" [matTooltip]="open() ? 'Hide suggestions' : 'Open suggestions'">
              <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
              {{ open() ? 'Hide suggestions' : 'Open suggestions' }}
            </button>
            <a mat-button routerLink="/assistant" class="open-assistant"><mat-icon>forum</mat-icon>Open AI Assistant</a>
          </div>
        </div>
      }

      <div class="search-line">
      <form class="box" (submit)="$event.preventDefault(); submit()" role="search">
        <mat-icon class="lead" aria-hidden="true">search</mat-icon>
        <input #input name="q" [value]="text()" (input)="text.set($any($event.target).value)" maxlength="500" autocomplete="off"
          placeholder="Ask AI anything about your insurance reports…" aria-label="Ask AI about your insurance reports" data-testid="ai-search-input" />
        @if (text()) {
          <button type="button" mat-icon-button class="icon" (click)="clear()" aria-label="Clear search" matTooltip="Clear"><mat-icon>close</mat-icon></button>
        }
        @if (speech.state() !== 'unsupported') {
          <button type="button" mat-icon-button class="icon" [class.on]="speech.state() === 'listening'" (click)="toggleMic()"
            [attr.aria-label]="speech.state() === 'listening' ? 'Stop listening' : 'Ask by voice'" [matTooltip]="speech.state() === 'listening' ? 'Stop listening' : 'Ask by voice'">
            <mat-icon>{{ speech.state() === 'listening' ? 'graphic_eq' : 'mic' }}</mat-icon>
          </button>
        }
        <button type="submit" mat-flat-button class="ask" [disabled]="!text().trim()"><mat-icon>auto_awesome</mat-icon>Ask AI</button>
      </form>
      @if (embedded()) {
        <button type="button" mat-stroked-button class="wrap-toggle" [attr.aria-expanded]="open()"
          (click)="open.set(!open())" data-testid="ai-search-open"
          [attr.aria-controls]="'ai-search-suggestions'" [matTooltip]="open() ? 'Hide suggestions' : 'Open suggestions'">
          <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
          {{ open() ? 'Hide suggestions' : 'Open suggestions' }}
        </button>
      }
      </div>
      @if (speech.error()) { <p class="muted mic-err">{{ speech.error() }}</p> }

      @if (open()) {
        <div class="suggest" id="ai-search-suggestions" data-testid="ai-search-suggestions">
          <div class="tabs" role="tablist" aria-label="Suggestions for">
            @for (t of tabs; track t.name) {
              <button type="button" role="tab" class="tab" [class.on]="report() === t.id" [attr.aria-selected]="report() === t.id" (click)="selectReport(t.id)">
                <mat-icon>{{ t.icon }}</mat-icon>{{ t.name }}
              </button>
            }
          </div>

          @if (suggestions(); as s) {
            @if (s.data.length || s.recent.length) {
              <div class="sug-row">
                @if (s.data.length) {
                  <span class="kind data"><mat-icon>insights</mat-icon>From your data</span>
                  @for (d of s.data; track d.text) {
                    <button type="button" class="sug dyn" (click)="ask(d.text)" [matTooltip]="d.reason ?? ''" data-kind="data">
                      <mat-icon>bolt</mat-icon>{{ d.text }}
                    </button>
                  }
                }
                @if (s.recent.length) {
                  <span class="kind recent"><mat-icon>history</mat-icon>Recent</span>
                  @for (r of s.recent; track r.text) { <button type="button" class="sug rec" (click)="ask(r.text)" data-kind="recent">{{ r.text }}</button> }
                }
              </div>
            }
            <div class="groups" [class.single]="s.predefined.length === 1">
              @for (g of s.predefined; track g.reportId) {
                <div class="group">
                  <span class="g-title"><mat-icon>{{ g.icon }}</mat-icon>{{ g.reportName }}<span class="kind pre">Suggested</span></span>
                  @for (q of g.suggestions; track q.text) { <button type="button" class="sug pre" (click)="ask(q.text)" data-kind="predefined">{{ q.text }}</button> }
                </div>
              }
            </div>
          } @else if (suggestionsError()) {
            <p class="muted">Suggestions are unavailable right now. You can still type a question.</p>
          } @else {
            <div class="sk" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
          }
        </div>
      }
    </section>`,
  styles: [`
    :host { display: block; margin-bottom: 16px; }
    :host(.in-hero) { margin-bottom: 0; }
    .ai-search { position: relative; overflow: hidden; padding: 18px 20px 16px; isolation: isolate;
      border-color: color-mix(in srgb, var(--rd-brand-1) 30%, var(--rd-border));
      box-shadow: var(--rd-shadow), 0 16px 40px -28px color-mix(in srgb, var(--rd-brand-1) 70%, transparent); }
    .ai-search.embedded { padding: 0; overflow: visible; border: 0; box-shadow: none; background: transparent; }
    .search-line { display: flex; align-items: center; gap: 8px; }
    .search-line .box { flex: 1; min-width: 0; }
    .embedded .wrap-toggle { flex: none; height: 56px; border-radius: 16px; background: var(--rd-surface-2); }
    @media (max-width: 700px) { .search-line { flex-wrap: wrap; } .search-line .box { flex: 1 1 220px; } }
    .glow { position: absolute; inset: -40% -10% auto auto; width: 60%; height: 140%; z-index: -1; pointer-events: none; opacity: .5;
      background: radial-gradient(closest-side, color-mix(in srgb, var(--rd-brand-1) 22%, transparent), transparent 70%); animation: drift 14s ease-in-out infinite alternate; }
    @keyframes drift { to { transform: translate(-12%, 10%) scale(1.1); } }
    .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
    .top-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .wrap-toggle { height: 36px; border-radius: 10px; font-size: 13px; mat-icon { margin-right: 2px; } }
    .title { display: flex; gap: 12px; align-items: center; h2 { margin: 0; font-size: 16px; } p { margin: 2px 0 0; font-size: 12.5px; } }
    .spark { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; color: #fff; background: var(--rd-brand-gradient); box-shadow: var(--rd-glow); }
    .suggest { animation: rise .3s ease both; }
    /* Search box with an animated gradient ring on focus. */
    .box { position: relative; display: flex; align-items: center; gap: 4px; height: 56px; padding: 0 6px 0 16px; border-radius: 16px;
      background: var(--rd-surface-2); border: 1px solid var(--rd-border); transition: border-color .2s, box-shadow .2s; }
    .box::before { content: ''; position: absolute; inset: -2px; border-radius: 18px; padding: 2px; opacity: 0; transition: opacity .25s; pointer-events: none;
      background: conic-gradient(from var(--rd-angle), var(--rd-brand-1), var(--rd-brand-2), var(--rd-brand-3), var(--rd-brand-1));
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; animation: ring-spin 4s linear infinite; }
    .box:focus-within { border-color: transparent; box-shadow: 0 0 0 6px color-mix(in srgb, var(--rd-brand-1) 12%, transparent), var(--rd-shadow-lg); }
    .box:focus-within::before, .box.busy::before { opacity: 1; }
    @keyframes ring-spin { to { --rd-angle: 360deg; } }
    .lead { color: var(--rd-primary); }
    input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--rd-text); font: inherit; font-size: 15px; }
    input::placeholder { color: var(--rd-muted); }
    .icon { color: var(--rd-muted); &.on { color: var(--rd-bad); } }
    .ask { height: 42px; border-radius: 12px; }
    .scan { position: absolute; left: 0; bottom: 0; height: 2px; width: 30%; border-radius: 2px; background: linear-gradient(90deg, transparent, var(--rd-brand-2), transparent); animation: scan 1.2s ease-in-out infinite; }
    @keyframes scan { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
    .mic-err { font-size: 12px; margin: 6px 0 0; }
    .thinking { display: flex; align-items: center; gap: 10px; margin-top: 12px; font-size: 13px; color: var(--rd-muted); }
    .dots { display: inline-flex; gap: 4px; i { width: 7px; height: 7px; border-radius: 50%; background: var(--rd-primary); animation: bounce 1s ease-in-out infinite; } i:nth-child(2) { animation-delay: .15s; } i:nth-child(3) { animation-delay: .3s; } }
    @keyframes bounce { 0%, 100% { transform: translateY(0); opacity: .5; } 50% { transform: translateY(-5px); opacity: 1; } }
    .err { display: flex; gap: 8px; align-items: center; margin-top: 12px; padding: 10px 12px; border-radius: 12px; background: var(--rd-bad-bg); color: var(--rd-bad); font-size: 13px; }
    .answer { margin-top: 14px; padding: 14px; border-radius: 14px; border: 1px solid var(--rd-border); background: var(--rd-surface); animation: rise .35s ease both; }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
    .q { display: flex; align-items: center; gap: 6px; font-weight: 600; margin-bottom: 10px; mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--rd-muted); } }
    .unsupported { display: flex; gap: 8px; align-items: center; margin-top: 8px; font-size: 13px; }
    .followups { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--rd-border); }
    .label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; color: var(--rd-muted); mat-icon { font-size: 16px; width: 16px; height: 16px; } }
    .suggest { margin-top: 14px; }
    .tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
    .tab { all: unset; display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px; border-radius: 999px; cursor: pointer; font-size: 12.5px; font-weight: 600;
      color: var(--rd-muted); border: 1px solid var(--rd-border); background: var(--rd-surface);
      mat-icon { font-size: 16px; width: 16px; height: 16px; } &:hover { color: var(--rd-text); }
      &.on { color: var(--rd-on-primary); background: var(--rd-primary); border-color: var(--rd-primary); } &:focus-visible { outline: 2px solid var(--rd-primary); outline-offset: 2px; } }
    .sug-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
    .kind { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; padding: 2px 8px; border-radius: 999px;
      mat-icon { font-size: 13px; width: 13px; height: 13px; }
      &.data { color: var(--rd-good); background: var(--rd-good-bg); } &.recent { color: var(--rd-info); background: var(--rd-info-bg); }
      &.pre { margin-left: auto; color: var(--rd-muted); background: var(--rd-surface-2); border: 1px solid var(--rd-border); } }
    .groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; &.single { grid-template-columns: 1fr; .group { flex-direction: row; flex-wrap: wrap; } } }
    .group { display: flex; flex-direction: column; gap: 6px; padding: 10px; border-radius: 12px; border: 1px solid var(--rd-border); background: var(--rd-surface-2); }
    .g-title { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 700; margin-bottom: 2px; width: 100%; mat-icon { font-size: 17px; width: 17px; height: 17px; color: var(--rd-primary); } }
    .sug { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border-radius: 10px; cursor: pointer; font-size: 12.5px; line-height: 1.35;
      color: var(--rd-text); background: var(--rd-surface); border: 1px solid var(--rd-border); transition: border-color .15s, transform .15s, background .15s;
      mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }
      &:hover { border-color: var(--rd-primary); background: var(--rd-primary-soft); transform: translateY(-1px); }
      &:focus-visible { outline: 2px solid var(--rd-primary); outline-offset: 2px; }
      &.dyn { border-color: color-mix(in srgb, var(--rd-good) 40%, var(--rd-border)); mat-icon { color: var(--rd-good); } }
      &.follow { border-style: dashed; } }
    .sk { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; i { height: 120px; border-radius: 12px; background: var(--rd-surface-2); animation: pulse 1.4s ease-in-out infinite; } }
    @keyframes pulse { 50% { opacity: .5; } }
    @media (max-width: 600px) { .box { height: 52px; padding-left: 12px; } .ask { min-width: 0; padding: 0 12px; } .open-assistant { display: none; } }
    @media (prefers-reduced-motion: reduce) { .glow, .box::before, .scan, .dots i, .answer, .sk i { animation: none !important; } .sug { transition: none; } }
  `],
})
export class AiSearchComponent {
  /** When set, the search sits inside the dashboard header instead of its own card. */
  readonly embedded = input(false, { transform: booleanAttribute });
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly prefs = inject(PreferencesService);
  readonly speech = inject(SpeechService);
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  readonly tabs = REPORT_TABS;
  /** Suggestions stay wrapped until the user opens them. */
  readonly open = signal(false);
  readonly text = signal('');
  readonly report = signal<string | null>(null);
  readonly suggestions = signal<AiSuggestions | null>(null);
  readonly suggestionsError = signal(false);
  private suggestionRequest = 0;

  constructor() {
    this.loadSuggestions();
    effect(() => {
      // Voice results land in the box for review before asking.
      const t = this.speech.finalText();
      if (t) this.text.set(t);
    });
  }

  selectReport(id: string | null): void {
    if (this.report() === id) return;
    this.report.set(id);
    this.loadSuggestions();
  }

  /** Fills the search box and opens the question on the Ask AI page. */
  ask(question: string): void {
    this.text.set(question);
    this.submit();
  }

  /** Any dashboard search continues on Ask AI, which runs the question and shows the answer. */
  submit(): void {
    const q = this.text().trim();
    if (!q) return;
    this.speech.stop();
    void this.router.navigate(['/assistant'], { queryParams: { q } });
  }

  clear(): void {
    this.text.set('');
    this.input().nativeElement.focus();
  }

  toggleMic(): void {
    if (this.speech.state() === 'listening') this.speech.stop();
    else this.speech.start(this.prefs.prefs().voiceLanguage);
  }

  private loadSuggestions(): void {
    this.suggestionsError.set(false);
    const request = ++this.suggestionRequest; // ignore answers to earlier requests (e.g. after switching report tabs)
    this.api.aiSuggestions(this.report()).subscribe({
      next: (s) => { if (request === this.suggestionRequest) this.suggestions.set(s); },
      error: () => { if (!this.suggestions()) this.suggestionsError.set(true); },
    });
  }
}
