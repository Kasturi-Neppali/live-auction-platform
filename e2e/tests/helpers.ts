import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const PASSWORD = 'Demo@12345';
export const API = 'http://localhost:4100/api';

export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

export async function apiToken(request: APIRequestContext, email: string) {
  const res = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).accessToken as string;
}

/** Lists a fresh live auction as the demo seller so a test owns its whole bidding history. */
export async function createLiveAuction(request: APIRequestContext, title: string, opts: { startingRupees?: number; incrementRupees?: number; minutes?: number } = {}) {
  const token = await apiToken(request, 'seller@demo.test');
  const cats = (await (await request.get(`${API}/categories`)).json()).categories as { id: string; slug: string }[];
  const res = await request.post(`${API}/auctions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      title,
      description: 'A test lot created by the end-to-end suite to exercise live bidding.',
      categoryId: cats.find((c) => c.slug === 'music')!.id,
      condition: 'good',
      images: [{ url: '/seed-images/guitar-1.jpg' }],
      startingPrice: (opts.startingRupees ?? 1000) * 100,
      minIncrement: (opts.incrementRupees ?? 100) * 100,
      endTime: new Date(Date.now() + (opts.minutes ?? 30) * 60_000).toISOString(),
      publish: true,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).auction.id as string;
}

/** ₹1,234 the way the UI formats it (Indian grouping, no paise). */
export const inr = (rupees: number) => `₹${rupees.toLocaleString('en-IN')}`;
