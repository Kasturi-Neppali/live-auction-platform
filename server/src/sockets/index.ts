import type { Server as HttpServer } from 'node:http';
import { Types } from 'mongoose';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env.js';
import { assertBidAllowed } from '../middleware/rateLimit.js';
import { getAuctionDetail } from '../services/auction.service.js';
import { verifyAccessToken, type AccessClaims } from '../services/auth.service.js';
import { executeBidAction } from '../services/bidding/bidding.service.js';
import { bus } from '../services/events.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { MAX_PAISE } from '../utils/money.js';

interface SocketData {
  user: AccessClaims | null;
  exp: number;
}
type AppSocket = Socket<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>;
type Ack = (response: unknown) => void;

const room = (auctionId: string) => `auction:${auctionId}`;
const userRoom = (userId: string) => `user:${userId}`;

const auctionIdSchema = z.object({ auctionId: z.string().refine((v) => Types.ObjectId.isValid(v) && /^[a-f\d]{24}$/i.test(v)) });
const key = z.string().trim().min(8).max(100).regex(/^[\w-]+$/);
const paise = z.number().int().positive().max(MAX_PAISE);
const bidSchema = auctionIdSchema.extend({ amount: paise, idempotencyKey: key });
const autoSchema = auctionIdSchema.extend({ maxAmount: paise, idempotencyKey: key });
const cancelSchema = auctionIdSchema.extend({ idempotencyKey: key });

function toAckError(err: unknown) {
  if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message, details: err.details ?? null } };
  logger.error('socket handler error', { message: (err as Error)?.message });
  return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } };
}

function decode(token: unknown): { user: AccessClaims; exp: number } | null {
  if (typeof token !== 'string' || token.length === 0) return null;
  const user = verifyAccessToken(token);
  const [, payload] = token.split('.');
  const exp = (JSON.parse(Buffer.from(payload ?? '', 'base64url').toString('utf8')) as { exp?: number }).exp ?? 0;
  return { user, exp: exp * 1000 };
}

