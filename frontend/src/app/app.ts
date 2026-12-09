import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ThemeService } from './core/theme.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  /** Created at start-up so the saved theme (and OS light/dark changes) apply on every page, including sign-in. */
  private readonly theme = inject(ThemeService);
}
