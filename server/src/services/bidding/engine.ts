/**
 * Pure proxy-bidding engine. No I/O, no clock — every input is explicit so it can be
 * unit-tested exhaustively and reused by the transactional service.
 *
 * Model
 * - Every participant has a *ceiling* (the most they are willing to pay) and a *priority*
 *   (when they committed to that ceiling). A manual bid's ceiling is its amount.
 *   An auto-bid's ceiling is its secret maximum.
 * - The winner is the highest ceiling; equal ceilings are won by the earlier priority.
 * - The winner pays only what is needed: one increment above the runner-up's ceiling,
 *   capped at the winner's own ceiling (exactly the runner-up's ceiling on a tie).
 *
 * Invariants of every result (checked by tests):
 * - `bids` is non-decreasing in amount and its last element is the leader at `currentPrice`.
 * - No participant's maximum is emitted except as the amount of a losing auto-bid,
 *   which is inherent to proxy bidding (same as eBay). The leader's maximum is never emitted.
 */

export interface EngineAutoBid {
  userId: string;
  maxAmount: number;
  priorityAt: number;
}

export interface EngineState {
  startingPrice: number;
  minIncrement: number;
  currentPrice: number;
  bidCount: number;
  leaderId: string | null;
  leaderPriorityAt: number | null;
  /** Active auto-bids only. May include the leader's. */
  autoBids: EngineAutoBid[];
}

export type EngineAction =
  | { type: 'manual'; userId: string; amount: number; at: number }
  | { type: 'auto'; userId: string; maxAmount: number; at: number }
  | { type: 'cancel_auto'; userId: string; at: number };

export interface EngineBid {
  userId: string;
  amount: number;
  kind: 'manual' | 'auto';
}

export interface EngineResult {
  bids: EngineBid[];
  currentPrice: number;
  bidCount: number;
  leaderId: string | null;
  leaderPriorityAt: number | null;
  /** Upserted auto-bid for the acting user, if the action created/raised one. */
  autoBidUpsert: EngineAutoBid | null;
  /** Users whose auto-bid can no longer win and must be deactivated. */
  deactivatedAutoBidUserIds: string[];
  /** Leader before the action (useful for "outbid" notifications). */
  previousLeaderId: string | null;
}

export type EngineRejectReason = 'ALREADY_LEADING' | 'BID_TOO_LOW' | 'MAX_TOO_LOW' | 'MAX_NOT_INCREASED' | 'NO_AUTOBID';

export class EngineRejection extends Error {
  constructor(
    public readonly reason: EngineRejectReason,
    message: string,
    public readonly minNextBid?: number,
  ) {
    super(message);
  }
}

export function minNextBid(state: Pick<EngineState, 'bidCount' | 'currentPrice' | 'minIncrement' | 'startingPrice'>): number {
  return state.bidCount === 0 ? state.startingPrice : state.currentPrice + state.minIncrement;
}

interface Participant {
  userId: string;
  ceiling: number;
  priorityAt: number;
}

const byStrength = (a: Participant, b: Participant) => b.ceiling - a.ceiling || a.priorityAt - b.priorityAt;

