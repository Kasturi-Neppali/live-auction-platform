import { defineConfig, devices } from '@playwright/test';

const API_PORT = 4100;
const WEB_PORT = 4173;

/**
 * Boots the real stack: API on an in-memory MongoDB replica set (auto-seeded, demo mode on)
 * and the production client build served by `vite preview` (which proxies /api and /socket.io).
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'e2e', testIgnore: /visual\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    { name: 'visual', testMatch: /visual\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: 'npm run dev:e2e -w server',
      cwd: '..',
      url: `http://localhost:${API_PORT}/api/meta/health`,
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        MONGO_URI: '',
        DEMO_MODE: 'true',
        CLIENT_ORIGIN: `http://localhost:${WEB_PORT}`,
        PUBLIC_SERVER_URL: `http://localhost:${API_PORT}`,
        RATE_LIMIT_LOGIN_MAX: '1000',
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        JWT_ACCESS_SECRET: 'e2e-only-secret-value-that-is-at-least-32-chars',
      },
      stdout: 'pipe',
    },
    {
      command: 'npm run build -w client && npm run preview -w client',
      cwd: '..',
      url: `http://localhost:${WEB_PORT}`,
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
      env: { DEV_API_PROXY: `http://localhost:${API_PORT}` },
    },
  ],
});
