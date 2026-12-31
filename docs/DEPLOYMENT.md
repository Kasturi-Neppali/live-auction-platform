# Deployment: Vercel + Render + MongoDB Atlas

The client is a static Vite build on **Vercel**. The API and WebSockets run as one Node service on **Render**. The database is a **MongoDB Atlas** cluster.

```
Browser ──https──▶ Vercel (static client)
   │                  └─ rewrites /api, /uploads, /seed-images ──▶ Render API
   └──wss (Socket.IO, direct)──────────────────────────────────▶ Render API ──▶ Atlas
```

Why this shape:
- **Cookies.** The refresh token is an httpOnly cookie. Because the browser calls `/api` on the Vercel domain and Vercel forwards it to Render, the cookie is *first-party*, so `SameSite=Lax` works and third-party-cookie blocking can't break sign-in.
- **WebSockets.** Vercel rewrites can't carry WebSocket upgrades, so Socket.IO connects straight to Render. Socket auth uses the short-lived access token from the handshake, not the cookie, so the cross-origin socket needs no cookies.

I haven't deployed it myself, because that needs your accounts. The steps below match the code and config in this repo.

---

## 1. MongoDB Atlas

1. Create a free **M0** cluster at <https://cloud.mongodb.com>. Every Atlas cluster is a replica set, which the bidding transactions require.
2. **Database Access** → add a database user with a strong password and the *Read and write to any database* role.
3. **Network Access** → add `0.0.0.0/0`. Render's free tier has no fixed outbound IPs; the database user's password protects access.
4. **Connect → Drivers** → copy the connection string and add a database name before the `?`:
   ```
   mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/lotwise?retryWrites=true&w=majority
   ```

## 2. Render (API + WebSockets)

**Option A: Blueprint.** In Render choose **New → Blueprint**, select your GitHub repo, and Render reads [`render.yaml`](../render.yaml).

**Option B: by hand.** Choose **New → Web Service** and connect the repo, then set:

| Setting | Value |
| --- | --- |
| Root directory | *(empty: the repo root, because the build uses npm workspaces)* |
| Build command | `npm ci --include=dev && npm run build -w server` |
| Start command | `npm run start -w server` |
| Health check path | `/api/meta/health` |

Environment variables (Render → *Environment*):

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGO_URI` | your Atlas string from step 1 |
| `JWT_ACCESS_SECRET` | 64+ random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CLIENT_ORIGIN` | `https://your-app.vercel.app` (exact, no trailing slash; comma-separate several) |
| `PUBLIC_SERVER_URL` | `https://your-api.onrender.com` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `lax` (correct with the Vercel rewrite) |
| `TRUST_PROXY` | `2` (Vercel + Render's proxy). Use `1` if browsers call Render directly |
| `MONGOMS_DISABLE_POSTINSTALL` | `1` (skips downloading the development-only in-memory MongoDB) |
| `DEMO_MODE` | `true` to list the demo accounts on the login page, `false` to hide them |
| `SEED_ON_EMPTY` | `true` to load the demo catalogue into an **empty** database on first boot |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | optional, Razorpay **test** keys. Leave empty for the labelled demo payment |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | optional but **recommended** on Render (see below) |

After deploying, open `https://your-api.onrender.com/api/meta/health`. It should return `{"status":"ok","db":true,...}`.

> **Uploads on Render.** Without Cloudinary keys, uploaded photos are saved to `server/uploads` on the instance's disk. Render's free disk is wiped on every deploy and restart, so set the Cloudinary keys for any deployment you share. The bundled seed photos are part of the repo and are always served.

> **Free-tier sleep.** Render's free web services sleep after 15 minutes without traffic, and the first request then takes around 30–60 s. While the service sleeps, the closing worker doesn't run. When it wakes, its first sweep closes every overdue auction (the restart catch-up), and bids past an auction's end time are always rejected.

## 3. Vercel (client)

1. Edit [`client/vercel.json`](../client/vercel.json): set the three `destination` URLs to your Render URL (currently `https://live-auction-platform-u2kc.onrender.com`).
2. In Vercel choose **Add New → Project** and import the repo, then set:
   - **Root Directory:** `client`
   - Framework preset: **Vite** (build `npm run build`, output `dist`)
   - Vercel installs dependencies through the workspace automatically. If it doesn't, set the install command to `cd .. && npm ci`.
3. Environment variables:

| Variable | Value |
| --- | --- |
| `VITE_API_URL` | *(leave empty: the API is same-origin through the rewrite)* |
| `VITE_SOCKET_URL` | `https://your-api.onrender.com` |

4. Deploy, then copy the production URL back into Render's `CLIENT_ORIGIN` and redeploy the API.

## 4. Checks after deploying

- Open the site: the home page hero should show a live lot with a ticking countdown.
- Sign in with `buyer@demo.test` / `Demo@12345` (seeded demo data), refresh the page, and confirm you are still signed in. That shows the cookie and rewrite are working.
- Open the same live lot in a second browser as `priya@demo.test`, and bid from one window. The other window should update within a second, which shows the direct WebSocket is working.
- If sign-in works but live updates don't, `VITE_SOCKET_URL` or `CLIENT_ORIGIN` is wrong. The socket handshake is CORS-checked against `CLIENT_ORIGIN`.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Browser console shows CORS errors, or sockets never connect | `CLIENT_ORIGIN` doesn't exactly match the site URL (scheme, host, no trailing slash) |
| Signed out on every refresh | You are calling Render directly without the rewrite and with `COOKIE_SAMESITE=lax`. Use the rewrite, or set `COOKIE_SAMESITE=none` with `COOKIE_SECURE=true` |
| `MONGO_URI is required in production` | The variable is missing on Render |
| `Transaction numbers are only allowed on a replica set member` | The database isn't a replica set (for example, a standalone local `mongod`). Use Atlas |
| Everyone gets rate-limited together | `TRUST_PROXY` is too low, so every request looks like it comes from the proxy's IP |
