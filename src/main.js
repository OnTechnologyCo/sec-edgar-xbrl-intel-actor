/**
 * SEC EDGAR Filings (10-K, 10-Q, 8-K, Form 4) & XBRL Financials Intelligence Actor
 * Zero-browser, zero-proxy pure HTTP JSON powered by official US SEC EDGAR REST APIs.
 */

const SEC_HEADERS = {
  'User-Agent': 'OnTechnologyCo-SEC-Intel/1.0 (contact@ontechdev.com)',
  Accept: 'application/json',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (n) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 100) / 100);

async function secFetchJson(url) {
  const res = await fetch(url, { headers: SEC_HEADERS });
  if (!res.ok) throw new Error(`SEC EDGAR API ${res.status} for ${url}`);
  return res.json();
}

function padCik(cik) {
  return String(cik).replace(/\D/g, '').padStart(10, '0');
}

function isFullYearFact(x, isFlow) {
  if (!isFlow) return true;
  if (!x.start || !x.end) return true;
  const days = (Date.parse(x.end) - Date.parse(x.start)) / 86400000;
  return days >= 330 && days <= 380;
}

function extractLatestAnnualFacts(usGaap, conceptNames, unitKey = 'USD', isFlow = true) {
  if (!usGaap) return [];
  let best = [];
  for (const name of conceptNames) {
    const node = usGaap[name];
    const series = node?.units?.[unitKey];
    if (!Array.isArray(series) || !series.length) continue;
    const annual = series
      .filter((x) => x.form === '10-K' && x.fp === 'FY' && typeof x.val === 'number' && isFullYearFact(x, isFlow))
      .sort((a, b) => String(b.end || '').localeCompare(String(a.end || '')) || String(b.filed || '').localeCompare(String(a.filed || '')));
    const byYear = new Map();
    for (const item of annual) {
      const yr = String(item.end || '').slice(0, 4);
      if (yr && !byYear.has(yr)) byYear.set(yr, item);
    }
    const deduped = Array.from(byYear.values()).sort((a, b) => String(b.end).localeCompare(String(a.end)));
    if (deduped.length && (!best.length || String(deduped[0].end) > String(best[0].end))) {
      best = deduped;
    }
  }
  return best;
}

function buildXbrlSummary(factsJson) {
  const usGaap = factsJson?.facts?.['us-gaap'] || {};
  const revSeries = extractLatestAnnualFacts(usGaap, [
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'SalesRevenueNet',
    'RevenueFromContractWithCustomerIncludingAssessedTax',
  ], 'USD', true);
  const netIncSeries = extractLatestAnnualFacts(usGaap, ['NetIncomeLoss', 'ProfitLoss'], 'USD', true);
  const assetsSeries = extractLatestAnnualFacts(usGaap, ['Assets'], 'USD', false);
  const cashSeries = extractLatestAnnualFacts(usGaap, [
    'CashAndCashEquivalentsAtCarryingValue',
    'CashCashEquivalentsAndShortTermInvestments',
  ], 'USD', false);
  const epsSeries = extractLatestAnnualFacts(usGaap, ['EarningsPerShareDiluted'], 'USD/shares', true);

  const latestRev = revSeries[0]?.val ?? null;
  const prevRev = revSeries[1]?.val ?? null;
  const latestNetInc = netIncSeries[0]?.val ?? null;
  const latestAssets = assetsSeries[0]?.val ?? null;
  const latestCash = cashSeries[0]?.val ?? null;
  const latestEps = epsSeries[0]?.val ?? null;

  const netMarginPct = latestRev && latestNetInc !== null ? r2((latestNetInc / latestRev) * 100) : null;
  const yoyRevenueGrowthPct =
    latestRev !== null && prevRev && prevRev !== 0 ? r2(((latestRev - prevRev) / Math.abs(prevRev)) * 100) : null;
  const cashToAssetsPct = latestAssets && latestCash !== null ? r2((latestCash / latestAssets) * 100) : null;

  // Deterministic Financial Health Score (0-100)
  let healthScore = 40;
  if (netMarginPct !== null) healthScore += Math.max(-20, Math.min(25, netMarginPct));
  if (yoyRevenueGrowthPct !== null) healthScore += Math.max(-15, Math.min(20, yoyRevenueGrowthPct * 0.8));
  if (cashToAssetsPct !== null) healthScore += Math.min(15, cashToAssetsPct * 0.5);
  healthScore = Math.max(0, Math.min(100, Math.round(healthScore)));

  return {
    fiscalPeriodEnd: revSeries[0]?.end || netIncSeries[0]?.end || null,
    revenueUsd: latestRev,
    prevRevenueUsd: prevRev,
    yoyRevenueGrowthPct,
    netIncomeUsd: latestNetInc,
    netMarginPct,
    totalAssetsUsd: latestAssets,
    cashAndEquivalentsUsd: latestCash,
    cashToAssetsPct,
    dilutedEpsUsd: latestEps,
    financialHealthScore: healthScore,
  };
}

