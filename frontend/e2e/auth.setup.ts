import { expect, test as setup } from '@playwright/test';
import { demoPassword, STATE_FILE } from './auth-helpers';

/** Signs in once through the real API (via the dev-server proxy) and saves the session cookie for the app tests. */
setup('authenticate', async ({ request }) => {
  const res = await request.post('/api/auth/login', { data: { userNameOrEmail: 'demo.user', password: demoPassword(), rememberMe: false } });
  expect(res.status(), await res.text()).toBe(200);
  await request.storageState({ path: STATE_FILE });
});
