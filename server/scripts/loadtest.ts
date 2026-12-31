/**
 * Load test for the bidding path.
 *
 *   npm run loadtest                       # boots its own server (in-memory MongoDB) in a child process
 *   npm run loadtest -- --target http://localhost:4000   # targets a running server (creates test users!)
 *
 * Options (env or --flag=value): users (100), auctions (5), duration (30 s), burst (50).
 *
 * Phase 1 — sustained: N authenticated Socket.IO clients spread over K auctions. Each one watches its
 *   room, and repeatedly bids its own view of the minimum (sometimes one increment above) after a
 *   short think time. Records ack latency per bid, outcome, and commit-to-delivery latency of the
 *   broadcasts every client receives.
 * Phase 2 — burst: B users fire one REST bid each at the same instant on a fresh auction.
 * Verification: for every auction, the full bid history is fetched and checked (contiguous sequence
 *   numbers, strictly rising amounts, price == highest bid, leader == last bidder, accepted acks ==
 *   stored bids).
 *
 * Every number written to docs/LOADTEST.md is measured in this run; nothing is estimated.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { io, type Socket } from 'socket.io-client';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const repoDir = path.resolve(serverDir, '..');

function opt(name: string, fallback: string): string {
  const flag = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (flag) return flag.slice(name.length + 3);
  const i = process.argv.indexOf(`--${name}`);
  if (i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) return process.argv[i + 1];
  return process.env[`LOADTEST_${name.toUpperCase()}`] ?? fallback;
}

const USERS = Number(opt('users', '100'));
const AUCTIONS = Number(opt('auctions', '5'));
const DURATION_S = Number(opt('duration', '30'));
const BURST = Number(opt('burst', '50'));
const TARGET = opt('target', '');
const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = TARGET ? TARGET.replace(/\/$/, '') : `http://localhost:${PORT}`;
const RUN = Date.now().toString(36);
const PASSWORD = 'LoadTest@12345';
const THINK_MS: [number, number] = [300, 1200];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

// ---------------------------------------------------------------- server lifecycle

let child: ChildProcess | null = null;
const childLog: string[] = [];

async function startServer() {
  child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(PORT),
      MONGO_URI: '',
      LOG_LEVEL: 'warn',
      DEMO_MODE: 'false',
      BCRYPT_ROUNDS: '10',
      // The per-user bid limit (20 per 10 s) would throttle simulated users who bid every ~0.3 s;
      // it is raised here so the test measures the bidding path, not the limiter.
      RATE_LIMIT_BID_MAX: '100000',
      RATE_LIMIT_LOGIN_MAX: '100000',
    },
  });
  const keep = (b: Buffer) => {
    childLog.push(b.toString());
    if (childLog.length > 200) childLog.shift();
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early:\n${childLog.join('')}`);
    try {
      const r = await fetch(`${BASE}/api/meta/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error(`Server did not become healthy:\n${childLog.join('')}`);
}

async function stopServer() {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((r) => child!.once('exit', r));
  child.send?.('shutdown');
  await Promise.race([exited, sleep(8000)]);
  if (child.exitCode === null) child.kill();
}

// ---------------------------------------------------------------- http helpers

async function http<T>(method: string, url: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Promise<{ status: number; json: T }> {
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as T };
}

interface Account { id: string; email: string; token: string }

async function register(label: string): Promise<Account> {
  const email = `${label}-${RUN}@loadtest.local`;
  const r = await http<{ accessToken: string; user: { id: string } }>('POST', '/auth/register', { name: `Load ${label}`, email, password: PASSWORD });
  if (r.status !== 201) throw new Error(`register ${email} failed: ${r.status} ${JSON.stringify(r.json)}`);
  return { id: r.json.user.id, email, token: r.json.accessToken };
}

async function inBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function createAuction(seller: Account, categoryId: string, title: string, startingPaise: number, incPaise: number) {
  const r = await http<{ auction: { id: string } }>('POST', '/auctions', {
    title,
    description: 'Synthetic lot created by the load test to exercise concurrent bidding.',
    categoryId,
    condition: 'good',
    images: [{ url: '/seed-images/vinyl-1.jpg' }],
    startingPrice: startingPaise,
    minIncrement: incPaise,
    endTime: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    publish: true,
  }, seller.token);
  if (r.status !== 201) throw new Error(`create auction failed: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.auction.id;
}

// ---------------------------------------------------------------- stats

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : NaN);
function summary(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return { count: s.length, mean, p50: pct(s, 50), p95: pct(s, 95), p99: pct(s, 99), max: s[s.length - 1] ?? NaN };
}
const ms = (n: number) => (Number.isFinite(n) ? `${n.toFixed(1)} ms` : '—');

// ---------------------------------------------------------------- phase 1: sustained socket bidding

interface View { minNextBid: number; version: number; leaderId: string | null; increment: number }
interface Ack { ok: boolean; result?: { isLeader: boolean; currentPrice: number; minNextBid: number; newBids: unknown[] }; error?: { code: string; details?: { reason?: string } | null } }

const outcomes = new Map<string, number>();
const count = (k: string) => outcomes.set(k, (outcomes.get(k) ?? 0) + 1);
const bidLatency: number[] = [];
const acceptedLatency: number[] = [];
const deliveryLatency: number[] = [];
const acceptedBidsPerAuction = new Map<string, number>();
let connectFailures = 0;

async function bidder(user: Account, auctionId: string, increment: number, endAt: number) {
  const socket: Socket = io(BASE, { transports: ['websocket'], auth: { token: user.token }, reconnection: false, timeout: 15_000 });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
  } catch {
    connectFailures += 1;
    socket.close();
    return;
  }
  const view: View = { minNextBid: 0, version: -1, leaderId: null, increment };
  socket.on('auction:update', (ev: { auctionId: string; minNextBid: number; version: number; leader: { id: string } | null; serverTime: string }) => {
    deliveryLatency.push(Date.now() - Date.parse(ev.serverTime));
    if (ev.auctionId === auctionId && ev.version > view.version) Object.assign(view, { minNextBid: ev.minNextBid, version: ev.version, leaderId: ev.leader?.id ?? null });
  });
  const joined = (await socket.timeout(15_000).emitWithAck('auction:join', { auctionId })) as { ok: boolean; auction: { minNextBid: number; version: number; leader: { id: string } | null } };
  if (!joined.ok) throw new Error('join failed');
  if (joined.auction.version > view.version) Object.assign(view, { minNextBid: joined.auction.minNextBid, version: joined.auction.version, leaderId: joined.auction.leader?.id ?? null });

  await sleep(rand(0, THINK_MS[1]));
  while (Date.now() < endAt) {
    if (view.leaderId === user.id) {
      await sleep(rand(...THINK_MS));
      continue;
    }
    const amount = view.minNextBid + (Math.random() < 0.3 ? view.increment : 0);
    const t0 = performance.now();
    try {
      const ack = (await socket.timeout(15_000).emitWithAck('bid:place', { auctionId, amount, idempotencyKey: randomUUID() })) as Ack;
      const dt = performance.now() - t0;
      bidLatency.push(dt);
      if (ack.ok && ack.result) {
        acceptedLatency.push(dt);
        count(ack.result.isLeader ? 'accepted (leading)' : 'accepted (outbid at once)');
        acceptedBidsPerAuction.set(auctionId, (acceptedBidsPerAuction.get(auctionId) ?? 0) + ack.result.newBids.length);
        if (ack.result.isLeader) Object.assign(view, { leaderId: user.id, minNextBid: ack.result.minNextBid });
      } else {
        count(`rejected: ${ack.error?.details?.reason ?? ack.error?.code ?? 'unknown'}`);
      }
    } catch {
      bidLatency.push(performance.now() - t0);
      count('error: ack timeout');
    }
    await sleep(rand(...THINK_MS));
  }
  socket.close();
}

// ---------------------------------------------------------------- verification

interface PublicBid { id: string; seq: number; amount: number; bidder: { id: string } }
async function verifyAuction(auctionId: string, expectedBids?: number) {
  const detail = await http<{ auction: { currentPrice: number; bidCount: number; leader: { id: string } | null } }>('GET', `/auctions/${auctionId}`);
  const all: PublicBid[] = [];
  let before: number | undefined;
  for (;;) {
    const page = await http<{ bids: PublicBid[] }>('GET', `/auctions/${auctionId}/bids?limit=100${before ? `&before=${before}` : ''}`);
    all.push(...page.json.bids);
    if (page.json.bids.length < 100) break;
    before = Math.min(...page.json.bids.map((b) => b.seq));
  }
  const bySeq = [...all].sort((a, b) => a.seq - b.seq);
  const problems: string[] = [];
  const a = detail.json.auction;
  if (new Set(all.map((b) => b.id)).size !== all.length) problems.push('duplicate bid ids');
  if (bySeq.some((b, i) => b.seq !== i + 1)) problems.push('sequence numbers are not contiguous');
  if (bySeq.some((b, i) => i > 0 && b.amount <= bySeq[i - 1].amount)) problems.push('amounts not strictly rising');
  if (all.length !== a.bidCount) problems.push(`stored bids ${all.length} != bidCount ${a.bidCount}`);
  const top = bySeq[bySeq.length - 1];
  if (top && top.amount !== a.currentPrice) problems.push(`price ${a.currentPrice} != highest bid ${top.amount}`);
  if (top && top.bidder.id !== a.leader?.id) problems.push('leader is not the highest bidder');
  if (expectedBids !== undefined && expectedBids !== all.length) problems.push(`accepted acks produced ${expectedBids} bids but ${all.length} are stored`);
  return { bids: all.length, price: a.currentPrice, problems };
}

// ---------------------------------------------------------------- main

async function main() {
  const startedAt = new Date();
  if (!TARGET) {
    console.log(`Starting server on :${PORT} (in-memory MongoDB replica set)…`);
    await startServer();
  } else {
    console.log(`Targeting ${BASE}. Test users and auctions will be created there.`);
  }

  const cats = (await http<{ categories: { id: string }[] }>('GET', '/categories')).json.categories;
  if (!cats.length) throw new Error('No categories on the target server.');
  console.log(`Registering 1 seller + ${Math.max(USERS, BURST)} bidders…`);
  const seller = await register('seller');
  const bidders = await inBatches(Array.from({ length: Math.max(USERS, BURST) }, (_, i) => `bidder${i}`), 20, register);

  const INCREMENT = 10_000; // ₹100
  const auctionIds = await inBatches(Array.from({ length: AUCTIONS }, (_, i) => i), 5, (i) => createAuction(seller, cats[i % cats.length].id, `Load test lot ${i + 1} (${RUN})`, 100_000, INCREMENT));

  console.log(`Phase 1: ${USERS} socket bidders over ${AUCTIONS} auctions for ${DURATION_S}s…`);
  const endAt = Date.now() + DURATION_S * 1000;
  const t1 = performance.now();
  await Promise.all(bidders.slice(0, USERS).map((u, i) => bidder(u, auctionIds[i % AUCTIONS], INCREMENT, endAt)));
  const phase1Seconds = (performance.now() - t1) / 1000;

  console.log(`Phase 2: ${BURST} simultaneous REST bids on one auction…`);
  const burstId = await createAuction(seller, cats[0].id, `Burst lot (${RUN})`, 100_000, INCREMENT);
  const burstLatency: number[] = [];
  const burstOutcomes = new Map<string, number>();
  let burstAcceptedBids = 0;
  await Promise.all(
    bidders.slice(0, BURST).map(async (u, i) => {
      const t0 = performance.now();
      const r = await http<{ newBids?: unknown[]; error?: { code: string; details?: { reason?: string } } }>('POST', `/auctions/${burstId}/bids`, { amount: 100_000 + i * INCREMENT }, u.token, { 'Idempotency-Key': randomUUID() });
      burstLatency.push(performance.now() - t0);
      const k = r.status === 200 || r.status === 201 ? 'accepted' : `rejected: ${r.json.error?.details?.reason ?? r.json.error?.code ?? r.status}`;
      if (k === 'accepted') burstAcceptedBids += r.json.newBids?.length ?? 1;
      burstOutcomes.set(k, (burstOutcomes.get(k) ?? 0) + 1);
    }),
  );

  console.log('Verifying stored bid histories…');
  await sleep(500);
  const checks = await Promise.all(auctionIds.map(async (id) => ({ id, ...(await verifyAuction(id, acceptedBidsPerAuction.get(id) ?? 0)) })));
  const burstCheck = await verifyAuction(burstId, burstAcceptedBids);

  // ------------------------------------------------------------ report
  const lat = summary(bidLatency);
  const acc = summary(acceptedLatency);
  const del = summary(deliveryLatency);
  const burst = summary(burstLatency);
  const attempts = bidLatency.length;
  const accepted = [...outcomes].filter(([k]) => k.startsWith('accepted')).reduce((s, [, v]) => s + v, 0);
  const errors = [...outcomes].filter(([k]) => k.startsWith('error')).reduce((s, [, v]) => s + v, 0);
  const allProblems = [...checks.flatMap((c) => c.problems.map((p) => `${c.id}: ${p}`)), ...burstCheck.problems.map((p) => `burst: ${p}`)];

  const cpu = os.cpus()[0]?.model.trim() ?? 'unknown CPU';
  const md = `# Load test results

Generated by \`npm run loadtest\` (server/scripts/loadtest.ts) on ${startedAt.toISOString()}.
Every figure below was measured in that run.

**Machine:** ${cpu}, ${os.cpus().length} logical cores, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB RAM, ${os.type()} ${os.release()}, Node ${process.version}
**Server:** ${TARGET ? BASE : 'local child process, in-memory MongoDB 7 replica set (mongodb-memory-server) on the same machine'}
**Note:** the load generator, API and database all ran on one machine, so they competed for the same CPU. The per-user bid rate limit was raised for the run${TARGET ? ' (if the target allows it)' : ''}.

## Phase 1 — sustained live bidding over WebSockets

${USERS} authenticated Socket.IO clients, ${AUCTIONS} auctions (${Math.round(USERS / AUCTIONS)} bidders per room), ${DURATION_S} s, think time ${THINK_MS[0]}–${THINK_MS[1]} ms. Each client bids its own (possibly stale) view of the minimum, so many bids lose races by design.

| Metric | Value |
| --- | --- |
| Socket connections that failed | ${connectFailures} |
| Bid attempts | ${attempts} (${(attempts / phase1Seconds).toFixed(1)} per second) |
| Accepted | ${accepted} (${((accepted / (attempts || 1)) * 100).toFixed(1)}%) |
| Errors (timeouts / 5xx) | ${errors} |
| Ack latency, all bids | p50 ${ms(lat.p50)} · p95 ${ms(lat.p95)} · p99 ${ms(lat.p99)} · max ${ms(lat.max)} |
| Ack latency, accepted bids | p50 ${ms(acc.p50)} · p95 ${ms(acc.p95)} · p99 ${ms(acc.p99)} |
| Commit → broadcast received by each client (${del.count} deliveries; same clock, 1 ms resolution) | p50 ${ms(del.p50)} · p95 ${ms(del.p95)} · p99 ${ms(del.p99)} |

Outcomes:

| Outcome | Count |
| --- | --- |
${[...outcomes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}

\`BID_TOO_LOW\` means another bidder's commit landed first and raised the minimum — the expected result of a race, returned to the client with the new minimum.

## Phase 2 — burst of ${BURST} simultaneous REST bids on one auction

| Metric | Value |
| --- | --- |
| Latency | p50 ${ms(burst.p50)} · p95 ${ms(burst.p95)} · p99 ${ms(burst.p99)} · max ${ms(burst.max)} |
${[...burstOutcomes].map(([k, v]) => `| ${k} | ${v} |`).join('\n')}
| Final price | ₹${(burstCheck.price / 100).toLocaleString('en-IN')} after ${burstCheck.bids} stored bids |

## Consistency checks

For each auction: contiguous sequence numbers, no duplicate bids, strictly rising amounts, current price equals the highest stored bid, leader equals that bidder, and the bids reported as accepted to clients equal the bids stored.

| Auction | Stored bids | Final price | Result |
| --- | --- | --- | --- |
${checks.map((c, i) => `| Lot ${i + 1} | ${c.bids} | ₹${(c.price / 100).toLocaleString('en-IN')} | ${c.problems.length ? c.problems.join('; ') : 'consistent'} |`).join('\n')}
| Burst lot | ${burstCheck.bids} | ₹${(burstCheck.price / 100).toLocaleString('en-IN')} | ${burstCheck.problems.length ? burstCheck.problems.join('; ') : 'consistent'} |

**Overall: ${allProblems.length === 0 ? 'all consistency checks passed' : `${allProblems.length} problem(s) found`}.**
`;
  const out = path.join(repoDir, 'docs', 'LOADTEST.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, md);
  console.log(md);
  console.log(`Written to ${out}`);
  if (allProblems.length) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void stopServer());
