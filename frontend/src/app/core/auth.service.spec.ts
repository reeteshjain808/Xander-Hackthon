import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { Observable, firstValueFrom } from 'rxjs';
import { ok } from '../testing/fixtures';
import { AuthService, authGuard, guestGuard, sessionInterceptor } from './auth.service';

const USER = { id: 3, userName: 'demo.admin', displayName: 'Demo Admin', email: 'demo.admin@example.com', role: 'Administrator' };

function setup() {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([sessionInterceptor])), provideHttpClientTesting(), provideRouter([{ path: '**', children: [] }])],
  });
  return { auth: TestBed.inject(AuthService), http: TestBed.inject(HttpTestingController), router: TestBed.inject(Router) };
}

const runGuard = (guard: typeof authGuard, url: string) =>
  TestBed.runInInjectionContext(() => guard({} as never, { url } as never)) as Observable<boolean | UrlTree>;

describe('AuthService and guards', () => {
  it('authGuard sends visitors without a session to the login page with a return URL', async () => {
    const t = setup();
    const result = firstValueFrom(runGuard(authGuard, '/reports/compliance'));
    t.http.expectOne('/api/auth/session').flush(ok({ authenticated: false }));
    expect(t.router.serializeUrl((await result) as UrlTree)).toBe('/login?returnUrl=%2Freports%2Fcompliance');
    expect(t.auth.isAuthenticated()).toBe(false);
  });

  it('authGuard allows a valid session and caches the user', async () => {
    const t = setup();
    const result = firstValueFrom(runGuard(authGuard, '/dashboard'));
    t.http.expectOne('/api/auth/session').flush(ok({ authenticated: true, user: USER }));
    expect(await result).toBe(true);
    expect(t.auth.isAdmin()).toBe(true);
    expect(await firstValueFrom(runGuard(authGuard, '/history'))).toBe(true);
    t.http.expectNone('/api/auth/session'); // cached
  });

  it('authGuard fails closed when the session check errors', async () => {
    const t = setup();
    const result = firstValueFrom(runGuard(authGuard, '/'));
    t.http.expectOne('/api/auth/session').flush(null, { status: 500, statusText: 'x' });
    expect(t.router.serializeUrl((await result) as UrlTree)).toBe('/login');
  });

  it('guestGuard redirects signed-in users away from the login page', async () => {
    const t = setup();
    t.auth.user.set(USER);
    expect(t.router.serializeUrl((await firstValueFrom(runGuard(guestGuard, '/login'))) as UrlTree)).toBe('/dashboard');
    t.auth.user.set(null);
    const r = firstValueFrom(runGuard(guestGuard, '/login'));
    t.http.expectOne('/api/auth/session').flush(ok({ authenticated: false }));
    expect(await r).toBe(true);
  });

  it('logout clears the user and returns to the login page even if the API call fails', async () => {
    const t = setup();
    const nav = vi.spyOn(t.router, 'navigate');
    t.auth.user.set(USER);
    t.auth.logout().subscribe();
    t.http.expectOne('/api/auth/logout').flush(null, { status: 0, statusText: 'offline' });
    expect(t.auth.user()).toBeNull();
    expect(nav).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'signedout' } });
  });

  it('the interceptor treats a 401 from a data endpoint as an expired session', async () => {
    const t = setup();
    await t.router.navigateByUrl('/reports/compliance');
    const nav = vi.spyOn(t.router, 'navigate');
    t.auth.user.set(USER);
    TestBed.inject(HttpClient).get('/api/reports').subscribe({ error: () => undefined });
    t.http.expectOne('/api/reports').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(t.auth.user()).toBeNull();
    expect(nav).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'expired', returnUrl: '/reports/compliance' } });
  });

  it('the interceptor leaves auth endpoint failures (e.g. wrong password) to the login form', () => {
    const t = setup();
    const nav = vi.spyOn(t.router, 'navigate');
    t.auth.login({ userNameOrEmail: 'demo.user', password: 'x', rememberMe: false }).subscribe({ error: () => undefined });
    t.http.expectOne('/api/auth/login').flush({ success: false, message: 'Invalid' }, { status: 401, statusText: 'Unauthorized' });
    expect(nav).not.toHaveBeenCalled();
  });
});
