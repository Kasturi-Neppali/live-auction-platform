import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Captures the main pages at mobile and desktop widths in both themes, and asserts there is no
 * horizontal overflow (the most common responsive bug). Images go to docs/screenshots.
 */
const OUT = path.resolve(process.cwd(), '..', 'docs', 'screenshots');
const sizes = [
  { name: 'mobile', width: 360, height: 780 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((t) => localStorage.setItem('lotwise-theme', t), theme);
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page should not scroll horizontally').toBeLessThanOrEqual(1);
}

async function featuredAuctionId(page: Page) {
  const res = await page.request.get('/api/auctions?status=live&sort=most_bids&limit=1');
  return (await res.json()).items[0].id as string;
}

test.beforeAll(() => fs.mkdirSync(OUT, { recursive: true }));

for (const theme of ['light', 'dark'] as const) {
  for (const size of sizes) {
    test(`pages render cleanly — ${size.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await setTheme(page, theme);
      const shot = async (name: string) => {
        await page.waitForLoadState('networkidle').catch(() => undefined);
        // Scroll through the page so lazy-loaded images below the fold are fetched before a full-page capture.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 60));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await page.waitForTimeout(600);
        await noHorizontalOverflow(page);
        await page.screenshot({ path: path.join(OUT, `${name}-${size.name}-${theme}.png`), fullPage: size.name === 'desktop' && name !== 'auction' });
      };

      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await shot('home');

      await page.goto('/auctions');
      await expect(page.getByText(/result/)).toBeVisible();
      await shot('browse');

      const id = await featuredAuctionId(page);
      await login(page, 'buyer@demo.test');
      await page.goto(`/auctions/${id}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await shot('auction');

      await page.goto('/dashboard');
      await expect(page.getByRole('tab', { name: /Active bids/ })).toBeVisible();
      await shot('buyer-dashboard');

      await page.goto('/login');
      await page.context().clearCookies();
      await login(page, 'seller@demo.test');
      await page.goto('/dashboard/selling');
      await expect(page.getByText('Revenue received').first()).toBeVisible();
      await shot('seller-dashboard');

      await page.context().clearCookies();
      await login(page, 'admin@demo.test');
      await page.goto('/admin');
      await expect(page.getByText('Bids per day')).toBeVisible();
      await shot('admin');
    });
  }
}
