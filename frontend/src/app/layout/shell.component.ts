import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavContainer, MatSidenavModule } from '@angular/material/sidenav';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { ApiService } from '../core/api.service';
import { ReportSummary } from '../core/models';
import { ThemeService } from '../core/theme.service';
import { AuthService } from '../core/auth.service';
import { AiStatusService } from '../core/services';

interface NavItem { label: string; icon: string; link: string; }

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatSidenavModule, MatIconModule, MatButtonModule, MatMenuModule, MatTooltipModule, FormsModule],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent implements OnInit {
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  readonly theme = inject(ThemeService);
  readonly ai = inject(AiStatusService);
  readonly auth = inject(AuthService);
  readonly initials = computed(() => (this.auth.user()?.displayName ?? '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase());

  readonly isMobile = toSignal(this.breakpoints.observe('(max-width: 960px)').pipe(map((r) => r.matches)), { initialValue: false });
  readonly collapsed = signal(false);
  private readonly container = viewChild(MatSidenavContainer);
  readonly opened = signal(true);
  readonly sideMode = computed(() => (this.isMobile() ? 'over' : 'side'));
  readonly sidenavOpen = computed(() => (this.isMobile() ? this.opened() && this.mobileOpen() : true));
  private readonly mobileOpen = signal(false);
  readonly reports = signal<ReportSummary[]>([]);
  askText = '';

  readonly groups: { title: string; items: NavItem[] }[] = [
    { title: 'Overview', items: [
      { label: 'Dashboard', icon: 'space_dashboard', link: '/dashboard' },
      { label: 'All Reports', icon: 'table_chart', link: '/reports' },
    ] },
    { title: 'AI', items: [
      { label: 'AI Assistant', icon: 'auto_awesome', link: '/assistant' },
      { label: 'Voice Search', icon: 'mic', link: '/voice' },
    ] },
    { title: 'Library', items: [
      { label: 'Saved Reports', icon: 'bookmarks', link: '/saved' },
      { label: 'Report History', icon: 'history', link: '/history' },
    ] },
    { title: 'Configure', items: [
      { label: 'Column Configuration', icon: 'view_column', link: '/columns' },
      { label: 'Chart settings', icon: 'insert_chart', link: '/chart-settings' },
      { label: 'Preferences', icon: 'tune', link: '/preferences' },
      { label: 'Settings', icon: 'settings', link: '/settings' },
    ] },
  ];

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => this.mobileOpen.set(false));
  }

  ngOnInit(): void {
    this.ai.load();
    this.api.reports().subscribe({ next: (r) => this.reports.set(r), error: () => this.reports.set([]) });
  }

  toggleNav(): void {
    if (this.isMobile()) this.mobileOpen.update((v) => !v);
    else {
      this.collapsed.update((v) => !v);
      // The sidebar width is animated with CSS, which the sidenav container does not observe: re-measure so the
      // page content fills the freed space (next frame covers reduced motion / no transition; transitionend the animation).
      requestAnimationFrame(() => requestAnimationFrame(() => this.syncContentMargin()));
    }
  }

  /** Recomputes the content offset from the sidebar's current width. */
  syncContentMargin(event?: TransitionEvent): void {
    if (event && (event.target !== event.currentTarget || event.propertyName !== 'width')) return;
    this.container()?.updateContentMargins();
  }

  closeMobile(): void { this.mobileOpen.set(false); }

  signOut(): void { this.auth.logout().subscribe(); }

  ask(): void {
    const text = this.askText.trim();
    if (!text) return;
    this.askText = '';
    this.router.navigate(['/assistant'], { queryParams: { q: text } });
  }
}
