# Interview guide

Plain-English explanations of how the hard parts work, with pointers to the exact code, then 15 questions you're likely to be asked about this project.

---

## 1. Concurrency: two people bid at the same moment

**The problem.** Two bidders both see "minimum ₹10,000" and both click. If the server read the auction, checked the bid, and saved it as separate steps, both bids could pass the check and the second save would overwrite the first. That is a *lost update*: one bidder thinks they lead, but the history disagrees.

**What the code does** ([bidding.service.ts](../server/src/services/bidding/bidding.service.ts), `attempt()` and `runWithRetries()`):

1. Start a MongoDB transaction with snapshot reads.
2. Read the auction *inside* the transaction and validate against the **server** clock: not your own lot, it has started, it hasn't ended.
3. Run the pure bidding engine to work out the new price, leader and any auto-bids.
4. Save with a **conditional update**: `updateOne({ _id, version, status, endTime }, { ...new state, $inc: { version: 1 } })`. The filter only matches if nobody changed the auction since step 2.
5. If it matched nothing, someone else won the race. Throw `VersionConflict`, abort, wait a few random milliseconds, and redo everything from step 1 with fresh data, up to 12 attempts. The retried bid is re-validated, so if it is now too low the user gets `BID_TOO_LOW` with the new minimum.
6. In the same transaction, insert the bid rows (sequence numbers come from `bidCount`, and a unique `(auction, seq)` index rejects duplicates), update the auto-bids, store the idempotency record, and create the outbid notification.
7. Commit, and only **then** broadcast.

This is *optimistic concurrency control*: no locks are held while thinking, and the version number detects conflicts. MongoDB itself also aborts one of two transactions that write the same document (WriteConflict 112), and that error is retried the same way.

**The in-process lock.** `KeyedMutex` queues bids for the same auction inside one Node process. That's purely for speed. Without it, 50 concurrent bids in one process needed 78 and 107 transaction retries in two separate runs; with it, 0 (printed by `concurrency.test.ts`). The test runs **with the lock off** to prove the database alone keeps things correct.

**Evidence.** `server/tests/concurrency.test.ts` fires 50 simultaneous bids, and then 50 simultaneous auto-bids, and checks:
- exactly one leader;
- bid count equals stored history;
- sequence numbers 1..n with no gaps or duplicates;
- price equals the highest bid;
- every request either committed or was rejected with a reason.

The load test (`npm run loadtest`, results in [LOADTEST.md](LOADTEST.md)) ran 3,841 bids from 100 socket clients and verified the same invariants on every auction.

## 2. Real-time updates with Socket.IO

- **Rooms.** Each auction is a room, `auction:<id>`, and each user has a private room, `user:<id>`, for notifications ([sockets/index.ts](../server/src/sockets/index.ts)).
- **Auth.** The access token is checked during the handshake. Anonymous sockets may watch but not bid. When the client refreshes its token, it sends `auth:update`, so the socket stays connected.
- **Bidding over the socket.** `bid:place` calls the same `executeBidAction()` as `POST /api/auctions/:id/bids`, with the same per-user rate limiter.
- **Broadcast after commit.** The service emits on an in-process event bus after `commitTransaction()`, and the socket layer forwards it to the room. Clients never see a state that could still roll back.
- **Ordering and gaps.** Every update carries the auction `version`. The client's `applyUpdate()` ([useAuctionRoom.ts](../client/src/features/auction/useAuctionRoom.ts)) ignores anything older than what it has and merges bids by id, so duplicates are dropped. After any reconnect, it re-joins the room and refetches the full state, so events missed while offline don't matter.
- **Viewer count.** Taken from the room size, throttled to one broadcast every 250 ms per auction.
- **Lost acknowledgements.** If the socket is down or doesn't ack, the client retries over REST **with the same idempotency key**, so the bid is placed at most once.

## 3. Auto-bidding (proxy bidding)

You tell the system the most you would pay. It bids for you, but only as much as needed. Your maximum stays secret.

The engine ([engine.ts](../server/src/services/bidding/engine.ts)) does this in one step, without a loop of auto-bids raising each other:

- Every participant has a **ceiling** (a manual bid's amount, or an auto-bid's maximum) and a **priority** (when they set it).
- Sort by ceiling, highest first; if ceilings are equal, the earlier priority wins.
- The winner pays `min(winner's ceiling, runner-up's ceiling + increment)`.
- The losing proxy's bid at its full ceiling is recorded, then the winner's answering bid, so the history reads naturally.
- A proxy may bid its full maximum even if that's less than one increment above the price, so the highest maximum always wins (eBay's rule).
- Afterwards, every non-leading auto-bid is deactivated because it can no longer win.

