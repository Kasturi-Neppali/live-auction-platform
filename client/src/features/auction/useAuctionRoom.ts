import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { api, ApiError, newIdempotencyKey } from '@/lib/api';
import { recordSample } from '@/lib/clock';
import { getSocket } from '@/lib/socket';
import type { AuctionClosedEvent, AuctionRoomData, AuctionUpdateEvent, Bid, BidActionResult } from '@/lib/types';

export const auctionKey = (id: string, userId?: string) => ['auction', id, userId ?? 'anon'];
const MAX_BIDS_IN_VIEW = 60;

function mergeBids(existing: Bid[], incoming: Bid[]): Bid[] {
  const seen = new Set(existing.map((b) => b.id));
  const fresh = incoming.filter((b) => !seen.has(b.id));
  if (fresh.length === 0) return existing;
  return [...fresh, ...existing].sort((a, b) => b.seq - a.seq).slice(0, MAX_BIDS_IN_VIEW);
}

/** Applies a committed broadcast. Stale or out-of-order events (older version) are ignored. */
export function applyUpdate(old: AuctionRoomData | undefined, ev: AuctionUpdateEvent, myId?: string): AuctionRoomData | undefined {
  if (!old) return old;
  if (ev.version <= old.auction.version) return { ...old, bids: mergeBids(old.bids, ev.newBids) };
  const iLead = Boolean(myId && ev.leader?.id === myId);
  return {
    ...old,
    auction: {
      ...old.auction,
      currentPrice: ev.currentPrice,
      bidCount: ev.bidCount,
      minNextBid: ev.minNextBid,
      leader: ev.leader,
      endTime: ev.endTime,
      extensionCount: ev.extensionCount,
      status: ev.status,
      reserveMet: ev.reserveMet,
      version: ev.version,
    },
    bids: mergeBids(old.bids, ev.newBids),
    viewer: old.viewer
      ? {
          ...old.viewer,
          isLeader: iLead,
          hasBid: old.viewer.hasBid || ev.newBids.some((b) => b.bidder.id === myId),
          // Non-leading auto-bids are exhausted by the server whenever someone else takes the lead.
          myAutoBid: old.viewer.myAutoBid && !iLead ? { ...old.viewer.myAutoBid, active: false } : old.viewer.myAutoBid,
        }
      : old.viewer,
  };
}

function applyResult(qc: QueryClient, key: unknown[], r: BidActionResult, myId: string) {
  qc.setQueryData<AuctionRoomData>(key, (old) => {
    if (!old) return old;
    const newer = r.bidCount >= old.auction.bidCount;
    return {
      ...old,
      auction: newer
        ? { ...old.auction, currentPrice: r.currentPrice, bidCount: r.bidCount, minNextBid: r.minNextBid, endTime: r.endTime, leader: r.isLeader ? { id: myId, alias: 'You' } : old.auction.leader }
        : old.auction,
      bids: mergeBids(old.bids, r.newBids),
      viewer: old.viewer ? { ...old.viewer, isLeader: newer ? r.isLeader : old.viewer.isLeader, hasBid: old.viewer.hasBid || r.action === 'bid' || r.newBids.some((b) => b.bidder.id === myId), myAutoBid: r.myAutoBid } : old.viewer,
    };
  });
}

export type ConnectionState = 'connecting' | 'live' | 'reconnecting';

