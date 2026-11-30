import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, catchError, finalize, map, tap, throwError } from 'rxjs';
import { ApiService } from './api.service';
import { AiConversationContext, AiQueryResponse, AiStatus, ExportFormat, ExportRequest } from './models';

/** Toast notifications. */
@Injectable({ providedIn: 'root' })
export class NotifyService {
  private readonly snack = inject(MatSnackBar);
  success(message: string) { this.snack.open(message, 'OK', { duration: 3000, panelClass: 'snack-success' }); }
  info(message: string) { this.snack.open(message, 'OK', { duration: 3500 }); }
  error(message: string) { this.snack.open(message, 'Dismiss', { duration: 6000, panelClass: 'snack-error' }); }
}

/** Extracts a readable message from the API envelope or a network error. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Cannot reach the API. Is the backend running on http://localhost:5180?';
    if (err.status === 429) return 'Too many requests — please wait a moment and try again.';
    const body = err.error;
    if (body && typeof body === 'object' && 'message' in body) {
      const errors: string[] = body.errors ?? [];
      return errors.length ? `${body.message} ${errors.join(' ')}` : body.message;
    }
    return `Request failed (${err.status}).`;
  }
  return err instanceof Error ? err.message : 'Something went wrong.';
}

/** Blob responses for errors carry JSON; convert them so errorMessage() can read them. */
export const errorInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.error instanceof Blob && err.error.type.includes('json')) {
        return new Observable<never>((sub) => {
          err.error.text().then((t: string) => {
            sub.error(new HttpErrorResponse({ error: JSON.parse(t), status: err.status, statusText: err.statusText, url: err.url ?? undefined }));
          });
        });
      }
      return throwError(() => err);
    }),
  );

/** Live / demo AI status, loaded once and shown across the app. */
@Injectable({ providedIn: 'root' })
export class AiStatusService {
  private readonly api = inject(ApiService);
  readonly status = signal<AiStatus | null>(null);
  load() {
    this.api.aiStatus().subscribe({ next: (s) => this.status.set(s), error: () => this.status.set(null) });
  }
}

/** Downloads, prints and names exports. */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  readonly busy = signal<ExportFormat | null>(null);

  run(reportId: string, request: ExportRequest, print = false): void {
    this.busy.set(request.format);
    this.api.export(reportId, request).pipe(finalize(() => this.busy.set(null))).subscribe({
      next: (res) => {
        const blob = res.body!;
        const rows = res.headers.get('X-Export-Rows');
        if (print) {
          this.printHtml(blob);
          return;
        }
        this.save(blob, fileNameFrom(res) ?? `${reportId}.${request.format}`);
        this.notify.success(`Exported ${rows ?? ''} rows to ${request.format.toUpperCase()}.`);
      },
      error: (e) => this.notify.error(errorMessage(e)),
    });
  }

  save(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /** Prints the server-rendered HTML through a hidden iframe (repeating headers, page orientation). */
  private printHtml(blob: Blob): void {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);
    const url = URL.createObjectURL(blob);
    iframe.onload = () => {
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => { iframe.remove(); URL.revokeObjectURL(url); }, 60_000);
      }, 150);
    };
    iframe.src = url;
  }
}

export function fileNameFrom(res: HttpResponse<Blob>): string | null {
  const cd = res.headers.get('Content-Disposition') ?? '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  return plain ? plain[1] : null;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  source?: 'ai' | 'voice';
  response?: AiQueryResponse;
  error?: string;
  pending?: boolean;
  at: string;
}

/** Conversation state for the AI assistant; survives navigation within the session. */
@Injectable({ providedIn: 'root' })
export class AiChatStore {
  private readonly api = inject(ApiService);
  private nextId = 1;
  readonly messages = signal<ChatMessage[]>([]);
  readonly busy = signal(false);

  /** Report view the conversation is about (set from a report page, then updated by each answer) — enables follow-ups. */
  readonly context = signal<AiConversationContext | null>(null);

  ask(text: string, source: 'ai' | 'voice' = 'ai', context?: AiConversationContext | null): Observable<AiQueryResponse> {
    const userMsg: ChatMessage = { id: this.nextId++, role: 'user', text, source, at: new Date().toISOString() };
    const pending: ChatMessage = { id: this.nextId++, role: 'assistant', text: '', pending: true, at: new Date().toISOString() };
    this.messages.update((m) => [...m, userMsg, pending]);
    this.busy.set(true);
    const ctx = context ?? this.context() ?? undefined;
    return this.api.aiQuery(text, source, ctx ? { ...ctx, lastQuestion: this.lastQuestion() } : undefined).pipe(
      tap((r) => {
        if (r.reportId) this.context.set({ reportId: r.reportId, query: r.query });
      }),
      map((r) => {
        this.replace(pending.id, { ...pending, pending: false, text: r.interpretation, response: r });
        return r;
      }),
      catchError((e) => {
        this.replace(pending.id, { ...pending, pending: false, error: errorMessage(e) });
        return throwError(() => e);
      }),
      finalize(() => this.busy.set(false)),
    );
  }

  clear() { this.messages.set([]); this.context.set(null); }

  private lastQuestion(): string | undefined {
    return [...this.messages()].reverse().find((m) => m.role === 'user' && !m.pending)?.text;
  }

  private replace(id: number, msg: ChatMessage) {
    this.messages.update((list) => list.map((m) => (m.id === id ? msg : m)));
  }
}
