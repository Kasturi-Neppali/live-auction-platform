import { describe, expect, it } from 'vitest';
import { ApiError, bidErrorMessage } from '@/lib/api';
import type { AuctionRoomData, AuctionUpdateEvent, Bid } from '@/lib/types';
import { applyUpdate } from './useAuctionRoom';

const ME = 'user-me';
const RIVAL = 'user-rival';

const bid = (seq: number, amount: number, bidder: string): Bid => ({
  id: `b${seq}`,
  seq,
  amount,
  kind: 'manual',
  bidder: { id: bidder, alias: bidder === ME ? 'You' : 'R***l' },
  createdAt: new Date(1_700_000_000_000 + seq * 1000).toISOString(),
});

function room(): AuctionRoomData {
  const end = new Date(1_700_000_600_000).toISOString();
  return {
    auction: {
      id: 'a1', title: 'Lot', description: '', image: null, images: [], category: null, condition: 'good',
      seller: { id: 's1', name: 'Seller', city: null, ratingAvg: 0, ratingCount: 0 },
      currentPrice: 10_000, startingPrice: 5_000, minIncrement: 1_000, minNextBid: 11_000, bidCount: 2, watchCount: 0,
      hasReserve: false, reserveMet: null, leader: { id: ME, alias: 'You' }, startTime: end, endTime: end, originalEndTime: end,
      status: 'live', extensionCount: 0, winner: null, finalPrice: null, closedAt: null, paymentStatus: 'none',
      cancelledReason: null, version: 5, createdAt: end,
    },
    bids: [bid(2, 10_000, ME), bid(1, 5_000, RIVAL)],
    viewer: { isSeller: false, isLeader: true, isWinner: false, watching: false, hasBid: true, myAutoBid: { maxAmount: 20_000, active: true }, reservePrice: null },
    serverTime: end,
  };
}

function update(version: number, patch: Partial<AuctionUpdateEvent> = {}): AuctionUpdateEvent {
  return {
    auctionId: 'a1', currentPrice: 21_000, bidCount: 4, minNextBid: 22_000, leader: { id: RIVAL, alias: 'R***l' },
    endTime: new Date(1_700_000_630_000).toISOString(), extensionCount: 1, status: 'live', reserveMet: null,
    newBids: [bid(3, 20_000, ME), bid(4, 21_000, RIVAL)], extended: true, version, serverTime: new Date().toISOString(), ...patch,
  };
}

describe('applyUpdate (live room cache)', () => {
  it('applies a newer committed update and flips the viewer to outbid', () => {
    const next = applyUpdate(room(), update(6), ME)!;
    expect(next.auction.currentPrice).toBe(21_000);
    expect(next.auction.version).toBe(6);
    expect(next.auction.extensionCount).toBe(1);
    expect(next.viewer?.isLeader).toBe(false);
    // The server exhausts a non-leading auto-bid; the client mirrors that without a refetch.
    expect(next.viewer?.myAutoBid?.active).toBe(false);
    expect(next.bids.map((b) => b.seq)).toEqual([4, 3, 2, 1]);
  });

  it('ignores stale or out-of-order events for price, but still merges unseen bids', () => {
    const current = applyUpdate(room(), update(7), ME)!;
    const stale = applyUpdate(current, update(6, { currentPrice: 1, leader: { id: ME, alias: 'You' } }), ME)!;
    expect(stale.auction.currentPrice).toBe(21_000);
    expect(stale.auction.version).toBe(7);
    expect(stale.viewer?.isLeader).toBe(false);
  });

  it('never duplicates a bid delivered twice (socket + REST response)', () => {
    const once = applyUpdate(room(), update(6), ME)!;
    const twice = applyUpdate(once, update(6), ME)!;
    expect(twice.bids).toHaveLength(4);
    expect(new Set(twice.bids.map((b) => b.id)).size).toBe(4);
  });

  it('keeps the viewer leading when the update names them as leader', () => {
    const next = applyUpdate(room(), update(6, { leader: { id: ME, alias: 'You' } }), ME)!;
    expect(next.viewer?.isLeader).toBe(true);
    expect(next.viewer?.myAutoBid?.active).toBe(true);
  });
});

describe('bidErrorMessage', () => {
  it('maps typed rejection reasons to friendly copy', () => {
    expect(bidErrorMessage(new ApiError(422, 'BID_REJECTED', 'x', { reason: 'BID_TOO_LOW' }))).toMatch(/minimum has gone up/);
    expect(bidErrorMessage(new ApiError(422, 'BID_REJECTED', 'x', { reason: 'OWN_AUCTION' }))).toMatch(/own listing/);
    expect(bidErrorMessage(new Error('boom'))).toMatch(/try again/);
  });
});