export function useAuctionRoom(id: string, opts: { onClosed?: (ev: AuctionClosedEvent) => void; onExtended?: () => void; onOutbid?: () => void } = {}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = auctionKey(id, user?.id);
  const keyRef = useRef(key);
  keyRef.current = key;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const query = useQuery({ queryKey: key, queryFn: () => api<AuctionRoomData>(`/auctions/${id}`), enabled: Boolean(id) });
  const [viewers, setViewers] = useState<number | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('connecting');

  useEffect(() => {
    if (!id) return;
    const s = getSocket();
    let disposed = false;
    let hadConnection = false;

    const join = async () => {
      const sentAt = Date.now();
      const res = (await s.timeout(8000).emitWithAck('auction:join', { auctionId: id }).catch(() => null)) as (AuctionRoomData & { ok: boolean }) | null;
      if (disposed || !res?.ok) return;
      recordSample(Date.parse(res.serverTime), sentAt, Date.now());
      qc.setQueryData<AuctionRoomData>(keyRef.current, (old) => ({ auction: res.auction, bids: res.bids, viewer: res.viewer ?? old?.viewer ?? null, serverTime: res.serverTime }));
      setConnection('live');
    };
    const onConnect = () => {
      // Reconnected: the room state may have moved on while we were away — re-join (fresh snapshot) and refetch.
      if (hadConnection) void qc.invalidateQueries({ queryKey: keyRef.current });
      hadConnection = true;
      void join();
    };
    const onDisconnect = () => setConnection('reconnecting');
    const onUpdate = (ev: AuctionUpdateEvent) => {
      if (ev.auctionId !== id) return;
      const before = qc.getQueryData<AuctionRoomData>(keyRef.current);
      qc.setQueryData<AuctionRoomData>(keyRef.current, (old) => applyUpdate(old, ev, user?.id));
      if (ev.extended) optsRef.current.onExtended?.();
      if (user && before?.viewer?.isLeader && ev.leader?.id !== user.id) optsRef.current.onOutbid?.();
    };
    const onClosed = (ev: AuctionClosedEvent) => {
      if (ev.auctionId !== id) return;
      void qc.invalidateQueries({ queryKey: keyRef.current });
      optsRef.current.onClosed?.(ev);
    };
    const onChanged = (ev: { auctionId: string }) => ev.auctionId === id && void qc.invalidateQueries({ queryKey: keyRef.current });
    const onViewers = (ev: { auctionId: string; count: number }) => ev.auctionId === id && setViewers(ev.count);

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('auction:update', onUpdate);
    s.on('auction:closed', onClosed);
    s.on('auction:changed', onChanged);
    s.on('auction:viewers', onViewers);
    if (s.connected) {
      hadConnection = true;
      void join();
    }

    return () => {
      disposed = true;
      s.emit('auction:leave', { auctionId: id });
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('auction:update', onUpdate);
      s.off('auction:closed', onClosed);
      s.off('auction:changed', onChanged);
      s.off('auction:viewers', onViewers);
    };
  }, [id, qc, user]);

  /**
   * Sends a bid action. One idempotency key per user intent: if the socket times out we retry
   * over REST with the SAME key, so the server can never record the bid twice.
   */
  const send = useCallback(
    async (event: 'bid:place' | 'autobid:set' | 'autobid:cancel', payload: Record<string, unknown>): Promise<BidActionResult> => {
      if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in to bid.');
      const idempotencyKey = newIdempotencyKey();
      const body = { auctionId: id, ...payload, idempotencyKey };
      const s = getSocket();
      let result: BidActionResult | null = null;
      if (s.connected) {
        const ack = (await s
          .timeout(6000)
          .emitWithAck(event, body)
          .catch(() => null)) as { ok: true; result: BidActionResult } | { ok: false; error: { code: string; message: string; details?: Record<string, unknown> } } | null;
        if (ack?.ok) result = ack.result;
        else if (ack && !ack.ok && ack.error.code !== 'TOKEN_EXPIRED' && ack.error.code !== 'UNAUTHORIZED') {
          throw new ApiError(422, ack.error.code, ack.error.message, ack.error.details as ApiError['details']);
        }
      }
      if (!result) {
        // Socket unavailable, timed out or token stale: REST fallback with the same idempotency key.
        const path = event === 'bid:place' ? `/auctions/${id}/bids` : `/auctions/${id}/autobid`;
        const method = event === 'bid:place' ? 'POST' : event === 'autobid:set' ? 'PUT' : 'DELETE';
        result = await api<BidActionResult>(path, { method, body: { ...payload, idempotencyKey } });
      }
      applyResult(qc, keyRef.current, result, user.id);
      return result;
    },
    [id, qc, user],
  );

  const placeBid = useCallback((amount: number) => send('bid:place', { amount }), [send]);
  const setAutoBid = useCallback((maxAmount: number) => send('autobid:set', { maxAmount }), [send]);
  const cancelAutoBid = useCallback(() => send('autobid:cancel', {}), [send]);

  return { ...query, viewers, connection, placeBid, setAutoBid, cancelAutoBid };
}

export type AuctionRoom = ReturnType<typeof useAuctionRoom>;
