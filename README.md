# SEC EDGAR Filings (10-K, 10-Q, 8-K, Form 4) & XBRL Financials Intelligence Actor

A zero-browser, zero-proxy **Apify Actor** powered by the official US SEC EDGAR REST APIs (`data.sec.gov`). Built for quant analysts, fintech teams, equity researchers, and AI financial agents to pull recent SEC filings (`10-K`, `10-Q`, `8-K`, `Form 4`, `13F-HR`, `DEF 14A`) and institutional-grade XBRL financial fundamentals with deterministic **Net Margin (%)**, **YoY Revenue Growth (%)**, and **Financial Health Score (0–100)**.

## Features

- **Automatic Ticker-to-CIK Resolution**: Accepts US stock tickers (`AAPL`, `MSFT`, `NVDA`, etc.) or raw numeric CIKs via official `sec.gov/files/company_tickers.json`.
- **Structured SEC Filings with Direct Document URLs**: Filters `10-K`, `10-Q`, `8-K`, `4`, `13F-HR`, `DEF 14A` and returns filing date, report date, accession number, and direct `sec.gov/Archives/edgar/data/...` URLs.
- **Institutional-Grade XBRL Fundamentals (`data.sec.gov/api/xbrl/companyfacts`)**:
  - Full-year duration filtering (`330–380 days` for flow metrics) & multi-tag latest-end concept resolution across US-GAAP tag transitions.
  - Computes `revenueUsd`, `prevRevenueUsd`, `yoyRevenueGrowthPct`, `netIncomeUsd`, `netMarginPct`, `totalAssetsUsd`, `cashAndEquivalentsUsd`, `cashToAssetsPct`, `dilutedEpsUsd`, and `financialHealthScore` (`0–100`).
- **Zero Browser / Zero Proxy / SEC Fair-Access Compliant**: Uses compliant `User-Agent` headers and polite 150ms throttling (well below SEC's 10 req/s guideline).

## Input Schema

```json
{
  "tickers": ["AAPL", "MSFT", "NVDA"],
  "formTypes": ["10-K", "10-Q", "8-K", "4"],
  "maxFilingsPerCompany": 10,
  "includeXbrlSummary": true
}
```

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `tickers` | string[] | `["AAPL", "MSFT", "NVDA"]` | Stock tickers or numeric CIKs |
| `formTypes` | string[] | `["10-K", "10-Q", "8-K", "4"]` | SEC form types to include |
| `maxFilingsPerCompany` | integer | `10` | Max matching filings per company (`1`–`50`) |
| `includeXbrlSummary` | boolean | `true` | Include XBRL financial fundamentals & health score |

## Sample Output (`xbrlSummary`)

```json
{
  "ticker": "NVDA",
  "companyName": "NVIDIA CORP",
  "filingsCount": 3,
  "xbrlSummary": {
    "revenueUsd": 215938000000,
    "yoyRevenueGrowthPct": 65.47,
    "netMarginPct": 55.6,
    "financialHealthScore": 88
  }
}
```

## Local Test

```bash
node src/main.js --local-test
```

## License

MIT — see [LICENSE](./LICENSE).