Example: A sets a max of ₹3,000, B bids ₹2,300 manually, and the increment is ₹100. A's proxy answers at ₹2,400 and B sees "Outbid instantly". The Playwright two-browser test checks exactly this, and also checks that ₹3,000 never appears on B's screen or in the public API.

**Secrecy.** The presenters ([presenters.ts](../server/src/services/presenters.ts)) never output `maxAmount` or `reservePrice`, except a user's own auto-bid to that user and the reserve to the seller. Other bidders see only "Reserve met / not met".

**Ties.** "Earlier wins" is enforced by `priorityAt`: if B sets the same maximum as A later, A keeps the lead at that amount. The engine's random test runs 2,000 sequences and checks the invariants after each action.

## 4. Anti-sniping

If a bid is accepted with less than 30 seconds left, `endTime` becomes `now + 30s`, so there are always 30 seconds for others to respond. This happens in the same transaction as the bid. `extensionCount` is incremented, and the broadcast has `extended: true`, which shows a "Clock extended" toast. A bid earlier than the last 30 seconds doesn't change the end time. Both cases are tested in `bidding.test.ts`.

## 5. Closing auctions

[auctionCloser.ts](../server/src/workers/auctionCloser.ts) runs every second:

1. `activateScheduled`: auctions whose start time has passed become `live`.
2. `closeDueAuctions`: the database query `status in [live, scheduled] AND endTime <= now`. Each close is its own transaction with a conditional update on `{version, status, endTime}`:
   - outcome `ended` (winner, payment pending) or `unsold` (no bids or reserve not met);
   - remaining auto-bids deactivated;
   - won / sold / unsold / lost notifications created with **unique dedupe keys**.
3. `notifyEndingSoon`: claims an "ending soon" flag with a conditional update, then notifies watchers and bidders.

**Safe to run twice.** The second run's conditional update matches nothing. Notifications can't duplicate because of the unique `dedupeKey` index. Tests run the closer twice in a row and twice concurrently.

**Survives restarts.** The state lives in the database, not in timers. The first sweep runs at boot and closes everything that ended while the server was down. That is tested by creating overdue auctions and then "booting" the worker.

**Bids racing the close.** A bid at 0.5 s left extends the end time and bumps the version, so the closer's conditional update fails and the auction stays open. Once `endTime` has passed, the bidding service rejects bids itself, even if the closer hasn't run yet.

## 6. Scaling limits, honestly

- **One process.** The event bus is in-process. With two API instances, a bid committed on instance A wouldn't be broadcast to sockets connected to instance B. **Fix:** the Socket.IO Redis adapter, or MongoDB change streams on the `auctions` collection feeding every instance. Bidding *correctness* already holds across instances, because it's enforced by the database.
- **The closer runs on every instance.** That's safe because closes are idempotent, but wasteful. **Fix:** leader election (a lease document with a TTL) or a single worker process.
- **Hot auctions.** Every bid on one auction serializes on one document. In-process, the mutex keeps that cheap: the load test measured p95 ack latency of 19.1 ms at about 124 bids/s on a laptop. Across many instances, conflicts and retries would grow. **Fix:** route each auction to one instance (sticky by auction id), or use a single-writer queue per auction.
- **Rate limiters are in memory**, so they are per instance. **Fix:** a Redis or Mongo-backed limiter.
- **Uploads on local disk** don't survive deploys on Render's free tier. Use Cloudinary, which is already supported.

---

## 7. Fifteen likely interview questions

**Q1. How do you stop two simultaneous bids from both being accepted at the same price?**
Each bid runs in a MongoDB transaction that re-reads the auction, validates it, and saves with `updateOne({ _id, version, status, endTime }, { …, $inc: { version: 1 } })`. Only one writer can match a given version; the other gets `matchedCount = 0`, aborts, and retries with fresh data, where its amount is re-validated (and usually rejected as `BID_TOO_LOW` with the new minimum). The test with 50 concurrent bids and the lock off checks that there is one leader, the history has no gaps, and the price equals the highest bid.

**Q2. Why both a version field and a transaction? Isn't one enough?**
The transaction makes the multi-document write atomic: auction, bid rows, auto-bids, idempotency record and notification. The version makes the *decision* safe: it proves the state the engine reasoned about is still the current state. A transaction alone with snapshot reads would also abort on a write conflict, but the explicit version check makes the intent clear, and it also covers `status` and `endTime` changed by the closer.

**Q3. What happens if the client sends the same bid twice, for example on a flaky network?**
Each bid has an idempotency key, a UUID generated per click. `BidRequest` has a unique `(user, key)` index and stores the result. A repeat returns the stored result with `replayed: true` and writes nothing. The same key with a different amount gets `IDEMPOTENCY_MISMATCH`. The socket-to-REST fallback reuses the key, so a lost ack can't double-bid. Tested with 10 concurrent requests sharing one key: exactly one bid is stored.

