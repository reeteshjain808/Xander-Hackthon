import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, shareReplay, tap, throwError } from 'rxjs';
import { ApiResponse } from './models';

export interface AuthUser {
  id: number;
  userName: string;
  displayName: string;
  email: string;
  role: string;
  lastLoginUtc?: string;
}

export interface AuthConfig {
  adminContactEmail: string;
  ssoEnabled: boolean;
  sessionHours: number;
  rememberMeDays: number;
  maxFailedAttempts: number;
  lockoutMinutes: number;
}

export interface LoginRequest {
  userNameOrEmail: string;
  password: string;
  rememberMe: boolean;
}

/**
 * Session state. The session itself is an HttpOnly cookie set by the API, so nothing secret is stored in the browser;
 * this service only remembers who is signed in for the UI.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly user = signal<AuthUser | null>(null);
  readonly isAuthenticated = computed(() => this.user() !== null);
  readonly isAdmin = computed(() => this.user()?.role === 'Administrator');
  private check$: Observable<boolean> | null = null;

  /** Resolves whether a valid session exists (cached until sign-in/out). */
  ensureSession(): Observable<boolean> {
    if (this.user()) return of(true);
    this.check$ ??= this.http.get<ApiResponse<{ authenticated: boolean; user?: AuthUser }>>('/api/auth/session').pipe(
      map((r) => (r.data?.authenticated ? r.data.user ?? null : null)),
      tap((u) => this.user.set(u)),
      map((u) => !!u),
      catchError(() => of(false)),
      finalize(() => (this.check$ = null)),
      shareReplay(1),
    );
    return this.check$;
  }

  login(request: LoginRequest): Observable<AuthUser> {
    return this.http.post<ApiResponse<AuthUser>>('/api/auth/login', request).pipe(
      map((r) => r.data!),
      tap((u) => this.user.set(u)),
    );
  }

  logout(): Observable<unknown> {
    return this.http.post('/api/auth/logout', {}).pipe(
      catchError(() => of(null)),
      tap(() => {
        this.user.set(null);
        this.router.navigate(['/login'], { queryParams: { reason: 'signedout' } });
      }),
    );
  }

  config(): Observable<AuthConfig> {
    return this.http.get<ApiResponse<AuthConfig>>('/api/auth/config').pipe(map((r) => r.data!));
  }

  /** Called when the API reports the session is gone (expired, signed out elsewhere, account disabled). */
  sessionExpired(): void {
    if (!this.user() && this.router.url.startsWith('/login')) return;
    this.user.set(null);
    const returnUrl = this.router.url.startsWith('/login') ? undefined : this.router.url;
    this.router.navigate(['/login'], { queryParams: { reason: 'expired', returnUrl } });
  }
}

/** Translates sign-in failures into user-facing messages. */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const msg = err.error && typeof err.error === 'object' && 'message' in err.error ? String(err.error.message) : null;
    switch (err.status) {
      case 0: return 'Cannot reach the sign-in service. Check your connection or try again shortly.';
      case 400: return msg ?? 'Please complete the sign-in form.';
      case 401: return msg ?? 'Invalid email/user name or password.';
      case 403: return msg ?? 'This account is disabled. Contact your administrator.';
      case 423: return msg ?? 'This account is temporarily locked. Try again later.';
      case 429: return 'Too many sign-in attempts from this device. Please wait a minute and try again.';
      default: return 'Sign-in is temporarily unavailable. Please try again.';
    }
  }
  return 'Something went wrong. Please try again.';
}

/** Protects application routes: unauthenticated users are sent to the login page with a return URL. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.ensureSession().pipe(
    map((ok) => (ok ? true : router.createUrlTree(['/login'], { queryParams: state.url && state.url !== '/' ? { returnUrl: state.url } : {} }))),
  );
};

/** Keeps signed-in users away from the login page. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.ensureSession().pipe(map((ok) => (ok ? router.createUrlTree(['/dashboard']) : true)));
};

/** A 401 from any data endpoint means the session ended: return to the login page. */
export const sessionInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && !req.url.includes('/api/auth/')) auth.sessionExpired();
      return throwError(() => err);
    }),
  );
};
