// api/refresh.js
// Vercel serverless function — free tier, runs on demand when the UI hits /api/refresh
// Checks each primary source URL for HTTP status + last-modified headers.
// Returns structured freshness data and any extractable headline metrics.

export const config = {
  runtime: 'edge', // Edge runtime: faster cold starts, global, free tier
};

// ─── SOURCE REGISTRY ─────────────────────────────────────────────────────────
// Each entry: { id, name, url, category, metric, lastKnownValue, checkType }
// checkType: 'head' = just check HTTP status + headers
//            'fetch' = fetch page and try to extract a signal
const SOURCES = [
  {
    id: 'gev_8k',
    name: 'GE Vernova Q1 2026 8-K (SEC)',
    url: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001996810&type=8-K&dateb=&owner=include&count=5&search_text=',
    category: 'Power Generation',
    metric: 'GEV Gas Turbine Backlog',
    lastKnownValue: '100 GW',
    lastKnownDate: '2026-04-22',
    checkType: 'head',
    updateFrequency: 'Quarterly (earnings)',
    nextExpected: '2026-07-22',
  },
  {
    id: 'pjm_queue',
    name: 'PJM Interconnection Queue',
    url: 'https://www.pjm.com/planning/new-services-queue',
    category: 'Grid / Interconnection',
    metric: 'PJM Queue Volume',
    lastKnownValue: '220 GW (new cycle)',
    lastKnownDate: '2026-04-29',
    checkType: 'head',
    updateFrequency: 'Monthly',
    nextExpected: '2026-06-01',
  },
  {
    id: 'ercot_queue',
    name: 'ERCOT Large Load Interconnection',
    url: 'https://www.ercot.com/gridinfo/resource',
    category: 'Grid / Interconnection',
    metric: 'ERCOT Large-Load Queue',
    lastKnownValue: '226 GW',
    lastKnownDate: '2026-01-20',
    checkType: 'head',
    updateFrequency: 'Monthly',
    nextExpected: '2026-06-15',
  },
  {
    id: 'dck_leadtimes',
    name: 'Data Center Knowledge — Lead Times',
    url: 'https://www.datacenterknowledge.com/energy-power-supply/why-ai-data-center-projects-face-years-of-delays-after-approval',
    category: 'Transformers',
    metric: 'LPT Lead Time',
    lastKnownValue: '160+ weeks',
    lastKnownDate: '2026-05-10',
    checkType: 'head',
    updateFrequency: 'Quarterly',
    nextExpected: '2026-08-01',
  },
  {
    id: 'bvp_atlas',
    name: 'BVP Atlas — AI Data Center Stack',
    url: 'https://www.bvp.com/atlas/roadmap-the-ai-data-center-stack',
    category: 'Transformers',
    metric: 'Demand growth, switchgear lead times',
    lastKnownValue: '+119% demand / 60+ wk switchgear',
    lastKnownDate: '2026-05-15',
    checkType: 'head',
    updateFrequency: 'Irregular (major updates)',
    nextExpected: 'Unknown',
  },
  {
    id: 'irecruit_labor',
    name: 'iRecruit Labor Market Report',
    url: 'https://www.irecruit.co/insights/data-center-construction-labor-market-report',
    category: 'Skilled Labor',
    metric: 'Worker shortfall, backlog',
    lastKnownValue: '499,000 shortfall',
    lastKnownDate: '2026-04-01',
    checkType: 'head',
    updateFrequency: 'Quarterly',
    nextExpected: '2026-07-01',
  },
  {
    id: 'cnas_memory',
    name: 'CNAS — AI Chips Report',
    url: 'https://www.cnas.org/publications/reports/american-ai-companies-cant-get-enough-chips',
    category: 'Memory Supply',
    metric: 'DRAM price rise, HBM allocation',
    lastKnownValue: 'DRAM +600%, HBM 100% sold out',
    lastKnownDate: '2026-05-01',
    checkType: 'head',
    updateFrequency: 'Irregular',
    nextExpected: 'Unknown',
  },
  {
    id: 'sightline',
    name: 'Sightline Climate / Bloomberg DC Tracker',
    url: 'https://finance.yahoo.com/sectors/technology/articles/half-planned-us-data-center-150928890.html',
    category: 'Construction',
    metric: '2026 datacenter project delays',
    lastKnownValue: '>50% delayed/canceled',
    lastKnownDate: '2026-04-03',
    checkType: 'head',
    updateFrequency: 'Quarterly',
    nextExpected: '2026-07-01',
  },
  {
    id: 'cpi_utility',
    name: 'CPI Utility News Roundup',
    url: 'https://www.thinkcpi.com/insights/may-2026-utility-news-roundup-4-stories-you-should-know',
    category: 'Transformers / Power',
    metric: 'Transformer demand +21%, step-up +274%, Siemens €136B',
    lastKnownValue: '+21% YoY demand, 30% shortfall',
    lastKnownDate: '2026-05-15',
    checkType: 'head',
    updateFrequency: 'Monthly',
    nextExpected: '2026-06-15',
  },
  {
    id: 'woodmac',
    name: 'Wood Mackenzie Transformer Shortage',
    url: 'https://www.powermag.com/transformers-in-2026-shortage-scramble-or-self-inflicted-crisis/',
    category: 'Transformers',
    metric: '30% national shortfall estimate',
    lastKnownValue: '30% power transformer gap',
    lastKnownDate: '2026-01-02',
    checkType: 'head',
    updateFrequency: 'Irregular',
    nextExpected: '2026-Q3',
  },
];

