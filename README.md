# Lotwise: a real-time auction platform

A full-stack MERN auction house with live bidding over WebSockets, secret auto-bidding, anti-sniping, server-timed closing, payments and dashboards. It is built around one hard requirement: **bids must be correct under concurrency**.

![Auction page, desktop, light theme](docs/screenshots/auction-desktop-light.png)

| Home (dark, mobile) | Live auction (mobile) | Seller dashboard |
| --- | --- | --- |
| ![](docs/screenshots/home-mobile-dark.png) | ![](docs/screenshots/auction-mobile-light.png) | ![](docs/screenshots/seller-dashboard-desktop-light.png) |

All 24 screenshots (6 pages × mobile/desktop × light/dark) are in [docs/screenshots](docs/screenshots). They are captured automatically by `npm run test:visual`, which also fails if any page scrolls horizontally.

---

## Features

**Bidding**
- Live room: price, countdown and bid history update instantly for everyone, with a live viewer count and a "you're winning / you've been outbid" state.
- Quick-bid buttons, custom bids, and a confirmation step for unusually large bids.
- **Auto-bidding:** set a secret maximum and the system bids only what's needed. On equal maximums, the earlier one wins. Your maximum is never shown to anyone else.
- **Anti-sniping:** a bid in the last 30 s extends the auction so 30 s remain.
- The server clock decides; clients sync to it for countdowns.
- Every bid carries an **idempotency key**, so a retried request is never counted twice.
- If the socket drops, the client falls back to REST with the same key and refetches state on reconnect.

**Marketplace**
- Accounts: register and log in with a short-lived access token and a rotating refresh token in an httpOnly cookie, with reuse detection.
- Every user can buy and sell, but never bid on their own lots.
- Listings have several images (Cloudinary, or validated local uploads), category, condition, starting price, increment, optional hidden reserve, and start/end times. They can be edited or cancelled only before the first bid.
- Statuses: draft, scheduled, live, ended (won, awaiting payment), sold, unsold, cancelled.
- Browse with search, category/condition/price filters, sorting and pagination, all kept in the URL.
- Watchlist and in-app notifications (outbid, ending soon, won, sold, payment received, and more), delivered live.
- **Payments:** Razorpay test mode with server-side signature verification. Without keys, a clearly labelled demo payment is used.
- Seller ratings, only from buyers who paid.
- Dashboards with charts built from real data: buyer (active bids, wins, watchlist, receipts), seller (revenue, bids per day, listings), and admin (users, auctions, categories, reports).

**Engineering**
- One bidding service for REST and Socket.IO.
- MongoDB transactions with a version-checked conditional update and limited, jittered retries.
- Broadcasts only after commit.
- A database-driven closing worker that is safe to run twice and catches up after a restart.
- Security: Helmet, strict CORS, Zod validation on every input, NoSQL-operator stripping, and rate limits on login, bids, API and uploads. Errors have one shape and never include stack traces.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React + TanStack Query<br/>Framer Motion, Recharts]
    SC[Socket.IO client<br/>server-clock sync]
  end

  subgraph API[Node API - Express 5 + Socket.IO]
    REST[REST routes<br/>Zod validation, auth, rate limits]
    WS[Socket handlers<br/>handshake auth, rooms]
    BS[Bidding service<br/>executeBidAction]
    ENG[Pure bidding engine<br/>proxy bids, ties]
    BUS[(In-process event bus)]
    W[Closing worker<br/>every 1 s + on boot]
    PAY[Payments<br/>Razorpay or demo]
  end

  DB[(MongoDB replica set<br/>Atlas or in-memory)]
  RZ[Razorpay]
  CL[Cloudinary]

  UI -- HTTPS /api --> REST
  SC <-- WebSocket --> WS
  REST --> BS
  WS --> BS
  BS --> ENG
  BS -- transaction + conditional update --> DB
  W -- conditional close --> DB
  BS -- after commit --> BUS
  W -- after commit --> BUS
  BUS --> WS
  REST --> PAY --> RZ
  REST -. uploads .-> CL
