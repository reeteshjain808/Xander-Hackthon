import { Injectable, NgZone, inject, signal } from '@angular/core';

/* Minimal typings for the Web Speech API (not in lib.dom for all browsers). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}
type RecognitionCtor = new () => SpeechRecognitionLike;

export type SpeechState = 'idle' | 'listening' | 'unsupported' | 'denied' | 'error';

/** Browser speech-to-text (Chrome/Edge/Safari). Audio never reaches our server; only the recognised text does. */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private readonly zone = inject(NgZone);
  private recognition: SpeechRecognitionLike | null = null;

  readonly state = signal<SpeechState>(SpeechService.isSupported() ? 'idle' : 'unsupported');
  readonly interim = signal('');
  readonly finalText = signal('');
  readonly error = signal<string | null>(null);

  static isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  get supported(): boolean {
    return SpeechService.isSupported();
  }

  start(lang = 'en-US'): void {
    if (!this.supported) {
      this.state.set('unsupported');
      return;
    }
    if (!window.isSecureContext) {
      this.state.set('error');
      this.error.set('Voice input needs a secure context (https or localhost).');
      return;
    }
    this.stop();
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition)!;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.interim.set('');
    this.finalText.set('');
    this.error.set(null);

    rec.onstart = () => this.zone.run(() => this.state.set('listening'));
    rec.onresult = (e) => this.zone.run(() => {
      let interim = '';
      let final = this.finalText();
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final = `${final} ${r[0].transcript}`.trim();
        else interim += r[0].transcript;
      }
      this.finalText.set(final);
      this.interim.set(interim);
    });
    rec.onerror = (e) => this.zone.run(() => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.state.set('denied');
        this.error.set('Microphone access was blocked. Allow microphone permission in your browser settings and try again.');
      } else if (e.error === 'no-speech') {
        this.state.set('idle');
        this.error.set("I didn't hear anything. Try again and speak after the tone.");
      } else if (e.error !== 'aborted') {
        this.state.set('error');
        this.error.set(`Speech recognition error: ${e.error}.`);
      }
    });
    rec.onend = () => this.zone.run(() => {
      if (this.state() === 'listening') this.state.set('idle');
      this.interim.set('');
    });
    this.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      this.state.set('error');
      this.error.set(err instanceof Error ? err.message : 'Could not start the microphone.');
    }
  }

  stop(): void {
    if (this.recognition) {
      try { this.recognition.stop(); } catch { /* already stopped */ }
      this.recognition = null;
    }
    if (this.state() === 'listening') this.state.set('idle');
  }
}
