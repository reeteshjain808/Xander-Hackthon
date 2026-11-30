import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FormControl } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ok } from '../testing/fixtures';
import { AuthService } from '../core/auth.service';
import { LoginComponent, emailOrUserName } from './login.component';

const CONFIG = { adminContactEmail: 'admin@example.com', ssoEnabled: false, sessionHours: 8, rememberMeDays: 14, maxFailedAttempts: 5, lockoutMinutes: 15 };
const USER = { id: 1, userName: 'demo.user', displayName: 'Demo Analyst', email: 'demo.analyst@example.com', role: 'Analyst' };

async function setup(queryParams: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [LoginComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', children: [] }])],
  });
  const router = TestBed.inject(Router);
  await router.navigate(['/login'], { queryParams });
  const fixture = TestBed.createComponent(LoginComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne('/api/auth/config').flush(ok(CONFIG));
  await fixture.whenStable();
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const input = (name: string) => el.querySelector(`input[formcontrolname="${name}"]`) as HTMLInputElement;
  const type = async (name: string, value: string) => {
    const i = input(name);
    i.value = value;
    i.dispatchEvent(new Event('input'));
    i.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const submit = async () => {
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, http, router, el, input, type, submit, component: fixture.componentInstance };
}

describe('emailOrUserName validator', () => {
  it.each(['demo.user', 'user_01', 'demo.analyst@example.com', ''])('accepts %s', (v) => expect(emailOrUserName(new FormControl(v))).toBeNull());
  it.each(['ab', 'has space', 'bad@', 'bad@host', 'x<script>'])('rejects %s', (v) => expect(emailOrUserName(new FormControl(v))).toEqual({ emailOrUserName: true }));
});

describe('LoginComponent', () => {
  it('shows required-field messages and does not call the API for an empty form', async () => {
    const t = await setup();
    await t.submit();
    expect(t.el.textContent).toContain('Enter your email or user name.');
    expect(t.el.textContent).toContain('Enter your password.');
    t.http.expectNone('/api/auth/login');
  });

  it('flags an invalid email or user name', async () => {
    const t = await setup();
    await t.type('userNameOrEmail', 'bad@host');
    expect(t.el.textContent).toContain('Enter a valid email address or user name.');
  });

  it('toggles password visibility with an accessible button', async () => {
    const t = await setup();
    const toggle = t.el.querySelector('button[aria-label="Show password"]') as HTMLButtonElement;
    expect(t.input('password').type).toBe('password');
    toggle.click();
    t.fixture.detectChanges();
    expect(t.input('password').type).toBe('text');
    expect(toggle.getAttribute('aria-label')).toBe('Hide password');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('signs in with remember me, shows the loading state and navigates to the dashboard', async () => {
    const t = await setup();
    const nav = vi.spyOn(t.router, 'navigateByUrl');
    await t.type('userNameOrEmail', '  demo.user ');
    await t.type('password', 'secret-value');
    (t.el.querySelector('mat-checkbox input') as HTMLInputElement).click();
    await t.submit();

    expect(t.el.textContent).toContain('Signing in');
    expect((t.el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    const req = t.http.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ userNameOrEmail: 'demo.user', password: 'secret-value', rememberMe: true });
    req.flush(ok(USER));
    await t.fixture.whenStable();
    expect(TestBed.inject(AuthService).user()?.userName).toBe('demo.user');
    expect(nav).toHaveBeenCalledWith('/dashboard');
  });

  it('returns to a safe returnUrl but ignores external or protocol-relative ones', async () => {
    for (const [returnUrl, expected] of [['/reports/compliance', '/reports/compliance'], ['//evil.example', '/dashboard'], ['https://evil.example', '/dashboard'], ['/login', '/dashboard']]) {
      TestBed.resetTestingModule();
      const t = await setup({ returnUrl });
      const nav = vi.spyOn(t.router, 'navigateByUrl');
      await t.type('userNameOrEmail', 'demo.user');
      await t.type('password', 'x');
      await t.submit();
      t.http.expectOne('/api/auth/login').flush(ok(USER));
      await t.fixture.whenStable();
      expect(nav).toHaveBeenCalledWith(expected);
    }
  });

  it.each([
    [401, { success: false, message: 'Invalid email/user name or password.' }, 'Invalid email/user name or password.'],
    [423, { success: false, message: 'This account is temporarily locked after too many failed attempts.' }, 'temporarily locked'],
    [403, { success: false, message: 'This account is disabled. Contact your administrator.' }, 'disabled'],
    [429, null, 'Too many sign-in attempts'],
    [500, null, 'temporarily unavailable'],
  ])('shows a clear error for HTTP %s and clears the password', async (status, body, expected) => {
    const t = await setup();
    await t.type('userNameOrEmail', 'demo.user');
    await t.type('password', 'wrong');
    await t.submit();
    t.http.expectOne('/api/auth/login').flush(body, { status, statusText: 'x' });
    await t.fixture.whenStable();
    t.fixture.detectChanges();
    expect(t.el.querySelector('[role="alert"]')?.textContent).toContain(expected);
    expect(t.component.form.controls.password.value).toBe('');
    expect(t.component.submitting()).toBe(false);
    expect(TestBed.inject(AuthService).user()).toBeNull();
  });

  it('explains a network failure', async () => {
    const t = await setup();
    await t.type('userNameOrEmail', 'demo.user');
    await t.type('password', 'x');
    await t.submit();
    t.http.expectOne('/api/auth/login').error(new ProgressEvent('error'), { status: 0 });
    await t.fixture.whenStable();
    t.fixture.detectChanges();
    expect(t.el.querySelector('[role="alert"]')?.textContent).toContain('Cannot reach the sign-in service');
  });

  it('opens the forgot-password view with an administrator email link and returns to sign in', async () => {
    const t = await setup();
    await t.type('userNameOrEmail', 'demo.user');
    (Array.from(t.el.querySelectorAll('button')).find((b) => b.textContent?.includes('Forgot password')) as HTMLButtonElement).click();
    t.fixture.detectChanges();
    const mail = t.el.querySelector('a[href^="mailto:admin@example.com"]') as HTMLAnchorElement;
    expect(mail).toBeTruthy();
    expect(decodeURIComponent(mail.href)).toContain('password reset');
    expect(decodeURIComponent(mail.href)).toContain('Account: demo.user');
    expect(t.el.querySelector('form')).toBeNull();
    (Array.from(t.el.querySelectorAll('button')).find((b) => b.textContent?.includes('Back to sign in')) as HTMLButtonElement).click();
    t.fixture.detectChanges();
    expect(t.el.querySelector('form')).toBeTruthy();
  });

  it.each([['expired', 'Your session has ended'], ['signedout', 'signed out securely']])('shows the %s notice', async (reason, text) => {
    const t = await setup({ reason });
    expect(t.el.querySelector('.banner.info')?.textContent).toContain(text);
  });
});