```

**Bid lifecycle:** validate → transaction (re-read the auction, check the server clock, run the engine, apply anti-snipe) → `updateOne({_id, version, status, endTime})` → insert bid rows, auto-bid changes, idempotency record and outbid notification → commit → broadcast. On a version conflict the attempt retries with fresh data. [docs/INTERVIEW.md](docs/INTERVIEW.md) explains each step in plain English, and [docs/DECISIONS.md](docs/DECISIONS.md) records why.

### Folder structure

```
live-auction-platform/
├─ server/                 Node API (TypeScript, ESM)
│  ├─ src/
│  │  ├─ config/env.ts            validated environment
│  │  ├─ models/                  Mongoose schemas + indexes
│  │  ├─ services/bidding/        engine.ts (pure) + bidding.service.ts (transactions)
│  │  ├─ services/                auth, auctions, payments, uploads, notifications, presenters
│  │  ├─ workers/auctionCloser.ts start/close/ending-soon worker
│  │  ├─ sockets/index.ts         Socket.IO auth, rooms, fan-out
│  │  ├─ routes/ middleware/      REST API
│  │  └─ seed/                    demo data (30 auctions, relative times)
│  ├─ tests/                Vitest integration tests on a real in-memory replica set
│  ├─ scripts/loadtest.ts   load test → docs/LOADTEST.md
│  └─ seed-images/          bundled seed photos
├─ client/                 React + Vite + Tailwind v4
│  └─ src/
│     ├─ components/ui/     design-system primitives
│     ├─ features/auction/  live room hook, bid panel, gallery, history
│     ├─ pages/             home, browse, auction, sell, checkout, dashboards, admin
│     └─ lib/               api, socket, clock sync, money
├─ e2e/                    Playwright: journeys, two-browser live bidding, visual capture
└─ docs/                   DECISIONS, DEPLOYMENT, INTERVIEW, LOADTEST, screenshots
```

---

## Running it locally (Windows, macOS or Linux)

**Requirements:** Node.js 20.11 or newer (developed on Node 24) and npm. No Docker, no Redis, and no MongoDB install needed.

```bash
npm run install:all      # installs all three workspaces (same as `npm install`)
npm run dev              # API on http://localhost:4000 + client on http://localhost:5173
```

Open <http://localhost:5173>. With `MONGO_URI` empty (the default), the API starts an **in-memory MongoDB replica set** and seeds demo data automatically. The first run downloads the MongoDB binary (about 600 MB) into `node_modules/.cache`; after that, startup takes a few seconds. The in-memory data resets every time the API restarts.

`.env` files are optional for local development; every setting has a working default. To change something, copy the examples:

```bash
cp server/.env.example server/.env     # Windows: copy server\.env.example server\.env
cp client/.env.example client/.env
```

To use a persistent database, set `MONGO_URI` in `server/.env` to a MongoDB Atlas connection string (it must be a replica set; every Atlas cluster is). Then run `npm run seed` once. It only seeds an **empty** database; `npm run seed:reset` wipes and reseeds, and requires that explicit command.

### Demo accounts

These are shown on the login page when `DEMO_MODE` is on (the default outside production). The password for all of them is **`Demo@12345`**.

| Role | Email | Notes |
| --- | --- | --- |
| Admin | `admin@demo.test` | admin console |
| Seller | `seller@demo.test` | 20+ listings, sales, ratings |
| Buyer | `buyer@demo.test` | active bids, an auto-bid, an unpaid win to check out |
| Bidder | `priya@demo.test` | handy as the second browser for live bidding |

### Scripts (run from the repository root)

| Command | What it does |
| --- | --- |
| `npm run dev` | API + client with hot reload |
| `npm run build` | production builds (`server/dist`, `client/dist`) |
| `npm start` | runs the built API |
| `npm test` | server integration tests + client unit tests |
| `npm run e2e:install` then `npm run test:e2e` | Playwright journeys (boots its own API on :4100 and client on :4173) |
| `npm run test:visual` | captures the 24 screenshots and checks for horizontal overflow |
| `npm run lint` / `npm run typecheck` | ESLint + TypeScript in all workspaces |
| `npm run seed` / `npm run seed:reset` | seed an empty database / wipe and reseed |
| `npm run loadtest` | load test; writes [docs/LOADTEST.md](docs/LOADTEST.md) |

---

## Environment variables

**Server** (`server/.env`; full annotated list in [server/.env.example](server/.env.example)):

| Variable | Default | Purpose |
| --- | --- | --- |
| `MONGO_URI` | *(empty)* | Atlas connection string. Empty = in-memory replica set (development only) |
| `JWT_ACCESS_SECRET` | random per process in development | **Required in production**, at least 32 characters |
| `CLIENT_ORIGIN` | `http://localhost:5173` | allowed browser origins (comma-separated, exact) |
| `PUBLIC_SERVER_URL` | `http://localhost:4000` | public URL of the API (used for uploaded image URLs) |
| `PORT` | `4000` | API port |
| `TRUST_PROXY` | `0` | number of proxies in front (Render = 1, Vercel rewrite + Render = 2) |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | secure + none in production, lax in development | refresh-cookie flags |
| `DEMO_MODE` | `true` outside production, `false` in production | show demo logins on the login page |
| `SEED_ON_EMPTY` | `true` outside production | seed demo data when the database is empty |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | *(empty)* | Razorpay **test** keys. Empty = labelled demo payment |
| `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET` | *(empty)* | image hosting. Empty = local `server/uploads` |
| `MAX_UPLOAD_MB` | `5` | per-image size limit |
| `ANTI_SNIPE_WINDOW_SECONDS` | `30` | late-bid extension window |
| `ENDING_SOON_MINUTES` | `5` | "ending soon" notification horizon |
| `CLOSER_INTERVAL_MS` | `1000` | closing-worker poll interval |
| `BID_MAX_RETRIES` | `12` | transaction attempts per bid before `503 BUSY` |
| `BID_LOCAL_LOCK` | `true` | in-process per-auction queue (performance only) |
| `RATE_LIMIT_LOGIN_MAX` | `10` | login/register attempts per 15 min per IP + email |
| `RATE_LIMIT_BID_MAX`, `RATE_LIMIT_BID_WINDOW_MS` | `20`, `10000` | bids per user per window (REST and sockets combined) |