export function applyAction(state: EngineState, action: EngineAction): EngineResult {
  const previousLeaderId = state.leaderId;
  const autoBids = new Map(state.autoBids.map((a) => [a.userId, { ...a }]));
  const bids: EngineBid[] = [];
  let price = state.currentPrice;
  let bidCount = state.bidCount;
  let leaderId = state.leaderId;
  let leaderPriorityAt = state.leaderPriorityAt;
  let autoBidUpsert: EngineAutoBid | null = null;
  const minNext = minNextBid(state);

  const push = (userId: string, amount: number, kind: EngineBid['kind']) => {
    bids.push({ userId, amount, kind });
    price = amount;
    bidCount += 1;
  };

  if (action.type === 'manual') {
    if (action.userId === leaderId) {
      throw new EngineRejection('ALREADY_LEADING', 'You are already the highest bidder.', minNext);
    }
    if (action.amount < minNext) {
      throw new EngineRejection('BID_TOO_LOW', 'Your bid is below the minimum next bid.', minNext);
    }
    push(action.userId, action.amount, 'manual');
    leaderId = action.userId;
    leaderPriorityAt = action.at;
  } else if (action.type === 'auto') {
    const existing = autoBids.get(action.userId);
    if (existing && action.maxAmount <= existing.maxAmount) {
      throw new EngineRejection('MAX_NOT_INCREASED', 'Your new maximum must be higher than your current maximum.', minNext);
    }
    if (action.maxAmount < minNext) {
      throw new EngineRejection('MAX_TOO_LOW', 'Your maximum must be at least the minimum next bid.', minNext);
    }
    autoBidUpsert = { userId: action.userId, maxAmount: action.maxAmount, priorityAt: action.at };
    autoBids.set(action.userId, autoBidUpsert);
    if (action.userId === leaderId) {
      // Raising your own ceiling while leading never moves the price.
      leaderPriorityAt = action.at;
    }
  } else {
    if (!autoBids.has(action.userId)) {
      throw new EngineRejection('NO_AUTOBID', 'You have no active auto-bid on this auction.', minNext);
    }
    autoBids.delete(action.userId);
    // A leader who cancels keeps their current bid; nothing else moves.
    return {
      bids,
      currentPrice: price,
      bidCount,
      leaderId,
      leaderPriorityAt,
      autoBidUpsert: null,
      deactivatedAutoBidUserIds: [action.userId],
      previousLeaderId,
    };
  }

  // ---- Settle: resolve every competing auto-bid in a single closed-form step ----
  const increment = state.minIncrement;
  const participants: Participant[] = [];
  let leader: Participant | null = null;

  if (leaderId !== null) {
    const own = autoBids.get(leaderId);
    leader =
      own && own.maxAmount > price
        ? { userId: leaderId, ceiling: own.maxAmount, priorityAt: own.priorityAt }
        : { userId: leaderId, ceiling: price, priorityAt: leaderPriorityAt ?? action.at };
    participants.push(leader);
    for (const ab of autoBids.values()) {
      if (ab.userId === leaderId) continue;
      // A proxy may bid its full maximum even when that is less than one increment above,
      // so the highest maximum always wins (same as eBay's proxy rules).
      const canOutbid = ab.maxAmount > price;
      // An equal maximum committed earlier beats a leader whose ceiling is exactly the price.
      const winsTie = ab.maxAmount === price && leader.ceiling === price && ab.priorityAt < leader.priorityAt;
      if (canOutbid || winsTie) participants.push({ userId: ab.userId, ceiling: ab.maxAmount, priorityAt: ab.priorityAt });
    }
  } else {
    for (const ab of autoBids.values()) {
      if (ab.maxAmount >= state.startingPrice) participants.push({ userId: ab.userId, ceiling: ab.maxAmount, priorityAt: ab.priorityAt });
    }
  }

  participants.sort(byStrength);
  const winner = participants[0];
  const runnerUp = participants[1];

  if (winner) {
    const winnerIsLeader = leader !== null && winner.userId === leader.userId;
    if (winnerIsLeader) {
      if (runnerUp) {
        // The challenger's proxy bids its full ceiling, then the leader's proxy answers.
        if (runnerUp.ceiling > price) push(runnerUp.userId, runnerUp.ceiling, 'auto');
        const answer = Math.min(winner.ceiling, runnerUp.ceiling + increment);
        push(winner.userId, Math.max(answer, price), 'auto');
      }
    } else if (leader === null) {
      if (runnerUp) {
        push(runnerUp.userId, runnerUp.ceiling, 'auto');
        push(winner.userId, Math.min(winner.ceiling, runnerUp.ceiling + increment), 'auto');
      } else {
        push(winner.userId, state.startingPrice, 'auto');
      }
    } else {
      // A new leader emerges. runnerUp always exists here because the old leader participates.
      const second = runnerUp as Participant;
      if (second.ceiling > price) push(second.userId, second.ceiling, 'auto');
      push(winner.userId, Math.min(winner.ceiling, second.ceiling + increment), 'auto');
    }
    if (!winnerIsLeader || runnerUp) {
      leaderId = winner.userId;
      leaderPriorityAt = winner.priorityAt;
    }
  }

  // Every non-leading auto-bid is now unable to win: its ceiling is at or below the price.
  const deactivated: string[] = [];
  for (const ab of autoBids.values()) {
    if (ab.userId !== leaderId || ab.maxAmount < price) deactivated.push(ab.userId);
  }

  return {
    bids,
    currentPrice: price,
    bidCount,
    leaderId,
    leaderPriorityAt,
    autoBidUpsert,
    deactivatedAutoBidUserIds: deactivated,
    previousLeaderId,
  };
}
