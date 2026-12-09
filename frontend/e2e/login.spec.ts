import { expect, Page, test } from '@playwright/test';
import { demoPassword } from './auth-helpers';

/** Login page and session handling against the real ASP.NET Core API (no mocks). Runs signed out. */

const consoleErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
};
const userField = (page: Page) => page.getByLabel('Email or user name');
const passwordField = (page: Page) => page.locator('input[formcontrolname="password"]');
const signIn = (page: Page) => page.getByRole('button', { name: /^Sign in/ });

async function login(page: Page, user: string, password: string, remember = false) {
  await userField(page).fill(user);
  await passwordField(page).fill(password);
  if (remember) await page.getByRole('checkbox', { name: 'Remember me' }).check();
  await signIn(page).click();
}

test.describe('Login & session', () => {
  test('root URL shows the login page with no console errors', async ({ page }) => {
    const errors = consoleErrors(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fdashboard$/); // "/" opens the dashboard, which requires sign-in
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    // The carousel rotates every 5 s, so check the slide that is shown and that slide 1 exists.
    await expect(page.locator('app-login-carousel .slide.active h1')).toBeVisible();
    await expect(page.locator('#login-slide-0 h1')).toContainText('Smarter Insurance.');
    await expect(page.locator('.ai-live')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });

  test('validation, password visibility and forgot-password flow', async ({ page }) => {
    await page.goto('/login');
    await signIn(page).click();
    await expect(page.getByText('Enter your email or user name.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();

    await userField(page).fill('bad@host');
    await userField(page).blur();
    await expect(page.getByText('Enter a valid email address or user name.')).toBeVisible();

    await passwordField(page).fill('abc');
    await expect(passwordField(page)).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(passwordField(page)).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(passwordField(page)).toHaveAttribute('type', 'password');

    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { name: /reset your password/i })).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]').first()).toBeVisible();
    await page.getByRole('button', { name: /Back to sign in/ }).click();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  });

  test('invalid credentials show a generic error and stay on the login page', async ({ page }) => {
    await page.goto('/login');
    await login(page, 'demo.manager', 'definitely-wrong-password');
    await expect(page.getByRole('alert')).toContainText('Invalid email/user name or password.');
    await expect(page).toHaveURL(/\/login/);
    await expect(passwordField(page)).toHaveValue('');
    expect((await page.context().cookies()).some((c) => c.name === 'rd.session')).toBe(false);
  });

  test('protected routes redirect to login, then return after signing in; logout ends the session', async ({ page }) => {
    await page.goto('/reports/compliance');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Freports%2Fcompliance/);
    const blocked = await page.request.get('/api/reports');
    expect(blocked.status()).toBe(401);

    await login(page, 'demo.manager', demoPassword());
    await expect(page).toHaveURL(/\/reports\/compliance$/);
    await expect(page.locator('h1')).toHaveText('Compliance Report');

    const cookie = (await page.context().cookies()).find((c) => c.name === 'rd.session')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
    expect(cookie.expires).toBe(-1); // not remembered -> browser-session cookie
    expect(await page.evaluate(() => document.cookie)).not.toContain('rd.session'); // invisible to JavaScript

    // Already signed in: the login page bounces to the dashboard.
    await page.goto('/login');
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole('button', { name: /Account menu|Demo Manager/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?reason=signedout/);
    await expect(page.getByText('You have signed out securely.')).toBeVisible();
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    expect((await page.request.get('/api/reports')).status()).toBe(401);
  });

  test('sign in with email and remember me keeps a persistent session', async ({ page }) => {
    await page.goto('/login');
    await login(page, 'demo.analyst@example.com', demoPassword(), true);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('button.kcard')).toHaveCount(5);
    const cookie = (await page.context().cookies()).find((c) => c.name === 'rd.session')!;
    const days = (cookie.expires * 1000 - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13);
    expect(days).toBeLessThanOrEqual(14.01);
  });

  test.describe('mobile', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test('mobile layout fits the screen and keeps the form usable', async ({ page }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
      await expect(page.locator('.ai-chip')).toBeVisible();
      await signIn(page).scrollIntoViewIfNeeded();
      await expect(signIn(page)).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  });
});