**Q4. How does auto-bidding decide the price without leaking the maximum?**
It's a closed-form settle: the highest ceiling wins (earlier wins ties) and pays `min(own max, runner-up + increment)`. The leader's maximum never appears in a bid amount, and the presenters never serialize `maxAmount` to other users. The only maximum that becomes visible is a *losing* proxy's, as its last bid, which is inherent to proxy bidding.

**Q5. Two users set the same maximum. Who wins?**
The one who set it first. Each auto-bid stores `priorityAt`, and the engine sorts by `(ceiling desc, priorityAt asc)`. Raising your maximum gives you a new priority time, because you committed to that ceiling then. There is a dedicated test for the tie.

**Q6. Explain anti-sniping and where it lives.**
It's inside the bid transaction ([bidding.service.ts](../server/src/services/bidding/bidding.service.ts), step 3): if `endTime - now < 30s` and the action created bids, set `endTime = now + 30s` and increment `extensionCount`. Because it's in the same conditional update as the price, a close that races with it can't succeed. The closer's filter includes `endTime` and `version`.

**Q7. How is an auction closed, and what if the server was down at that moment?**
A polling worker queries the database for `endTime <= now` every second and closes each auction in its own transaction with a conditional update. The first sweep runs at boot, so anything that ended during downtime closes immediately on restart. Closes are idempotent (conditional update plus unique notification dedupe keys), so overlapping workers are harmless. Bids after `endTime` are refused by the bidding service regardless of the worker.

**Q8. Why does the server clock decide, and how does the client show an accurate countdown?**
Client clocks can be wrong or manipulated, so the server checks every bid against its own `new Date()`. The client estimates the offset with a few timed `/api/meta/time` (or `time:sync`) calls, using the sample with the smallest round-trip, plus the `X-Server-Time` header. All countdowns use `serverNow()`. The countdown is display-only; the server enforces the rules.

**Q9. How do you make sure the UI never shows a bid that later rolled back?**
Broadcasts happen in `afterCommit()`, strictly after `commitTransaction()` succeeds. The REST/socket response is also built only from committed data.

**Q10. What if a socket event is missed or arrives out of order?**
Every `auction:update` carries `version`. `applyUpdate()` ignores versions at or below what the client already has, but still merges any unseen bid rows by id. On reconnect, the client re-joins the room and invalidates the cached query, which refetches the whole state. There are unit tests for stale events and duplicate delivery.

**Q11. How are refresh tokens protected?**
They are random 48-byte values, stored only as SHA-256 hashes, sent as an httpOnly cookie restricted to `/api/auth`, and rotated on every refresh. Presenting an already-rotated token (outside a 15 s grace window for parallel tabs) revokes the whole token family, which handles stolen tokens. Access tokens last 15 minutes and live only in memory. Suspending a user revokes all their refresh tokens.

**Q12. How do you prevent NoSQL injection?**
Every input goes through a Zod schema that fixes its types, so `{"$gt": ""}` can't arrive where a string is expected. A global middleware also strips keys starting with `$` or containing `.`. Search text is regex-escaped before building `$regex`. IDs are validated as ObjectIds.

**Q13. How is payment verified?**
With Razorpay keys set, the server creates the order. After checkout, it recomputes `HMAC_SHA256(order_id|payment_id, key_secret)` and compares it with `crypto.timingSafeEqual`, and only then marks the payment paid. The payment row, `auction.status = sold` and the notifications all commit in one transaction. The tests cover a forged signature (rejected) and a genuine one (accepted). Without keys, a clearly labelled demo payment uses the same `markPaid` path, and that endpoint is disabled whenever real keys exist.

**Q14. How would you scale this to several servers?**
Correctness already holds across servers, because the database arbitrates every bid. What changes is the plumbing:
- broadcasts need a shared channel (the Socket.IO Redis adapter, or Mongo change streams);
- the rate limiters need shared storage;
- the closer should run on one elected instance (it's already safe to run on all of them);
- uploads must go to object storage.

For one very hot auction, routing all its traffic to one instance keeps the conflict rate low.

**Q15. What numbers can you actually back up?**
From this repository's own runs, on a laptop with an i5-1235U, all on one machine with an in-memory MongoDB:
- **Load test:** 100 Socket.IO bidders on 5 auctions for 30 s placed 3,841 bids (about 124/s). Ack latency was p50 10.0 ms, p95 19.1 ms and p99 24.5 ms, with 0 errors and every auction's history verified consistent.
- **REST burst:** 50 simultaneous bids on one auction had p95 335 ms, with 41 accepted and 9 rejected as too low after losing the race.
- **Tests:** server tests (Vitest), client unit tests, and 5 Playwright journeys including two live browsers bidding against each other.

See the README for the exact commands and counts.
