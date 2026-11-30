import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * The current time as a signal that ticks every 30 seconds. Templates showing relative times ("5 min ago") read it
 * instead of calling Date.now() during rendering, so a value never changes between change-detection passes
 * (which would raise NG0100) while labels still refresh on their own.
 */
@Injectable({ providedIn: 'root' })
export class ClockService {
  readonly now = signal(Date.now());

  constructor() {
    const id = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
