import { describe, expect, it } from 'vitest';
import { applyAction, EngineRejection, minNextBid, type EngineResult, type EngineState } from '../src/services/bidding/engine.js';

const base = (over: Partial<EngineState> = {}): EngineState => ({
  startingPrice: 10_000,
  minIncrement: 1_000,
  currentPrice: 10_000,
  bidCount: 0,
  leaderId: null,
  leaderPriorityAt: null,
  autoBids: [],
  ...over,
});

/** Fold a result back into state, the same way the service persists it. */
function next(state: EngineState, r: EngineResult): EngineState {
  const autos = new Map(state.autoBids.map((a) => [a.userId, a]));
  if (r.autoBidUpsert) autos.set(r.autoBidUpsert.userId, r.autoBidUpsert);
  for (const id of r.deactivatedAutoBidUserIds) autos.delete(id);
  return { ...state, currentPrice: r.currentPrice, bidCount: r.bidCount, leaderId: r.leaderId, leaderPriorityAt: r.leaderPriorityAt, autoBids: [...autos.values()] };
}

describe('bidding engine: manual bids', () => {
  it('first bid must be at least the starting price', () => {
    expect(() => applyAction(base(), { type: 'manual', userId: 'a', amount: 9_999, at: 1 })).toThrow(EngineRejection);
    const r = applyAction(base(), { type: 'manual', userId: 'a', amount: 10_000, at: 1 });
    expect(r.currentPrice).toBe(10_000);
    expect(r.leaderId).toBe('a');
    expect(r.bids).toEqual([{ userId: 'a', amount: 10_000, kind: 'manual' }]);
  });

  it('later bids must beat the price by the minimum increment', () => {
    const s = base({ currentPrice: 15_000, bidCount: 3, leaderId: 'a', leaderPriorityAt: 1 });
    expect(minNextBid(s)).toBe(16_000);
    expect(() => applyAction(s, { type: 'manual', userId: 'b', amount: 15_500, at: 2 })).toThrow(/minimum/);
    expect(applyAction(s, { type: 'manual', userId: 'b', amount: 16_000, at: 2 }).leaderId).toBe('b');
  });

  it('the leader cannot outbid themselves', () => {
    const s = base({ currentPrice: 15_000, bidCount: 1, leaderId: 'a', leaderPriorityAt: 1 });
    try {
      applyAction(s, { type: 'manual', userId: 'a', amount: 20_000, at: 2 });
      expect.unreachable();
    } catch (e) {
      expect((e as EngineRejection).reason).toBe('ALREADY_LEADING');
    }
  });
});

