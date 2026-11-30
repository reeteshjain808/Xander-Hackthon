import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ok } from '../testing/fixtures';
import { AiChatStore, fileNameFrom } from './services';
import { SpeechService } from './speech.service';

describe('AiChatStore', () => {
  it('posts the question, shows a pending message and stores the grounded response', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const store = TestBed.inject(AiChatStore);
    const http = TestBed.inject(HttpTestingController);

    store.ask('Show non-compliant vendors', 'voice').subscribe();
    expect(store.messages()).toHaveLength(2);
    expect(store.messages()[1].pending).toBe(true);
    expect(store.busy()).toBe(true);

    const req = http.expectOne('/api/ai/query');
    expect(req.request.body).toEqual({ text: 'Show non-compliant vendors', source: 'voice', context: undefined, pageSize: 25 });
    req.flush(ok({ mode: 'demo', provider: 'demo', text: 'x', interpretation: 'Compliance Report where Compliance Status is Non-Compliant.', confidence: 'high', reportId: 'compliance', intent: 'query', query: { filters: [], sort: [], page: 1, pageSize: 25 }, warnings: [], suggestions: [] }));
    expect(store.context()?.reportId).toBe('compliance');

    const answer = store.messages()[1];
    expect(answer.pending).toBe(false);
    expect(answer.response?.mode).toBe('demo');
    expect(answer.text).toContain('Non-Compliant');
    expect(store.busy()).toBe(false);
    http.verify();
  });

  it('records a readable error when the API fails', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const store = TestBed.inject(AiChatStore);
    const http = TestBed.inject(HttpTestingController);
    store.ask('hello').subscribe({ error: () => undefined });
    http.expectOne('/api/ai/query').flush({ success: false, message: 'Questions are limited to 500 characters.', errors: [] }, { status: 400, statusText: 'Bad Request' });
    expect(store.messages()[1].error).toContain('500 characters');
  });
});

describe('export helpers', () => {
  it('reads the file name from Content-Disposition', () => {
    const res = new HttpResponse<Blob>({ headers: new HttpHeaders({ 'Content-Disposition': "attachment; filename=a.xlsx; filename*=UTF-8''Compliance_Report.xlsx" }) });
    expect(fileNameFrom(res)).toBe('Compliance_Report.xlsx');
    expect(fileNameFrom(new HttpResponse<Blob>({}))).toBeNull();
  });
});

describe('SpeechService', () => {
  it('reports unsupported browsers gracefully', () => {
    TestBed.configureTestingModule({});
    const speech = TestBed.inject(SpeechService);
    // jsdom has no SpeechRecognition
    expect(speech.supported).toBe(false);
    speech.start();
    expect(speech.state()).toBe('unsupported');
  });

  it('streams interim and final transcripts from the Web Speech API', () => {
    let instance: Record<string, any> = {};
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 1;
      onresult: any; onerror: any; onend: any; onstart: any;
      constructor() { instance = this as any; }
      start() { this.onstart?.(); }
      stop() { this.onend?.(); }
      abort() {}
    }
    (window as any).webkitSpeechRecognition = FakeRecognition;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    TestBed.configureTestingModule({});
    const speech = TestBed.inject(SpeechService);
    speech.start('en-GB');
    expect(speech.state()).toBe('listening');
    expect(instance['lang']).toBe('en-GB');
    instance['onresult']({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: 'show all' } }] });
    expect(speech.interim()).toBe('show all');
    instance['onresult']({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'show all active accounts' } }] });
    expect(speech.finalText()).toBe('show all active accounts');
    instance['onerror']({ error: 'not-allowed' });
    expect(speech.state()).toBe('denied');
    delete (window as any).webkitSpeechRecognition;
  });
});