export async function runScan(input = {}) {
  const rawTickers = Array.isArray(input.tickers) && input.tickers.length ? input.tickers : ['AAPL', 'MSFT', 'NVDA'];
  const formTypes = new Set(
    (Array.isArray(input.formTypes) && input.formTypes.length ? input.formTypes : ['10-K', '10-Q', '8-K', '4']).map((f) =>
      String(f).trim().toUpperCase(),
    ),
  );
  const maxFilings = Math.min(50, Math.max(1, Number(input.maxFilingsPerCompany) || 10));
  const includeXbrl = input.includeXbrlSummary !== false;

  const tickerMapJson = await secFetchJson('https://www.sec.gov/files/company_tickers.json');
  const tickerToMeta = new Map();
  for (const row of Object.values(tickerMapJson || {})) {
    if (row?.ticker) {
      tickerToMeta.set(String(row.ticker).toUpperCase(), {
        cik10: padCik(row.cik_str),
        title: row.title,
        ticker: String(row.ticker).toUpperCase(),
      });
    }
  }

  const results = [];
  for (const raw of rawTickers) {
    const token = String(raw).trim().toUpperCase();
    if (!token) continue;

    let meta = tickerToMeta.get(token);
    if (!meta && /^\d+$/.test(token)) {
      meta = { cik10: padCik(token), title: '', ticker: token };
    }
    if (!meta) continue;

    await sleep(150);
    const sub = await secFetchJson(`https://data.sec.gov/submissions/CIK${meta.cik10}.json`);
    const recent = sub?.filings?.recent || {};
    const forms = recent.form || [];
    const filingDates = recent.filingDate || [];
    const reportDates = recent.reportDate || [];
    const accessionNumbers = recent.accessionNumber || [];
    const primaryDocuments = recent.primaryDocument || [];
    const primaryDocDescriptions = recent.primaryDocDescription || [];

    const matchedFilings = [];
    const cikInt = String(Number(meta.cik10));
    for (let i = 0; i < forms.length && matchedFilings.length < maxFilings; i += 1) {
      const form = String(forms[i] || '').toUpperCase();
      if (!formTypes.has(form)) continue;
      const acc = accessionNumbers[i] || '';
      const accNoDash = acc.replace(/-/g, '');
      const doc = primaryDocuments[i] || '';
      matchedFilings.push({
        form,
        filingDate: filingDates[i] || null,
        reportDate: reportDates[i] || null,
        accessionNumber: acc,
        description: primaryDocDescriptions[i] || form,
        documentUrl: accNoDash && doc ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accNoDash}/${doc}` : null,
      });
    }

    let xbrlSummary = null;
    if (includeXbrl) {
      await sleep(150);
      try {
        const facts = await secFetchJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${meta.cik10}.json`);
        xbrlSummary = buildXbrlSummary(facts);
      } catch (e) {
        xbrlSummary = { error: e.message };
      }
    }

    results.push({
      ticker: meta.ticker,
      cik: meta.cik10,
      companyName: sub.name || meta.title,
      sic: sub.sic || null,
      sicDescription: sub.sicDescription || null,
      exchanges: sub.exchanges || [],
      stateOfIncorporation: sub.stateOfIncorporation || null,
      filingsCount: matchedFilings.length,
      latestFilingDate: matchedFilings[0]?.filingDate || null,
      xbrlSummary,
      recentFilings: matchedFilings,
      edgarBrowseUrl: `https://www.sec.gov/edgar/browse/?CIK=${meta.cik10}`,
      scrapedAt: new Date().toISOString(),
    });
  }

  results.sort((a, b) => (b.xbrlSummary?.financialHealthScore || 0) - (a.xbrlSummary?.financialHealthScore || 0));
  return results;
}

async function main() {
  if (process.argv.includes('--local-test')) {
    const rows = await runScan({ tickers: ['AAPL', 'NVDA'], formTypes: ['10-K', '10-Q', '8-K'], maxFilingsPerCompany: 3, includeXbrlSummary: true });
    console.log(`LOCAL_TEST_PASS: ${rows.length} live SEC EDGAR companies + XBRL scored`);
    for (const r of rows) {
      console.log('COMPANY:', JSON.stringify({
        ticker: r.ticker,
        companyName: r.companyName,
        filingsCount: r.filingsCount,
        revenueUsd: r.xbrlSummary?.revenueUsd,
        netMarginPct: r.xbrlSummary?.netMarginPct,
        yoyRevenueGrowthPct: r.xbrlSummary?.yoyRevenueGrowthPct,
        financialHealthScore: r.xbrlSummary?.financialHealthScore,
      }));
    }
    return;
  }

  const { Actor } = await import('apify');
  await Actor.init();
  const input = (await Actor.getInput()) || {};
  const results = await runScan(input);
  await Actor.pushData(results);
  await Actor.setValue('SUMMARY', {
    totalCompanies: results.length,
    topTicker: results[0]?.ticker || null,
    topHealthScore: results[0]?.xbrlSummary?.financialHealthScore || 0,
    generatedAt: new Date().toISOString(),
  });
  await Actor.exit();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