describe('bidding engine: auto-bidding (proxy)', () => {
  it('a lone auto-bid opens at the starting price, not at its maximum', () => {
    const r = applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 50_000, at: 1 });
    expect(r.currentPrice).toBe(10_000);
    expect(r.leaderId).toBe('a');
    expect(r.bids.map((b) => b.amount)).not.toContain(50_000);
  });

  it('bids only as much as needed to beat a manual challenger', () => {
    let s = next(base(), applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 50_000, at: 1 }));
    const r = applyAction(s, { type: 'manual', userId: 'b', amount: 20_000, at: 2 });
    expect(r.leaderId).toBe('a');
    expect(r.currentPrice).toBe(21_000); // challenger + one increment
    expect(r.bids).toEqual([
      { userId: 'b', amount: 20_000, kind: 'manual' },
      { userId: 'a', amount: 21_000, kind: 'auto' },
    ]);
    s = next(s, r);
    expect(s.autoBids.find((x) => x.userId === 'a')?.maxAmount).toBe(50_000);
  });

  it('two auto-bids: the higher maximum wins at one increment above the lower one', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 30_000, at: 1 }));
    const r = applyAction(s1, { type: 'auto', userId: 'b', maxAmount: 45_000, at: 2 });
    expect(r.leaderId).toBe('b');
    expect(r.currentPrice).toBe(31_000);
    expect(r.deactivatedAutoBidUserIds).toContain('a');
  });

  it('is capped at the winner maximum when the gap is smaller than an increment', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 30_000, at: 1 }));
    const r = applyAction(s1, { type: 'auto', userId: 'b', maxAmount: 30_500, at: 2 });
    expect(r.leaderId).toBe('b');
    expect(r.currentPrice).toBe(30_500);
  });

  it('equal maximums: the EARLIER auto-bid wins, at that maximum', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'early', maxAmount: 40_000, at: 1 }));
    const r = applyAction(s1, { type: 'auto', userId: 'late', maxAmount: 40_000, at: 2 });
    expect(r.leaderId).toBe('early');
    expect(r.currentPrice).toBe(40_000);
    expect(r.bids[r.bids.length - 1]).toEqual({ userId: 'early', amount: 40_000, kind: 'auto' });
  });

  it('a manual bid equal to an earlier maximum loses to that auto-bid', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'early', maxAmount: 40_000, at: 1 }));
    const r = applyAction(s1, { type: 'manual', userId: 'late', amount: 40_000, at: 2 });
    expect(r.leaderId).toBe('early');
    expect(r.currentPrice).toBe(40_000);
  });

  it('a manual bid above every maximum takes the lead and exhausts the auto-bid', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 40_000, at: 1 }));
    const r = applyAction(s1, { type: 'manual', userId: 'b', amount: 45_000, at: 2 });
    expect(r.leaderId).toBe('b');
    expect(r.currentPrice).toBe(45_000);
    expect(r.deactivatedAutoBidUserIds).toContain('a');
  });

  it('raising your own maximum while leading never moves the price', () => {
    const s1 = next(base(), applyAction(base(), { type: 'auto', userId: 'a', maxAmount: 40_000, at: 1 }));
    const r = applyAction(s1, { type: 'auto', userId: 'a', maxAmount: 90_000, at: 2 });
    expect(r.bids).toHaveLength(0);
    expect(r.currentPrice).toBe(10_000);
    expect(() => applyAction(next(s1, r), { type: 'auto', userId: 'a', maxAmount: 80_000, at: 3 })).toThrow(/higher/);
  });

  it('never emits the leader maximum in the bid list', () => {
    let s = next(base(), applyAction(base(), { type: 'auto', userId: 'secret', maxAmount: 777_000, at: 1 }));
    for (let i = 0; i < 5; i += 1) {
      const r = applyAction(s, { type: 'manual', userId: `m${i}`, amount: minNextBid(s), at: 2 + i });
      expect(r.bids.some((b) => b.userId === 'secret' && b.amount === 777_000)).toBe(false);
      s = next(s, r);
    }
    expect(s.leaderId).toBe('secret');
  });
});

describe('bidding engine: randomized invariants', () => {
  it('holds every invariant across 2,000 random action sequences', () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const users = ['u1', 'u2', 'u3', 'u4', 'u5'];
    for (let run = 0; run < 2000; run += 1) {
      let s = base({ minIncrement: 100 * (1 + Math.floor(rand() * 10)) });
      const history: { userId: string; amount: number }[] = [];
      for (let step = 0; step < 25; step += 1) {
        const user = users[Math.floor(rand() * users.length)];
        const at = run * 1000 + step;
        const useAuto = rand() < 0.5;
        const min = minNextBid(s);
        try {
          const action = useAuto
            ? { type: 'auto' as const, userId: user, maxAmount: min + Math.floor(rand() * 20) * 100, at }
            : { type: 'manual' as const, userId: user, amount: min + Math.floor(rand() * 5) * 100, at };
          const r = applyAction(s, action);
          // Invariant 1: bid amounts never decrease, and the last bid is the leader at the price.
          for (let i = 1; i < r.bids.length; i += 1) expect(r.bids[i].amount).toBeGreaterThanOrEqual(r.bids[i - 1].amount);
          if (r.bids.length > 0) {
            const last = r.bids[r.bids.length - 1];
            expect(last.userId).toBe(r.leaderId);
            expect(last.amount).toBe(r.currentPrice);
            if (history.length > 0) expect(r.bids[0].amount).toBeGreaterThanOrEqual(history[history.length - 1].amount);
          }
          history.push(...r.bids);
          expect(r.bidCount).toBe(history.length);
          s = next(s, r);
          // Invariant 2: the price never exceeds what the leader agreed to pay (their active maximum).
          const leaderAuto = s.autoBids.find((a) => a.userId === s.leaderId);
          if (leaderAuto) expect(s.currentPrice).toBeLessThanOrEqual(leaderAuto.maxAmount);
          // Invariant 3: after settling, at most one auto-bid (the leader's) remains active.
          expect(s.autoBids.every((a) => a.userId === s.leaderId)).toBe(true);
        } catch (e) {
          if (!(e instanceof EngineRejection)) throw e;
        }
      }
    }
  });
});
