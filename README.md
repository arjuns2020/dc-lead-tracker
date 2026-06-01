# AI Infrastructure Constraint Tracker

Live deployment of the AI infrastructure constraint tracker with real source-freshness checking via a Vercel Edge Function.

## What's in this repo

```
/
├── public/
│   └── index.html          ← The full tracker UI (served as the site)
├── api/
│   └── refresh.js          ← Vercel Edge Function — checks source URLs for staleness
├── vercel.json             ← Routing + cache headers
├── package.json
└── README.md
```

## How the refresh works

When you click **Refresh All Sources**, the UI calls `GET /api/refresh`.

The Edge Function:
1. **HEAD-checks each of the 10 primary source URLs** (PJM, ERCOT, GE Vernova SEC, etc.) in parallel
2. **Computes staleness** based on days since last known update vs. that source's expected update frequency
3. Returns a JSON payload with freshness status per source + the current known metric values

The UI then:
- Shows each source as Fresh / Aging / Stale (color-coded)
- Warns you which sources need manual review (e.g. a quarterly report that's now 4 months old)
- Updates the "last refreshed" timestamp

> **Important:** The API does NOT automatically scrape new numbers. When a source goes Stale,
> you visit it, read the updated value, and update the `metrics` object in `api/refresh.js`.
> This is intentional — financial/infrastructure metrics need a human sanity check before
> they're displayed.

## Deploy to Vercel (free, ~2 minutes)

### Prerequisites
- A [Vercel account](https://vercel.com/signup) (free)
- [Node.js 18+](https://nodejs.org) installed
- [Vercel CLI](https://vercel.com/docs/cli): `npm i -g vercel`

### Steps

**1. Clone / download this folder, then:**

```bash
cd ai-infra-tracker
npm install
```

**2. Login to Vercel:**

```bash
vercel login
```

**3. Deploy:**

```bash
vercel --prod
```

Vercel will ask a few questions the first time:
- Set up and deploy? → **Y**
- Which scope? → your username
- Link to existing project? → **N**
- Project name? → `ai-infra-tracker` (or whatever you want)
- Directory? → press Enter (uses current dir)
- Override settings? → **N**

That's it. You'll get a URL like `https://ai-infra-tracker.vercel.app`.

**4. Test the API locally first (optional):**

```bash
vercel dev
```

Then open `http://localhost:3000` and click Refresh.

---

## Updating metrics when sources change

Open `api/refresh.js` and find the `metrics` object near the bottom of the handler:

```js
metrics: {
  lptLeadTimeWeeks:        { value: '160+', ... },
  gevGasTurbineBacklogGW:  { value: 100, ... },
  // etc.
}
```

Change the `value` and `lastKnownDate` on the relevant source in `SOURCES[]`, then redeploy:

```bash
vercel --prod
```

The site updates in ~30 seconds.

---

## Source update schedule

| Source | Frequency | Watch for |
|--------|-----------|-----------|
| GE Vernova 8-K (SEC) | Quarterly | Gas turbine backlog GW |
| PJM Queue | Monthly | New GW entering queue |
| ERCOT Large Load | Monthly | DC-attributed GW |
| DCK / Boucher lead times | Quarterly | LPT weeks |
| iRecruit labor report | Quarterly | Worker shortfall |
| CNAS memory | Irregular | HBM allocation status |
| BVP Atlas | Irregular | Overall infrastructure framing |
| Sightline Climate | Quarterly | DC projects delayed % |
| CPI / PwC Utility | Monthly | Demand growth %, shortfall |
| Wood Mackenzie | Quarterly | National shortfall % |

---

## Free tier limits (Vercel Hobby)

| Resource | Limit | This project uses |
|----------|-------|------------------|
| Bandwidth | 100 GB/mo | ~1 KB per page load |
| Edge Function invocations | 500,000/mo | 1 per refresh click |
| Edge Function duration | 30s max | ~2–5s per refresh |
| Custom domains | 1 | Supported |
| HTTPS | ✓ free | ✓ |

You will not hit any limits on the free tier for personal use.

---

## To add a custom domain

```bash
vercel domains add yourdomain.com
```

Or do it in the Vercel dashboard under Project → Settings → Domains.
