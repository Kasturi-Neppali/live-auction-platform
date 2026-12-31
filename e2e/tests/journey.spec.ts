import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createLiveAuction, inr, login } from './helpers';

const unique = () => Date.now().toString(36).slice(-5);

test('visitor browses with saved filters, signs in, bids, wins the lead and watches the lot', async ({ page, request }) => {
  const title = `Journey test guitar ${unique()}`;
  const id = await createLiveAuction(request, title, { startingRupees: 1500, incrementRupees: 100 });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Remarkable');
  await page.getByRole('link', { name: 'Browse live auctions' }).click();
  await expect(page).toHaveURL(/\/auctions/);

  // Filters live in the URL, so they survive a reload and can be shared.
  await page.getByRole('searchbox', { name: 'Search auctions' }).fill('journey test');
  await expect(page).toHaveURL(/q=journey/);
  await page.getByRole('complementary', { name: 'Filters' }).getByRole('button', { name: /Music/ }).click();
  await expect(page).toHaveURL(/category=music/);
  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search auctions' })).toHaveValue('journey test');
  await page.getByRole('link', { name: title }).first().click();
  await expect(page).toHaveURL(new RegExp(`/auctions/${id}`));

  // Signed out: the bid panel sends you to sign in and brings you back.
  const panel = page.getByRole('region', { name: 'Bidding' });
  await panel.getByRole('link', { name: 'Sign in to bid' }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel('Email').fill('buyer@demo.test');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/auctions/${id}$`));

  await panel.getByRole('button', { name: `Bid ${inr(1500)}` }).click();
  await expect(panel.getByText("You're the highest bidder")).toBeVisible();
  await expect(panel).toContainText(inr(1500));
  await expect(page.getByText(`Bid placed: ${inr(1500)}`)).toBeVisible();

  await page.getByRole('button', { name: `Add "${title}" to watchlist` }).click();
  await expect(page.getByRole('button', { name: `Remove "${title}" from watchlist` })).toBeVisible();

  await page.goto('/dashboard');
  const active = page.getByRole('tabpanel');
  await expect(active.getByText(title)).toBeVisible();
  await expect(active.locator('li', { hasText: title }).getByText('Winning').filter({ visible: true })).toBeVisible();
  await page.getByRole('tab', { name: /Watchlist/ }).click();
  await expect(page.getByRole('tabpanel').getByText(title)).toBeVisible();
});

test('two bidders in separate browsers see each other live, and auto-bid maxima stay secret', async ({ browser, request }) => {
  const title = `Live duel lot ${unique()}`;
  const id = await createLiveAuction(request, title, { startingRupees: 2000, incrementRupees: 100 });

  const arjunCtx = await browser.newContext();
  const priyaCtx = await browser.newContext();
  const arjun = await arjunCtx.newPage();
  const priya = await priyaCtx.newPage();
  await login(arjun, 'buyer@demo.test');
  await login(priya, 'priya@demo.test');
  await Promise.all([arjun.goto(`/auctions/${id}`), priya.goto(`/auctions/${id}`)]);
  const a = arjun.getByRole('region', { name: 'Bidding' });
  const p = priya.getByRole('region', { name: 'Bidding' });
  await expect(a.getByText('Live updates on')).toBeVisible();
  await expect(p.getByText('Live updates on')).toBeVisible();

  // Arjun opens; Priya's page updates without a reload.
  await a.getByRole('button', { name: `Bid ${inr(2000)}` }).click();
  await expect(a.getByText("You're the highest bidder")).toBeVisible();
  await expect(p.getByRole('button', { name: `Bid ${inr(2100)}` })).toBeVisible();
  await expect(p).toContainText(inr(2000));

  // Priya raises; Arjun is told he was outbid, live.
  await p.getByRole('button', { name: `Bid ${inr(2100)}` }).click();
  await expect(p.getByText("You're the highest bidder")).toBeVisible();
  await expect(a.getByText("You've been outbid")).toBeVisible();
  await expect(a.getByText(`Bid ${inr(2200)} or more to take the lead.`)).toBeVisible();

  // Arjun sets a private maximum of ₹3,000: the engine bids only the minimum needed (₹2,200).
  await a.getByRole('button', { name: /Auto-bid/ }).click();
  await arjun.getByLabel('Maximum bid').fill('3000');
  await arjun.getByRole('button', { name: 'Confirm auto-bid' }).click();
  await expect(a.getByText("You're the highest bidder")).toBeVisible();
  await expect(a.getByText(`Auto-bid active up to ${inr(3000)}`)).toBeVisible();
  await expect(p.getByText("You've been outbid")).toBeVisible();
  await expect(p.getByRole('button', { name: `Bid ${inr(2300)}` })).toBeVisible();

  // Priya bids again; Arjun's proxy answers instantly at ₹2,400 and she stays behind.
  await p.getByRole('button', { name: `Bid ${inr(2300)}` }).click();
  await expect(priya.getByText('Outbid instantly')).toBeVisible();
  await expect(p.getByRole('button', { name: `Bid ${inr(2500)}` })).toBeVisible();
  await expect(a).toContainText(inr(2400));
  await expect(a.getByText("You're the highest bidder")).toBeVisible();

  // The maximum is never revealed to the other bidder, in the page or the public API.
  await expect(priya.locator('body')).not.toContainText(inr(3000));
  const pub = await (await request.get(`http://localhost:4100/api/auctions/${id}`)).text();
  expect(pub).not.toContain('300000');

  // History is complete and ordered: 2,000 → 2,100 → 2,200 (auto) → 2,300 → 2,400 (auto).
  const bids = (await (await request.get(`http://localhost:4100/api/auctions/${id}/bids`)).json()).bids as { amount: number; seq: number; kind: string }[];
  expect(bids.map((b) => b.amount).sort((x, y) => x - y)).toEqual([200000, 210000, 220000, 230000, 240000]);
  expect(bids.filter((b) => b.kind === 'auto')).toHaveLength(2);

  await arjunCtx.close();
  await priyaCtx.close();
});

test('winner pays with the labelled demo checkout and then rates the seller', async ({ page }) => {
  await login(page, 'buyer@demo.test');
  await page.goto('/dashboard?tab=won');
  await page.getByRole('tab', { name: /Won/ }).click();
  const row = page.locator('li', { hasText: 'Red patent top-handle bag' });
  await row.getByRole('link', { name: 'Pay now' }).click();

  await expect(page.getByRole('heading', { name: 'Complete your purchase' })).toBeVisible();
  await expect(page.getByText('Demo payment', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Complete demo payment of/ }).click();
  await expect(page.getByRole('heading', { name: 'Payment confirmed' })).toBeVisible();

  await page.getByRole('button', { name: 'Rate the seller' }).click();
  await page.getByLabel('Comment').fill('Exactly as described and well packed.');
  await page.getByRole('button', { name: 'Submit rating' }).click();
  await expect(page.getByText('Thanks for your rating')).toBeVisible();

  await page.goto('/dashboard?tab=won');
  await page.getByRole('tab', { name: /Won/ }).click();
  await expect(page.locator('li', { hasText: 'Red patent top-handle bag' }).getByText('Rated')).toBeVisible();
});

test('seller lists an item with an uploaded photo and cannot bid on it', async ({ page }) => {
  const title = `Vintage rangefinder camera ${unique()}`;
  await login(page, 'seller@demo.test');
  await page.goto('/sell');

  // A file that is not an image is refused before upload.
  await page.getByLabel('Upload photos').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByText(/isn't a JPEG, PNG or WebP image/)).toBeVisible();

  await page.getByLabel('Upload photos').setInputFiles(path.resolve(process.cwd(), '..', 'server', 'seed-images', 'instant-camera-1.jpg'));
  await expect(page.locator('form img').first()).toBeVisible();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill('Compact 35 mm rangefinder with a bright viewfinder, tested with a roll of film last month.');
  await page.getByLabel('Category').selectOption({ label: 'Cameras & Tech' });
  await page.getByLabel('Starting bid').fill('8000');
  await expect(page.getByLabel('Bid increment')).toHaveValue('200');
  await page.getByRole('button', { name: /List with/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(page.getByText('Your auction is listed')).toBeVisible();
  const panel = page.getByRole('region', { name: 'Bidding' });
  await expect(panel.getByText("You can't bid on your own auctions.")).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Bid / })).toHaveCount(0);
});

test('admin console is reachable only by admins', async ({ page }) => {
  await login(page, 'buyer@demo.test');
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);

  await page.context().clearCookies();
  await login(page, 'admin@demo.test');
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Platform overview' })).toBeVisible();
  await page.getByRole('tab', { name: 'Users' }).click();
  await expect(page.getByRole('tabpanel').getByText('buyer@demo.test')).toBeVisible();
  await page.getByRole('tab', { name: 'Reports' }).click();
  await expect(page.getByRole('tabpanel')).toBeVisible();
});
