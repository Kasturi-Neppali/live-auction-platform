# Design decisions

Short records of the choices that shape the code, and why each was made. Newest last.

## Product and naming

**D1. Brand name "Lotwise".** The project needed a name for the UI, so I chose a neutral one that doesn't belong to an existing auction house. The logo is a simple gavel monogram drawn in SVG.

**D2. Auction statuses.** `draft → scheduled → live → ended | unsold → sold`, plus `cancelled`.
- `ended` means *closed with a winner whose payment is pending*. `sold` means *paid*. Keeping them separate lets dashboards show "awaiting payment" without a second flag.
- `unsold` covers both "no bids" and "reserve not met". The seller's notification says which one it was.
- A `scheduled` auction becomes `live` either through the worker when its start time passes, or inside the first bid's transaction. Bids are validated against `startTime` directly, so a worker delay can never wrongly accept or reject a bid.

**D3. Who can edit or cancel.** A seller can edit or cancel only while `bidCount === 0`. The update is a conditional write on `{version, bidCount: 0}`, so a bid that lands mid-edit wins and the edit is refused. Admins can cancel any open auction (moderation), and every bidder is notified.

## Money and time

**D4. Integer paise everywhere.** Prices are stored, validated and sent as integer paise (`MAX_PAISE` = ₹1 crore). Conversion happens only in `server/src/utils/money.ts` and `client/src/lib/money.ts`. There are no floats in bidding code.

**D5. The server clock decides.** Every bid is validated against `new Date()` on the server, inside the transaction. Clients sync to the server clock: `GET /api/meta/time` and the socket `time:sync` event, using the lowest-RTT sample, plus an `X-Server-Time` header on every response. The client uses that clock only to *display* countdowns. Every broadcast includes `serverTime`.

## Bidding correctness

**D6. One bidding service for REST and sockets.** `executeBidAction()` in `server/src/services/bidding/bidding.service.ts` is the only code that changes bids, auto-bids or prices. The REST routes and Socket.IO handlers are thin adapters. Both use the same per-user rate limiter, so switching transport doesn't get around the limit.

**D7. A pure engine plus a transactional shell.** `engine.ts` has no I/O and no clock. It takes a state and an action and returns new bids, a price, a leader and the auto-bid changes. This makes the hard part testable in milliseconds; one test runs 2,000 random action sequences and checks invariants. The service wraps the engine in a MongoDB transaction.

**D8. Optimistic concurrency with a conditional update.** Each attempt re-reads the auction inside a snapshot transaction, runs the engine, then writes with `updateOne({_id, version, status, endTime}, {..., $inc: {version: 1}})`. If `matchedCount !== 1`, someone else committed first: the transaction aborts and the attempt retries after a jittered exponential backoff (at most `BID_MAX_RETRIES` = 12 attempts, then a `503 BUSY` that the client can retry). Write conflicts (112), `TransientTransactionError` and duplicate-key races (11000) are retried the same way. The price, leader, end time, bid rows, auto-bid changes, idempotency record and outbid notification all commit together or not at all.

**D9. The in-process per-auction lock is only an optimisation.** `KeyedMutex` queues bids for the same auction inside one Node process, so they don't burn retries racing each other. Correctness doesn't depend on it: the concurrency test runs 50 simultaneous bids with the lock **off** and checks the same invariants. With several server instances, the lock only reduces conflicts per instance, and the database still serializes the writes.

**D10. Proxy bidding is resolved in closed form.** There is no loop of auto-bids raising each other. The engine treats every participant as a *ceiling* (a manual bid's amount, or an auto-bid's secret maximum) with a *priority* (when that ceiling was set).
- The winner is the highest ceiling; on equal ceilings, the earlier one wins.
- The winner pays `min(own ceiling, runner-up ceiling + increment)`, so it bids only what's needed.
- The runner-up's proxy bid at its full ceiling is recorded first, then the winner's answer. The history therefore reads naturally.
- A proxy may bid its full maximum even when that is less than one increment above the current price, so the highest maximum always wins (the same rule eBay uses).
- After settling, every non-leading auto-bid is deactivated because it can no longer win.

**D11. The maximum is never revealed.** The presenters never include `maxAmount` or `reservePrice` for anyone but its owner; the reserve is visible only to the seller, and other users see only whether it has been met. The leader's maximum never appears in any bid amount. A *losing* proxy's maximum does show up as the amount of its last auto-bid, which is unavoidable in proxy bidding.

**D12. Anti-sniping.** An accepted bid that arrives with less than `ANTI_SNIPE_WINDOW_SECONDS` (30 s) left sets `endTime = now + 30 s`, inside the same transaction, and increments `extensionCount`. The closing worker's conditional update includes `endTime` and `version`, so a bid that extends the auction and a close that races it can't both win.

**D13. Idempotency keys.** Every bid action carries a key, from the `Idempotency-Key` header or the request body; the client generates a UUID for each click. `BidRequest` has a unique index on `(user, key)` and stores a fingerprint of the request plus the result.
- If the same key arrives again, the stored result comes back with `replayed: true` and nothing is written.
- The same key used with different content gets `IDEMPOTENCY_MISMATCH`.
- If the socket drops, the client retries over REST with the **same** key, so a lost acknowledgement can never place a bid twice.
- Keys expire after 7 days through a TTL index.