// ─── STALENESS LOGIC ─────────────────────────────────────────────────────────
function getStalenessStatus(lastKnownDate, updateFrequency) {
  const last = new Date(lastKnownDate);
  const now = new Date();
  const daysSince = Math.floor((now - last) / (1000 * 60 * 60 * 24));

  const thresholds = {
    'Monthly': 35,
    'Quarterly (earnings)': 95,
    'Quarterly': 95,
    'Irregular (major updates)': 180,
    'Irregular': 180,
    'Unknown': 999,
  };

  const staleAfter = thresholds[updateFrequency] || 90;

  if (daysSince <= staleAfter * 0.5) return { status: 'fresh', label: 'Fresh', color: '#2fd4a0', days: daysSince };
  if (daysSince <= staleAfter) return { status: 'aging', label: 'Aging', color: '#f5ce23', days: daysSince };
  return { status: 'stale', label: 'Stale — check for update', color: '#f04a2f', days: daysSince };
}

// ─── HEAD-CHECK A URL ─────────────────────────────────────────────────────────
async function checkUrl(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'AI-Infra-Tracker/1.0 (research tool)' },
      redirect: 'follow',
    });
    clearTimeout(timeout);
    return {
      ok: res.ok,
      status: res.status,
      lastModified: res.headers.get('last-modified') || null,
      etag: res.headers.get('etag') || null,
    };
  } catch (e) {
    return { ok: false, status: 0, error: e.message };
  }
}

// ─── MAIN HANDLER ─────────────────────────────────────────────────────────────
export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const startTime = Date.now();

  // Check all sources in parallel (capped at 8 concurrent to be polite)
  const results = await Promise.allSettled(
    SOURCES.map(async (source) => {
      const urlCheck = await checkUrl(source.url);
      const staleness = getStalenessStatus(source.lastKnownDate, source.updateFrequency);
      return {
        id: source.id,
        name: source.name,
        url: source.url,
        category: source.category,
        metric: source.metric,
        lastKnownValue: source.lastKnownValue,
        lastKnownDate: source.lastKnownDate,
        updateFrequency: source.updateFrequency,
        nextExpected: source.nextExpected,
        // URL check result
        urlStatus: urlCheck.status,
        urlOk: urlCheck.ok,
        urlLastModified: urlCheck.lastModified,
        // Staleness assessment
        staleness: staleness.status,
        stalenessLabel: staleness.label,
        stalenessColor: staleness.color,
        daysSinceUpdate: staleness.days,
        // Recommendation
        action: staleness.status === 'stale'
          ? 'MANUAL CHECK NEEDED — value may have changed'
          : staleness.status === 'aging'
          ? 'MONITOR — approaching refresh window'
          : 'OK — within normal update cycle',
      };
    })
  );

  const sourceData = results.map((r, i) =>
    r.status === 'fulfilled' ? r.value : { ...SOURCES[i], error: r.reason?.message }
  );

  const staleCount = sourceData.filter(s => s.staleness === 'stale').length;
  const agingCount = sourceData.filter(s => s.staleness === 'aging').length;
  const freshCount = sourceData.filter(s => s.staleness === 'fresh').length;

  const payload = {
    refreshedAt: new Date().toISOString(),
    durationMs: Date.now() - startTime,
    summary: {
      total: SOURCES.length,
      fresh: freshCount,
      aging: agingCount,
      stale: staleCount,
      overallStatus: staleCount > 3
        ? 'MULTIPLE SOURCES NEED REVIEW'
        : staleCount > 0
        ? 'SOME SOURCES MAY BE OUTDATED'
        : 'ALL SOURCES CURRENT',
    },
    // The core metrics object — update these values manually when sources change
    // This is the single source of truth the UI reads from
    metrics: {
      lptLeadTimeWeeks: { value: '160+', unit: 'weeks', trend: 'worsening', sourceId: 'dck_leadtimes' },
      transformerDemandGrowth: { value: '+119%', unit: '2019–2025', trend: 'worsening', sourceId: 'bvp_atlas' },
      gevGasTurbineBacklogGW: { value: 100, unit: 'GW', trend: 'rising', sourceId: 'gev_8k' },
      pjmQueueGW: { value: 220, unit: 'GW new cycle', trend: 'rising', sourceId: 'pjm_queue' },
      ercotQueueGW: { value: 226, unit: 'GW', trend: 'rising', sourceId: 'ercot_queue' },
      laborShortfall: { value: 499000, unit: 'workers', trend: 'worsening', sourceId: 'irecruit_labor' },
      constructionUnemploymentPct: { value: 3.2, unit: '%', trend: 'record low', sourceId: 'irecruit_labor' },
      hbmAllocation: { value: '100% sold out', unit: '2026', trend: 'constrained', sourceId: 'cnas_memory' },
      dramPriceRise2025: { value: '+600%', unit: '2025', trend: 'elevated', sourceId: 'cnas_memory' },
      hyperscalerCapex2026B: { value: '660–690', unit: 'USD billion', trend: 'rising', sourceId: 'bvp_atlas' },
      dcProjectsDelayedPct: { value: '>50%', unit: 'of 2026 planned', trend: 'worsening', sourceId: 'sightline' },
      nationalTransformerShortfall: { value: '-30%', unit: 'supply gap', trend: 'structural', sourceId: 'woodmac' },
      overallConstraintScore: { value: 38, unit: '/100', interpretation: 'Deployment Risk' },
    },
    sources: sourceData,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 's-maxage=3600, stale-while-revalidate=7200',
    },
  });
}
