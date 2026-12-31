import { io, type Socket } from 'socket.io-client';
import { getAccessToken, onTokenChange, refreshSession } from './api';
import { recordSample } from './clock';

const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL ?? '').replace(/\/$/, '');

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (socket) return socket;
  const s = io(SOCKET_URL || undefined, {
    // A function, so every (re)connect presents the newest access token.
    auth: (cb) => cb({ token: getAccessToken() ?? undefined }),
    transports: ['websocket', 'polling'],
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  });
  socket = s;

  s.on('connect', () => void syncOverSocket(s));
  s.on('connect_error', async (err: Error & { data?: { code?: string } }) => {
    if (err.data?.code === 'TOKEN_EXPIRED' || err.data?.code === 'UNAUTHORIZED') {
      await refreshSession();
      s.connect();
    }
  });
  onTokenChange((token) => {
    if (!s.connected) return;
    if (token) s.emit('auth:update', { token }, () => undefined);
    else {
      // Signed out: reconnect as an anonymous viewer.
      s.disconnect().connect();
    }
  });
  return s;
}

export async function syncOverSocket(s: Socket) {
  for (let i = 0; i < 3; i += 1) {
    const sentAt = Date.now();
    const res = await s.timeout(4000).emitWithAck('time:sync').catch(() => null);
    if (res && typeof res.serverTime === 'number') recordSample(res.serverTime, sentAt, Date.now());
  }
}

interface AckOk<T> {
  ok: true;
  result: T;
}
interface AckErr {
  ok: false;
  error: { code: string; message: string; details?: Record<string, unknown> | null };
}

export async function emitWithAck<T>(event: string, payload: unknown, timeoutMs = 8000): Promise<AckOk<T> | AckErr> {
  const s = getSocket();
  return (await s.timeout(timeoutMs).emitWithAck(event, payload)) as AckOk<T> | AckErr;
}
