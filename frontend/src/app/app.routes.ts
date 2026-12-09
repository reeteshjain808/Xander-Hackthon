import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth.service';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  { path: 'login', title: 'Sign in · Insight Reports', canActivate: [guestGuard], loadComponent: () => import('./auth/login.component').then((m) => m.LoginComponent) },
  {
    // Everything inside the application shell requires an authenticated session.
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', title: 'Dashboard · Insight Reports', loadComponent: () => import('./dashboard/dashboard.component').then((m) => m.DashboardComponent) },
      { path: 'reports', title: 'All Reports · Insight Reports', loadComponent: () => import('./reports/report-list.component').then((m) => m.ReportListComponent) },
      { path: 'reports/:reportId', title: 'Report · Insight Reports', loadComponent: () => import('./reports/report-detail.component').then((m) => m.ReportDetailComponent) },
      { path: 'assistant', title: 'AI Assistant · Insight Reports', loadComponent: () => import('./ai-assistant/ai-assistant.component').then((m) => m.AiAssistantComponent) },
      { path: 'voice', title: 'Voice Search · Insight Reports', loadComponent: () => import('./voice-search/voice-search.component').then((m) => m.VoiceSearchComponent) },
      { path: 'history', title: 'Report History · Insight Reports', loadComponent: () => import('./history/history.component').then((m) => m.HistoryComponent) },
      { path: 'saved', title: 'Saved Reports · Insight Reports', loadComponent: () => import('./saved-reports/saved-reports.component').then((m) => m.SavedReportsComponent) },
      { path: 'columns', title: 'Column Configuration · Insight Reports', loadComponent: () => import('./settings/column-config.component').then((m) => m.ColumnConfigComponent) },
      { path: 'preferences', title: 'Preferences · Insight Reports', loadComponent: () => import('./settings/preferences.component').then((m) => m.PreferencesComponent) },
      { path: 'chart-settings', title: 'Chart settings · Insight Reports', loadComponent: () => import('./settings/chart-settings.component').then((m) => m.ChartSettingsComponent) },
      { path: 'settings', title: 'Settings · Insight Reports', loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent) },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
