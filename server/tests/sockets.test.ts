import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachSockets } from '../src/sockets/index.js';
import { app, connectTestDb, createLiveAuction, createUser, disconnectTestDb, key } from './helpers.js';

let server: http.Server;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  await connectTestDb('sockets');
  server = http.createServer(app);
  attachSockets(server);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await new Promise((r) => server.close(r));
  await disconnectTestDb();
});

function client(token?: string): Promise<Socket> {
  const s = connect(url, { auth: token ? { token } : {}, transports: ['websocket'], forceNew: true });
  sockets.push(s);
  return new Promise((resolve, reject) => {
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}
const emit = <T>(s: Socket, ev: string, payload?: unknown) =>
  new Promise<T>((resolve) => (payload === undefined ? s.emit(ev, resolve) : s.emit(ev, payload, resolve)));

describe('socket.io realtime', () => {
  it('rejects a handshake with an invalid token', async () => {
    await expect(client('not-a-jwt')).rejects.toBeTruthy();
  });

  it('joins a room, receives state + server time, and sees bids from other users instantly', async () => {
    const seller = await createUser();
    const alice = await createUser();
    const a = await createLiveAuction(seller.id);
    const watcher = await client();
    const bidder = await client(alice.token);

    const joined = await emit<{ ok: boolean; auction: { id: string }; serverTime: string }>(watcher, 'auction:join', { auctionId: String(a._id) });
    expect(joined.ok).toBe(true);
    expect(joined.auction.id).toBe(String(a._id));
    expect(Date.parse(joined.serverTime)).toBeGreaterThan(0);
    await emit(bidder, 'auction:join', { auctionId: String(a._id) });

    const update = new Promise<{ currentPrice: number; newBids: unknown[] }>((r) => watcher.once('auction:update', r));
    const ack = await emit<{ ok: boolean; result: { currentPrice: number } }>(bidder, 'bid:place', { auctionId: String(a._id), amount: 10_000, idempotencyKey: key() });
    expect(ack.ok).toBe(true);
    const ev = await update;
    expect(ev.currentPrice).toBe(10_000);
    expect(ev.newBids).toHaveLength(1);
  });

  it('broadcasts viewer counts', async () => {
    const seller = await createUser();
    const a = await createLiveAuction(seller.id);
    const s1 = await client();
    const s2 = await client();
    await emit(s1, 'auction:join', { auctionId: String(a._id) });
    const counted = new Promise<{ count: number }>((r) => s1.on('auction:viewers', (v: { count: number }) => v.count === 2 && r(v)));
    await emit(s2, 'auction:join', { auctionId: String(a._id) });
    expect((await counted).count).toBe(2);
  });

  it('anonymous sockets cannot bid; owners cannot bid on their own auctions', async () => {
    const seller = await createUser();
    const a = await createLiveAuction(seller.id);
    const anon = await client();
    const r1 = await emit<{ ok: boolean; error: { code: string } }>(anon, 'bid:place', { auctionId: String(a._id), amount: 10_000, idempotencyKey: key() });
    expect(r1.ok).toBe(false);
    expect(r1.error.code).toBe('UNAUTHORIZED');
    const own = await client(seller.token);
    const r2 = await emit<{ ok: boolean; error: { details: { reason: string } } }>(own, 'bid:place', { auctionId: String(a._id), amount: 10_000, idempotencyKey: key() });
    expect(r2.error.details.reason).toBe('OWN_AUCTION');
  });

  it('answers time sync pings with the server clock', async () => {
    const s = await client();
    const before = Date.now();
    const { serverTime } = await emit<{ serverTime: number }>(s, 'time:sync');
    expect(Math.abs(serverTime - before)).toBeLessThan(5_000);
  });
});