**Client** (`client/.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | *(empty)* | leave empty: same-origin `/api` (Vite proxy in development, Vercel rewrite in production) |
| `VITE_SOCKET_URL` | *(empty)* | production: the Render API URL (WebSockets connect directly) |
| `DEV_API_PROXY` | `http://localhost:4000` | where the development/preview server proxies `/api` and `/socket.io` |

Deployment to Vercel + Render + Atlas, step by step: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

---

## API summary

All responses are JSON; errors are `{ "error": { "code", "message", "details?" } }`. Amounts are **integer paise**. Bid endpoints accept an `Idempotency-Key` header.

| Area | Endpoints |
| --- | --- |
| Meta | `GET /api/meta/time` · `GET /api/meta/config` · `GET /api/meta/health` |
| Auth | `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/refresh` · `POST /api/auth/logout` · `GET /api/auth/me` |
| Auctions | `GET /api/auctions` (q, category, status, condition, minPrice, maxPrice, sort, page, limit) · `POST /api/auctions` · `GET /api/auctions/:id` · `PATCH /api/auctions/:id` · `POST /api/auctions/:id/publish` · `POST /api/auctions/:id/cancel` |
| Bidding | `GET /api/auctions/:id/bids` · `POST /api/auctions/:id/bids` · `PUT /api/auctions/:id/autobid` · `DELETE /api/auctions/:id/autobid` |
| Watchlist | `POST /api/auctions/:id/watch` · `DELETE /api/auctions/:id/watch` · `GET /api/me/watchlist` · `GET /api/me/watchlist/ids` |
| Me | `PATCH /api/me/profile` · `GET /api/me/bids` · `GET /api/me/won` · `GET /api/me/listings` · `GET /api/me/seller-stats` |
| Notifications | `GET /api/notifications` · `GET /api/notifications/unread-count` · `POST /api/notifications/read-all` · `POST /api/notifications/:id/read` |
| Payments | `POST /api/payments/:auctionId/order` · `POST /api/payments/verify` · `POST /api/payments/:auctionId/demo-confirm` · `GET /api/payments/mine` |
| Ratings & reports | `POST /api/ratings` · `GET /api/ratings/mine` · `POST /api/reports` |
| Public | `GET /api/categories` · `GET /api/users/:id` (seller profile) |
| Uploads | `POST /api/uploads` (multipart, up to 8 images) |
| Admin | `GET /api/admin/stats` · `GET/PATCH /api/admin/users[/:id]` · `GET /api/admin/auctions` · `POST /api/admin/auctions/:id/cancel` · `GET/POST/PATCH/DELETE /api/admin/categories[/:id]` · `GET/PATCH /api/admin/reports[/:id]` |

**Socket.IO events:**
- Client → server, each with an ack: `time:sync`, `auth:update`, `auction:join`, `auction:leave`, `bid:place`, `autobid:set`, `autobid:cancel`.
- Server → client: `auction:update`, `auction:closed`, `auction:changed`, `auction:viewers`, `notification:new`.

---

## Test results

These were run on 30 Dec 2026 on Windows 11 (i5-1235U, 8 GB RAM), Node 24.18. These are real outputs from this repository.

| Command | Result |
| --- | --- |
| `npm run lint` | passed (ESLint + `tsc --noEmit` in server, client, e2e) |
| `npm run typecheck` | passed |
| `npm test` (server) | **61 / 61 passed** in 8 files: engine (13), auth (8), permissions (9), bidding (13), concurrency (3), closer (6), payments (4), sockets (5) |
| `npm test` (client) | **17 / 17 passed**: money, server-clock sync, live-update merging |
| `npm run test:e2e` | **5 / 5 passed** (Chromium) |
| `npm run test:visual` | **4 / 4 passed**: 24 screenshots, no horizontal overflow at 360 px or 1440 px |
| `npm run build` | passed |

What the important tests prove:
- **50 simultaneous bids** on one auction, run both with the in-process lock off (database only) and on. Each run ends with exactly one leader, sequence numbers 1..n with no gaps or duplicates, price equal to the highest stored bid, and every request either committed or rejected with a reason. One run printed: `[lock OFF] accepted=5 rejected=45 txConflictsRetried=107` and `[lock ON] accepted=8 rejected=42 txConflictsRetried=0`. Counts vary between runs because the bids race; the invariants hold every time.
- **50 concurrent auto-bids** resolve to the highest maximum without revealing it.
- The bidding engine holds its invariants across **2,000 random action sequences**.
- Other cases covered: auto-bid ties (the earlier one wins), anti-sniping (extends / doesn't extend), idempotency (10 concurrent requests with one key store 1 bid; a mismatched body is rejected), the closer running twice and concurrently, restart recovery, late bids rejected before the worker runs, forged and genuine Razorpay signatures, refresh-token reuse detection, and ownership/role checks.
- **Playwright:**
  1. browse with URL filters → sign in from the bid panel → bid → winning → watchlist;
  2. **two browsers bidding live against each other**: outbid banners appear without a reload, an auto-bid answers instantly, and the maximum never appears to the rival in the page or the public API;
  3. demo checkout, then a rating;
  4. a seller lists with an uploaded photo (a non-image is refused) and can't bid on it;
  5. the admin console is reachable only by admins.

**Load test** (`npm run loadtest`; full report in [docs/LOADTEST.md](docs/LOADTEST.md)): 100 Socket.IO bidders on 5 auctions for 30 s placed **3,841 bids (≈124/s)**. Ack latency was **p50 10.0 ms, p95 19.1 ms, p99 24.5 ms**, with 0 errors and every auction's stored history verified consistent. A burst of 50 simultaneous REST bids on one auction had p95 335 ms (41 accepted, 9 correctly rejected as too low). The API, MongoDB and load generator all ran on the same laptop.

---

## Known limitations

- **Single instance for live updates.** Broadcasts use an in-process event bus. Bidding stays correct across several instances because the database arbitrates, but sockets on instance B wouldn't see bids committed on instance A without a shared adapter (Redis or Mongo change streams). The rate limiters are also in memory, per instance.
- **Local uploads aren't durable on Render's free tier.** Use Cloudinary in production.
- **Free hosting sleeps.** On Render's free tier the closing worker doesn't run while the service is asleep. Overdue auctions close on the first sweep after waking, and late bids are always rejected.
- **Notification delivery.** "Ending soon" claims its flag before sending, so a crash in between would skip that one reminder. In-app notifications only; no email or push.
- **Razorpay** was tested with the documented signature algorithm and generated test signatures, not against a live Razorpay account. The demo payment path is what the tests and screenshots use.
- **Deployment** steps are documented, but I haven't run them against real Vercel, Render or Atlas accounts.

## License

MIT. See [LICENSE](LICENSE). Seed photographs are from [Unsplash](https://unsplash.com) under the Unsplash License.