export function attachSockets(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: { origin: env.clientOrigins, credentials: true },
    pingInterval: 20_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 16_384,
  });

  // Authenticate during the handshake. Anonymous viewers may watch; only authenticated users may bid.
  io.use((socket, next) => {
    try {
      const decoded = decode(socket.handshake.auth?.token);
      (socket as AppSocket).data.user = decoded?.user ?? null;
      (socket as AppSocket).data.exp = decoded?.exp ?? 0;
      next();
    } catch (err) {
      const e = err as AppError;
      const error = new Error(e.code ?? 'UNAUTHORIZED') as Error & { data?: unknown };
      error.data = { code: e.code ?? 'UNAUTHORIZED' };
      next(error);
    }
  });

  const pendingViewerEmit = new Map<string, NodeJS.Timeout>();
  const emitViewers = (auctionId: string) => {
    if (pendingViewerEmit.has(auctionId)) return;
    pendingViewerEmit.set(
      auctionId,
      setTimeout(() => {
        pendingViewerEmit.delete(auctionId);
        const count = io.sockets.adapter.rooms.get(room(auctionId))?.size ?? 0;
        io.to(room(auctionId)).emit('auction:viewers', { auctionId, count });
      }, 250),
    );
  };

  const requireUser = (socket: AppSocket): AccessClaims => {
    const u = socket.data.user;
    if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in to bid.');
    if (socket.data.exp <= Date.now()) throw new AppError(401, 'TOKEN_EXPIRED', 'Your session expired.');
    return u;
  };

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AppSocket;
    if (socket.data.user) void socket.join(userRoom(socket.data.user.sub));

    socket.on('time:sync' as never, (ack: Ack) => {
      if (typeof ack === 'function') ack({ serverTime: Date.now() });
    });

    // Lets a long-lived socket adopt a refreshed access token without reconnecting.
    socket.on('auth:update' as never, (payload: { token?: string }, ack: Ack) => {
      try {
        const decoded = decode(payload?.token);
        if (!decoded) throw new AppError(401, 'UNAUTHORIZED', 'Missing token.');
        if (socket.data.user && socket.data.user.sub !== decoded.user.sub) void socket.leave(userRoom(socket.data.user.sub));
        socket.data.user = decoded.user;
        socket.data.exp = decoded.exp;
        void socket.join(userRoom(decoded.user.sub));
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('auction:join' as never, async (payload: unknown, ack: Ack) => {
      try {
        const { auctionId } = auctionIdSchema.parse(payload);
        await socket.join(room(auctionId));
        const detail = await getAuctionDetail(auctionId, socket.data.user?.sub);
        if (typeof ack === 'function') ack({ ok: true, ...detail });
        emitViewers(auctionId);
      } catch (err) {
        if (typeof ack === 'function') ack(toAckError(err instanceof z.ZodError ? new AppError(400, 'VALIDATION_ERROR', 'Invalid auction id.') : err));
      }
    });

    socket.on('auction:leave' as never, async (payload: unknown) => {
      const parsed = auctionIdSchema.safeParse(payload);
      if (!parsed.success) return;
      await socket.leave(room(parsed.data.auctionId));
      emitViewers(parsed.data.auctionId);
    });

    socket.on('bid:place' as never, async (payload: unknown, ack: Ack) => {
      try {
        const user = requireUser(socket);
        const body = bidSchema.parse(payload);
        assertBidAllowed(user.sub);
        const result = await executeBidAction({ kind: 'bid', auctionId: body.auctionId, userId: user.sub, amount: body.amount, idempotencyKey: body.idempotencyKey });
        if (typeof ack === 'function') ack({ ok: true, result });
      } catch (err) {
        if (typeof ack === 'function') ack(toAckError(err instanceof z.ZodError ? new AppError(400, 'VALIDATION_ERROR', 'Invalid bid.') : err));
      }
    });

    socket.on('autobid:set' as never, async (payload: unknown, ack: Ack) => {
      try {
        const user = requireUser(socket);
        const body = autoSchema.parse(payload);
        assertBidAllowed(user.sub);
        const result = await executeBidAction({ kind: 'auto', auctionId: body.auctionId, userId: user.sub, maxAmount: body.maxAmount, idempotencyKey: body.idempotencyKey });
        if (typeof ack === 'function') ack({ ok: true, result });
      } catch (err) {
        if (typeof ack === 'function') ack(toAckError(err instanceof z.ZodError ? new AppError(400, 'VALIDATION_ERROR', 'Invalid auto-bid.') : err));
      }
    });

    socket.on('autobid:cancel' as never, async (payload: unknown, ack: Ack) => {
      try {
        const user = requireUser(socket);
        const body = cancelSchema.parse(payload);
        const result = await executeBidAction({ kind: 'cancel_auto', auctionId: body.auctionId, userId: user.sub, idempotencyKey: body.idempotencyKey });
        if (typeof ack === 'function') ack({ ok: true, result });
      } catch (err) {
        if (typeof ack === 'function') ack(toAckError(err instanceof z.ZodError ? new AppError(400, 'VALIDATION_ERROR', 'Invalid request.') : err));
      }
    });

    socket.on('disconnecting', () => {
      for (const r of socket.rooms) {
        if (r.startsWith('auction:')) {
          const id = r.slice('auction:'.length);
          setImmediate(() => emitViewers(id));
        }
      }
    });
  });

  // Fan-out of committed state. Services emit only after their transactions commit.
  bus.on('auction:update', (ev) => io.to(room(ev.auctionId)).emit('auction:update', ev));
  bus.on('auction:closed', (ev) => io.to(room(ev.auctionId)).emit('auction:closed', ev));
  bus.on('auction:changed', (ev) => io.to(room(ev.auctionId)).emit('auction:changed', ev));
  bus.on('notification', (ev) => io.to(userRoom(ev.userId)).emit('notification:new', ev.notification));

  return io;
}
