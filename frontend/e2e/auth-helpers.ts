import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const STATE_FILE = 'e2e/.auth/demo-user.json';

/**
 * The demo accounts' password is configured on the API (Auth:DemoUserPassword), not in frontend code.
 * E2E reads it from the environment or from the API's development settings, so it is never hard-coded here.
 */
export function demoPassword(): string {
  const fromEnv = process.env['E2E_DEMO_PASSWORD'];
  if (fromEnv) return fromEnv;
  const file = resolve(__dirname, '../../backend/ReportingDashboard.API/appsettings.Development.json');
  const value = JSON.parse(readFileSync(file, 'utf8'))?.Auth?.DemoUserPassword;
  if (!value) throw new Error('Set E2E_DEMO_PASSWORD or Auth:DemoUserPassword in appsettings.Development.json');
  return value;
}
