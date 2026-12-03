# ecb-euro-area-yield-curve-mcp

Live European Central Bank (ECB) Euro Area sovereign yield curve data over Model Context Protocol (MCP). Treasury desks, fixed-income analysts, corporate finance teams, and macro researchers can pull AAA government bond spot rates, 10Y minus 2Y spreads, and daily historical series with zero API keys and zero sign-up. It connects right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://ecb-euro-area-yield-curve-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_aaa_yield_curve` | Pull the full Euro Area AAA or all-sovereign yield curve across 3M through 30Y maturities |
| `get_yield_by_maturity` | Fetch recent daily spot, par, or forward rates for a single maturity such as `2Y`, `5Y`, or `10Y` |
| `get_yield_spread_10y_2y` | Compute the 10Y minus 2Y spread in percentage points and basis points with curve shape status |
| `get_historical_yield_series` | Query historical daily ECB yield rates over a date range or trailing window with min, max, and change stats |
| `list_yield_curve_maturities` | List all supported maturities, rate types, bond groups, and the latest ECB publication date |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "ecb-euro-area-yield-curve": {
      "url": "https://ecb-euro-area-yield-curve-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request queries `data-api.ecb.europa.eu/service/data/YC/` with SDMX JSON headers, a polite `User-Agent` header (`mcpstamp-ecb-yc/1.0 (hello@mcpstamp.com)`), and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't linger in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` down to the SDK version cleanly.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.ecb-euro-area-yield-curve-mcp) with hosted commercial servers and priority endpoints.