**D14. Broadcast only after commit.** The service emits on an in-process event bus only after `commitTransaction()` succeeds, and the socket layer fans that event out to the auction's room. Each event carries the auction `version`. The client ignores events older than its cached version and refetches the room after any reconnect, so a missed event can't leave stale state on screen.

**D15. A database-driven closing worker.** The worker runs every second (`CLOSER_INTERVAL_MS`) and asks the database which auctions are past their end time. The first sweep runs at boot, which is the restart catch-up. Each close is a transaction with a conditional update, so running it twice or on two instances closes each auction exactly once. Notifications use unique `dedupeKey`s, so retries don't duplicate them. Bids past `endTime` are rejected by the bidding service even if the worker hasn't closed the auction yet.

## Auth and security

**D16. Tokens.**
- Access tokens are short-lived JWTs (15 min), held in memory on the client and never in localStorage.
- Refresh tokens are random 48-byte values, stored hashed (SHA-256), sent as an httpOnly cookie scoped to `/api/auth`, and rotated on every use.
- Reusing a rotated token revokes the whole token family, which catches theft. There is one exception: two tabs refreshing at the same moment get a 15-second grace window, so that case isn't treated as theft.
- Suspending a user revokes all of their refresh tokens.

**D17. Socket auth.** The access token is checked during the handshake, and anonymous sockets may only watch. When a socket's token expires mid-session, the client sends `auth:update` and the socket keeps its room memberships. A bad token fails the handshake with a typed `connect_error` code; the client then refreshes and reconnects.

**D18. Input hardening.**
- Every request body, query and param is parsed with Zod; unknown keys are stripped.
- A global sanitizer removes keys starting with `$` or containing `.`, which blocks NoSQL operator injection.
- Search text is regex-escaped.
- Image URLs must come from the platform: `/uploads`, `/seed-images` or Cloudinary.
- Errors have one shape, `{error: {code, message, details?}}`, and never include stack traces.
- Other protections: Helmet, an exact-match CORS allowlist, JSON bodies capped at 100 KB, and rate limits on login/register (per IP + email), bids (per user, shared across REST and sockets), the API in general (per IP) and uploads (per user).

**D19. Upload validation.** Images are checked by magic bytes (JPEG, PNG or WebP), not by the declared MIME type. The limit is `MAX_UPLOAD_MB` (5 MB by default) and 8 files per listing. Files are renamed to random IDs. Cloudinary is used when its keys are present; otherwise files go to local disk under `server/uploads`.

## Payments and ratings

**D20. Razorpay with a labelled demo fallback.**
- When both Razorpay keys are set, the server creates an order through Razorpay's REST API. After checkout, it verifies the signature with HMAC-SHA256 and a timing-safe comparison before marking the payment paid.
- Without keys, checkout shows a clearly labelled **Demo payment** that records a payment through the same code path. The demo endpoint is disabled whenever Razorpay keys are configured.
- Marking paid is one transaction: the payment row, `auction.status = sold`, and notifications to both parties.

**D21. Only paying buyers can rate.** `POST /api/ratings` requires the caller to be the auction's winner with `paymentStatus = paid`. There is one rating per auction (unique index), and the seller's average is recomputed in the same transaction.

## Infrastructure

**D22. No Docker or Redis.** Development uses `mongodb-memory-server` as a single-node **replica set**, because transactions need one. It is seeded automatically on first boot. The binary is cached in `node_modules/.cache` (configured in `server/package.json`), so the 600 MB download doesn't land in the user profile. Production uses MongoDB Atlas, whose clusters are replica sets.

**D23. Seeding never destroys data.** The seed runs only when the database has no users, auctions or categories. `npm run seed:reset` is the only way to wipe data, and it requires the explicit `--reset` flag. Seed times are relative to "now", so live auctions are live whenever you boot. Seed photos are bundled in `server/seed-images` (from Unsplash), so they never depend on hotlinks.

**D24. Same-origin API in production.** Vercel rewrites `/api`, `/uploads` and `/seed-images` to the Render API, so the refresh cookie is first-party and works with `SameSite=Lax`. Vercel rewrites can't proxy WebSockets, so the socket connects directly to Render (`VITE_SOCKET_URL`) and authenticates with the access token instead of the cookie.

**D25. Demo accounts.** The login page lists demo accounts only when the server's `DEMO_MODE=true`; `/api/meta/config` exposes them only in that case.

## UI

**D26. Visual language.**
- Colours: warm off-white canvas (`#faf8f3`), near-black ink, deep emerald brand (`#0f5b46`). Amber is reserved for urgency: under an hour left, outbid. The dark theme is designed separately rather than inverted.
- Type: Fraunces (serif) for headings, Inter for UI, tabular figures for every number.
- Tokens are CSS variables mapped into Tailwind v4 with `@theme inline`.
- Motion runs through `MotionConfig reducedMotion="user"`, and the CSS animations have reduced-motion overrides.

**D27. Seller revenue chart is cumulative.** Revenue arrives on only a few days, so a smoothed daily line drew misleading spikes. The chart shows a cumulative step line of real payments instead.
