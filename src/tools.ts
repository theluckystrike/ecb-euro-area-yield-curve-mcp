// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getAaaYieldCurve,
  getHistoricalYieldSeries,
  getYieldByMaturity,
  getYieldSpread10y2y,
  InputError,
  listYieldCurveMaturities,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'ecb-euro-area-yield-curve',
  metaDescription:
    'Live European Central Bank (ECB) Euro Area AAA government bond yield curve, maturity spot rates, 10Y-2Y spread, and historical daily series over MCP.',
  intro:
    'Live European Central Bank (ECB) Euro Area sovereign yield curve data covering 3M to 30Y maturities, 10Y-2Y spreads, and historical daily rates.',
};

export const TOOL_INFO = [
  {
    name: 'get_aaa_yield_curve',
    blurb: 'Fetch the full Euro Area AAA (or all sovereign) yield curve across 3M to 30Y maturities for the latest or a specific business day.',
  },
  {
    name: 'get_yield_by_maturity',
    blurb: 'Fetch recent daily spot, par, or instantaneous forward rates for a single maturity such as 2Y, 5Y, 10Y, or 30Y.',
  },
  {
    name: 'get_yield_spread_10y_2y',
    blurb: 'Calculate the Euro Area 10Y minus 2Y yield curve spread in percentage points and basis points with curve shape classification.',
  },
  {
    name: 'get_historical_yield_series',
    blurb: 'Retrieve historical daily ECB yield observations over a date range or trailing business-day window with min/max/change stats.',
  },
  {
    name: 'list_yield_curve_maturities',
    blurb: 'List all supported ECB yield curve maturities, rate types, bond groups, and the latest published ECB business day.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream ECB SDMX API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_aaa_yield_curve',
    {
      title: 'Get Euro Area AAA yield curve',
      description:
        'Fetch the full ECB Euro Area central government bond yield curve across 11 standard maturities (3M through 30Y).',
      inputSchema: {
        date: z.string().optional().describe('Optional business day in YYYY-MM-DD format (omit for latest).'),
        rate_type: z.enum(['spot', 'par', 'forward']).optional().describe('Rate type: spot (default), par, or forward.'),
        bond_group: z.enum(['aaa', 'all']).optional().describe('Bond group: aaa (default, G_N_A) or all (G_N_C).'),
      },
      annotations: { title: 'Get Euro Area AAA yield curve', ...RO },
    },
    wrap((a: any) => getAaaYieldCurve(fetchText, a))
  );

  server.registerTool(
    'get_yield_by_maturity',
    {
      title: 'Get Euro Area yield by maturity',
      description:
        'Fetch the latest ECB Euro Area yield observations for a specific maturity such as 3M, 2Y, 5Y, 10Y, or 30Y.',
      inputSchema: {
        maturity: z.string().describe('Maturity code: 3M, 6M, 1Y, 2Y, 3Y, 5Y, 7Y, 10Y, 15Y, 20Y, or 30Y.'),
        rate_type: z.enum(['spot', 'par', 'forward']).optional().describe('Rate type: spot (default), par, or forward.'),
        bond_group: z.enum(['aaa', 'all']).optional().describe('Bond group: aaa (default) or all.'),
        last_n: z.number().int().min(1).max(60).optional().describe('Number of recent business days (default 5, max 60).'),
      },
      annotations: { title: 'Get Euro Area yield by maturity', ...RO },
    },
    wrap((a: any) => getYieldByMaturity(fetchText, a))
  );

  server.registerTool(
    'get_yield_spread_10y_2y',
    {
      title: 'Get Euro Area 10Y-2Y yield spread',
      description:
        'Fetch ECB 10-year and 2-year spot rates and compute the 10Y-2Y spread in percentage points and basis points.',
      inputSchema: {
        bond_group: z.enum(['aaa', 'all']).optional().describe('Bond group: aaa (default) or all.'),
        last_n: z.number().int().min(1).max(60).optional().describe('Number of recent business days (default 10, max 60).'),
      },
      annotations: { title: 'Get Euro Area 10Y-2Y yield spread', ...RO },
    },
    wrap((a: any) => getYieldSpread10y2y(fetchText, a))
  );

  server.registerTool(
    'get_historical_yield_series',
    {
      title: 'Get historical Euro Area yield series',
      description:
        'Retrieve historical daily ECB yield observations for a maturity over a date window or trailing count with summary statistics.',
      inputSchema: {
        maturity: z.string().describe('Maturity code (e.g. "10Y", "2Y", "30Y").'),
        start_period: z.string().optional().describe('Start date YYYY-MM-DD.'),
        end_period: z.string().optional().describe('End date YYYY-MM-DD.'),
        last_n: z.number().int().min(1).max(260).optional().describe('Trailing observations if no date range given (default 30).'),
        rate_type: z.enum(['spot', 'par', 'forward']).optional().describe('Rate type: spot (default), par, or forward.'),
        bond_group: z.enum(['aaa', 'all']).optional().describe('Bond group: aaa (default) or all.'),
      },
      annotations: { title: 'Get historical Euro Area yield series', ...RO },
    },
    wrap((a: any) => getHistoricalYieldSeries(fetchText, a))
  );

  server.registerTool(
    'list_yield_curve_maturities',
    {
      title: 'List ECB yield curve maturities',
      description:
        'List all supported ECB Euro Area yield curve maturities, rate types, bond groups, and the latest published business day.',
      inputSchema: {},
      annotations: { title: 'List ECB yield curve maturities', ...RO },
    },
    wrap(() => listYieldCurveMaturities(fetchText))
  );

  return server;
}
